import {
	MsgCode,
	parseAnnouncement,
	parseControlStatus,
	parseEnumObjects,
	parseStackState,
	type PicturallMessage,
	type PicturallObject,
} from './protocol.js'

export interface SourceState {
	collection?: number
	slot?: number
	mediaFile?: string
	playState?: number
	timecode?: number
	mediaLength?: number
}

export interface StackStateInfo {
	cuestack?: number
	cue?: string
	state?: string
	progress?: string
}

/** What changed after a message, so the module only refreshes what it must. */
export interface StateChange {
	objects?: boolean
	source?: number
	stack?: number
	/** a source selection changed (collection or slot) */
	selection?: boolean
	playState?: boolean
	cuestack?: boolean
	/** the last `set` a user made, for the Learn button */
	learned?: string
}

/**
 * Everything the module knows about one Picturall server, built from what the server reports.
 * Selections made by any controller (Commander, Show Control, this module) show up here.
 */
export class ServerState {
	version = ''
	readonly objects = new Map<number, PicturallObject>()
	readonly objectsByName = new Map<string, PicturallObject>()
	readonly sources = new Map<number, SourceState>()
	readonly stacks = new Map<number, StackStateInfo>()
	/** Latest parameters of every control of every object, e.g. controls.get('layer5')?.get('composition') */
	readonly controls = new Map<string, Map<string, Record<string, string>>>()
	/** The last control change that was not a read-only report, as a `set` command */
	lastLearnable = ''

	reset(): void {
		this.version = ''
		this.objects.clear()
		this.objectsByName.clear()
		this.sources.clear()
		this.stacks.clear()
		this.controls.clear()
		this.lastLearnable = ''
	}

	source(index: number): SourceState {
		let s = this.sources.get(index)
		if (!s) {
			s = {}
			this.sources.set(index, s)
		}
		return s
	}

	stack(index: number): StackStateInfo {
		let s = this.stacks.get(index)
		if (!s) {
			s = {}
			this.stacks.set(index, s)
		}
		return s
	}

	/** Highest source number the server reported, or 0 before `enum_objects` arrives. */
	maxSourceIndex(): number {
		let max = 0
		for (const o of this.objects.values())
			if (o.type === 'source' && o.index !== undefined) max = Math.max(max, o.index)
		return max
	}

	/** Apply one parsed message. Returns what changed, or null if nothing did. */
	apply(msg: PicturallMessage): StateChange | null {
		switch (msg.code) {
			case MsgCode.EnumObjects: {
				const objs = parseEnumObjects(msg.body)
				if (!objs.length) return null
				for (const o of objs) {
					this.objects.set(o.id, o)
					this.objectsByName.set(o.name, o)
				}
				return { objects: true }
			}
			case MsgCode.ControlStatus:
				return this.applyControlStatus(msg)
			case MsgCode.StackState: {
				const obj = this.objects.get(msg.objectId)
				if (!obj || obj.type !== 'stack' || obj.index === undefined) return null
				const st = parseStackState(msg.body)
				if (!st) return null
				const total = st.timing[1]
				const pct = total !== 0 ? Math.round(100 * Math.min(st.progress / total, 1)) : st.progress
				const s = this.stack(obj.index)
				s.state = st.state
				s.progress = `${pct}%`
				return { stack: obj.index }
			}
			case MsgCode.Announcement: {
				const ann = parseAnnouncement(msg.body)
				if (!ann) return null
				const obj = this.objectsByName.get(ann.object)
				// A cue stack changed in a playback: the caller asks for a fresh status.
				if (obj?.type === 'stack' && ann.control === 'select') return { stack: obj.index }
				return null
			}
			default:
				return null
		}
	}

	private applyControlStatus(msg: PicturallMessage): StateChange | null {
		const obj = this.objects.get(msg.objectId)
		if (!obj) return null
		const cs = parseControlStatus(msg.body)
		if (!cs) return null

		let perObject = this.controls.get(obj.name)
		if (!perObject) {
			perObject = new Map()
			this.controls.set(obj.name, perObject)
		}
		perObject.set(cs.control, { ...(perObject.get(cs.control) ?? {}), ...cs.params })

		const change: StateChange = {}
		// `info` is a read-only report and the wall clock ticks constantly: neither is something to learn.
		if (cs.control !== 'info' && obj.name !== 'wallclock' && Object.keys(cs.params).length) {
			this.lastLearnable = `set ${obj.name} ${cs.control} ${Object.entries(cs.params)
				.map(([k, v]) => `${k}=${/[\s,"]/.test(v) || v === '' ? JSON.stringify(v) : v}`)
				.join(',')}`
			change.learned = this.lastLearnable
		}

		if (obj.type === 'source' && obj.index !== undefined) {
			const s = this.source(obj.index)
			change.source = obj.index
			if (cs.control === 'selection') {
				const before = `${s.collection}/${s.slot}`
				if (cs.params.collection !== undefined) s.collection = Number(cs.params.collection)
				if (cs.params.slot !== undefined) s.slot = Number(cs.params.slot)
				if (`${s.collection}/${s.slot}` !== before) change.selection = true
			} else if (cs.control === 'info') {
				const p = cs.params
				if (p.media_file !== undefined) {
					if (s.mediaFile !== p.media_file) change.selection = true
					s.mediaFile = p.media_file
				}
				if (p.play_state !== undefined) {
					const ps = Number(p.play_state)
					if (s.playState !== ps) change.playState = true
					s.playState = ps
				}
				if (p.timecode !== undefined) s.timecode = Number(p.timecode)
				if (p.media_length !== undefined) s.mediaLength = Number(p.media_length)
			}
		} else if (obj.type === 'stack' && obj.index !== undefined && cs.control === 'select') {
			const s = this.stack(obj.index)
			const p = cs.params
			if (p.cue_stack !== undefined) {
				const cs2 = Number(p.cue_stack)
				if (s.cuestack !== cs2) change.cuestack = true
				s.cuestack = cs2
			}
			if (p.major !== undefined) s.cue = `${p.major}.${p.minor ?? '0'}`
			change.stack = obj.index
		}
		return change
	}
}
