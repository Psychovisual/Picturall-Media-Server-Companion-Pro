/**
 * Pure helpers for the Picturall TCP control protocol (port 11000).
 *
 * Nothing in this file touches the network, so it can be unit tested on its own.
 * Command syntax comes from the stock Bitfocus module, Analog Way's TCP/IP quick start guide
 * and a Picturall Commander 3.5.8 command log captured on the rig (27 Nov 2026).
 */

import { fmt } from './position.js'

export const DEFAULT_PORT = 11000

/** A parsed `MSG(a, objectId, code, body)` line. */
export interface PicturallMessage {
	a: number
	objectId: number
	code: number
	body: string
}

/** Message codes seen from firmware 3.5.x */
export const MsgCode = {
	/** control status: `<control> key=value,...` */
	ControlStatus: 13,
	/** reply to `enum_objects`: `id:name:\nid:name:...` */
	EnumObjects: 15,
	/** change announcement: `source="sourceN.selection.slot|collection", state="Done"` */
	Announcement: 31,
	/** playback (stack) transition state */
	StackState: 32,
} as const

const MSG_RE = /^MSG\((\d+),\s*(\d+),\s*(\d+),\s*(.*)\)\s*$/

export function parseMessage(line: string): PicturallMessage | null {
	const m = MSG_RE.exec(line.trim())
	if (!m) return null
	return { a: Number(m[1]), objectId: Number(m[2]), code: Number(m[3]), body: m[4] }
}

export interface PicturallObject {
	id: number
	name: string
	/** `source`, `layer`, `stack`, `audio`... when the name ends with a number */
	type?: string
	/** the number at the end of the name, e.g. 5 for `source5` */
	index?: number
}

/**
 * Parse the body of an `enum_objects` reply. Pairs are separated by a literal backslash-n
 * (two characters) and every name ends with `:`.
 */
export function parseEnumObjects(body: string): PicturallObject[] {
	const out: PicturallObject[] = []
	for (const pair of body.split(/\\n|\n/)) {
		const trimmed = pair.trim()
		if (!trimmed) continue
		const sep = trimmed.indexOf(':')
		if (sep <= 0) continue
		const id = Number(trimmed.slice(0, sep))
		const name = trimmed.slice(sep + 1).replace(/:+$/, '')
		if (!Number.isFinite(id) || !name) continue
		const obj: PicturallObject = { id, name }
		const typed = /^([a-zA-Z_]+?)(\d+)$/.exec(name)
		if (typed) {
			obj.type = typed[1]
			obj.index = Number(typed[2])
		}
		out.push(obj)
	}
	return out
}

/** Split `a=1,b="x, y",c=2` into an object, keeping quoted values whole and unquoting them. */
export function parseParams(text: string): Record<string, string> {
	const out: Record<string, string> = {}
	let i = 0
	const n = text.length
	while (i < n) {
		while (i < n && (text[i] === ',' || text[i] === ' ')) i++
		const eq = text.indexOf('=', i)
		if (eq < 0) break
		const key = text.slice(i, eq).trim()
		i = eq + 1
		let value = ''
		if (text[i] === '"') {
			i++
			while (i < n && text[i] !== '"') {
				if (text[i] === '\\' && i + 1 < n) i++
				value += text[i]
				i++
			}
			i++ // closing quote
		} else {
			const comma = text.indexOf(',', i)
			const end = comma < 0 ? n : comma
			value = text.slice(i, end).trim()
			i = end
		}
		if (key) out[key] = value
	}
	return out
}

export interface ControlStatus {
	control: string
	params: Record<string, string>
}

/** Parse the body of a code 13 control status: `<control> key=value,...` */
export function parseControlStatus(body: string): ControlStatus | null {
	const m = /^(\w+)\s*(.*)$/.exec(body.trim())
	if (!m) return null
	return { control: m[1], params: parseParams(m[2]) }
}

export interface StackState {
	state: string
	progress: number
	timing: number[]
}

/** Parse the body of a code 32 stack state: `state="...", progress=0.5, timing=0.0/1.0/0.0` */
export function parseStackState(body: string): StackState | null {
	const m = /state="(.*?)",\s*progress=([\d.]+),\s*timing=([\d.]+)\/([\d.]+)\/([\d.]+)/.exec(body)
	if (!m) return null
	return { state: m[1], progress: Number(m[2]), timing: [Number(m[3]), Number(m[4]), Number(m[5])] }
}

export interface Announcement {
	object: string
	control: string
	params: string[]
	state: string
}

/** Parse the body of a code 31 announcement: `source="source5.selection.slot|collection", state="Done"` */
export function parseAnnouncement(body: string): Announcement | null {
	const m = /source="([^".]+)\.([^".]+)\.([^"]*)"(?:,\s*state="([^"]*)")?/.exec(body)
	if (!m) return null
	return { object: m[1], control: m[2], params: m[3] ? m[3].split('|') : [], state: m[4] ?? '' }
}

export function parseVersion(line: string): string | null {
	const m = /config->version=([\d.]+)/.exec(line)
	return m ? m[1] : null
}

export function isShowRunning(line: string): boolean {
	return /Show running!\s*$/i.test(line)
}

export function parseUnknownCommand(line: string): string | null {
	const m = /Unknown command: "(.+?)"/.exec(line)
	return m ? m[1] : null
}

/** Play states used by `control play_state_req` and reported in `info play_state` */
export const PlayState = {
	Play: 0,
	Pause: 5,
	Stop: 6,
} as const

export function playStateName(state: number | undefined): string {
	switch (state) {
		case PlayState.Play:
			return 'Play'
		case PlayState.Pause:
			return 'Pause'
		case PlayState.Stop:
			return 'Stop'
		default:
			return ''
	}
}

/** Timecodes from the server are in nanoseconds. Returns `h:mm:ss`. */
export function formatTime(nanoseconds: number): string {
	if (!Number.isFinite(nanoseconds) || nanoseconds < 0) nanoseconds = 0
	const totalSeconds = Math.floor(nanoseconds / 1e9)
	const h = Math.floor(totalSeconds / 3600)
	const m = Math.floor((totalSeconds % 3600) / 60)
	const s = totalSeconds % 60
	return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/**
 * Parse a layer list like `2, 11-24` or `1 3 5-7` into sorted unique numbers.
 * Invalid parts are ignored. Ranges are capped at 512 entries to avoid runaway input.
 */
export function parseLayerList(text: string): number[] {
	const out = new Set<number>()
	for (const part of String(text).split(/[\s,;]+/)) {
		if (!part) continue
		const range = /^(\d+)\s*-\s*(\d+)$/.exec(part)
		if (range) {
			let a = Number(range[1])
			let b = Number(range[2])
			if (a > b) [a, b] = [b, a]
			for (let i = a; i <= b && i - a < 512; i++) if (i > 0) out.add(i)
			continue
		}
		const single = Number(part)
		if (Number.isInteger(single) && single > 0) out.add(single)
	}
	return [...out].sort((x, y) => x - y)
}

/** Parse a cue like `3`, `3.0` or `3.12` into major/minor. */
export function parseCue(text: string): { major: number; minor: number } | null {
	const m = /^\s*(\d+)(?:\.(\d+))?\s*$/.exec(String(text))
	if (!m) return null
	return { major: Number(m[1]), minor: m[2] === undefined ? 0 : Number(m[2]) }
}

function posInt(value: unknown, name: string, min = 1): number {
	const n = Number(value)
	if (!Number.isInteger(n) || n < min)
		throw new Error(`${name} must be a whole number of at least ${min}, got "${value}"`)
	return n
}

/** Command builders. Each returns one line without the trailing line feed. */
export const Cmd = {
	selectMedia(layer: unknown, collection: unknown, slot: unknown): string {
		return `set source${posInt(layer, 'Layer')} selection slot=${posInt(slot, 'Slot', 0)},collection=${posInt(collection, 'Collection', 0)}`
	},
	playState(layer: unknown, state: number): string {
		return `set source${posInt(layer, 'Layer')} control play_state_req=${state}`
	},
	seek(layer: unknown, kind: SeekKind): string {
		const l = posInt(layer, 'Layer')
		switch (kind) {
			case 'in':
				return `set source${l} control seek=0.0`
			case 'out':
				return `set source${l} control seek=1.0`
			case 'prev':
				return `set source${l} tools step=-1`
			case 'next':
				return `set source${l} tools step=1`
		}
	},
	endAction(layer: unknown, action: unknown): string {
		return `set source${posInt(layer, 'Layer')} control media_end_action=${posInt(action, 'End action', 0)}`
	},
	runCue(cue: unknown): string {
		return `cue ${posInt(cue, 'Cue')}`
	},
	playbackGo(playback: unknown): string {
		return `set stack${posInt(playback, 'Playback')} control command=1`
	},
	playbackGoto(playback: unknown, cue: unknown): string {
		const parsed = parseCue(String(cue))
		if (!parsed) throw new Error(`Cue must look like 3 or 3.1, got "${cue}"`)
		return `set stack${posInt(playback, 'Playback')} select major=${parsed.major},minor=${parsed.minor}`
	},
	playbackSelectCuestack(playback: unknown, cuestack: unknown): string {
		return `set stack${posInt(playback, 'Playback')} select cue_stack=${posInt(cuestack, 'Cue stack')},major=0,minor=0`
	},
	playbackRelease(playback: unknown): string {
		return `set stack${posInt(playback, 'Playback')} select cue_stack=0`
	},
}

/** `k=v,k=v` with numbers written the way Picturall expects (always a decimal point) */
function numberParams(params: Record<string, number>): string {
	const parts = Object.entries(params).map(([k, v]) => {
		if (!Number.isFinite(v)) throw new Error(`${k} must be a number, got "${v}"`)
		return `${k}=${fmt(v)}`
	})
	if (!parts.length) throw new Error('Nothing to set')
	return parts.join(',')
}

/** Commands for a layer's composition, colour and effects, as Commander sends them. */
export const LayerCmd = {
	composition(layer: unknown, params: Record<string, number>): string {
		return `set layer${posInt(layer, 'Layer')} composition ${numberParams(params)}`
	},
	drawMode(layer: unknown, mode: unknown): string {
		return `set layer${posInt(layer, 'Layer')} composition draw_mode=${posInt(mode, 'Draw mode', 0)}`
	},
	color(layer: unknown, params: Record<string, number>): string {
		return `set layer${posInt(layer, 'Layer')} color ${numberParams(params)}`
	},
	/** Pick an effect: Commander always sends the id with all six parameters */
	effect(layer: unknown, slot: unknown, id: unknown, params: readonly number[]): string {
		const s = posInt(slot, 'Effect slot')
		if (s > 2) throw new Error(`Effect slot must be 1 or 2, got "${slot}"`)
		const p: Record<string, number> = {}
		for (let i = 0; i < 6; i++) p[`param${i + 1}`] = params[i]
		return `set fx_l${posInt(layer, 'Layer')}_fx${s} fx id=${posInt(id, 'Effect', 0)},${numberParams(p)}`
	},
	effectParam(layer: unknown, slot: unknown, param: unknown, value: number): string {
		const s = posInt(slot, 'Effect slot')
		if (s > 2) throw new Error(`Effect slot must be 1 or 2, got "${slot}"`)
		const n = posInt(param, 'Parameter')
		if (n > 6) throw new Error(`Parameter must be 1 to 6, got "${param}"`)
		return `set fx_l${posInt(layer, 'Layer')}_fx${s} fx ${numberParams({ [`param${n}`]: value })}`
	},
}

export type SeekKind = 'in' | 'out' | 'prev' | 'next'

/** Lines sent after `Show running!`, in this order. */
export function startupCommands(numPlaybacks: number): string[] {
	const cmds = ['loglevel all', 'config', 'receiving all', 'enum_objects']
	for (let i = 1; i <= numPlaybacks; i++) cmds.push(`ctrl_status stack${i}`)
	return cmds
}

/** True for chatty lines that should stay out of the protocol capture log. */
export function isNoise(line: string): boolean {
	return /info timecode=\d+,tz_offset=/.test(line) || /^\s*$/.test(line)
}
