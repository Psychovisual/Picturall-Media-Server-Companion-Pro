import type { CompanionVariableDefinitions, CompanionVariableValues } from '@companion-module/base'
import { ROLE_LABEL, type ConnectionState, type ServerRole } from './connection.js'
import { NUM_PLAYBACKS, ROLES, type DualController } from './controller.js'
import { effectName } from './effects.js'
import { fmt } from './position.js'
import { formatTime, playStateName } from './protocol.js'

export const DEFAULT_NUM_LAYERS = 32

const STATE_TEXT: Record<ConnectionState, string> = {
	disabled: 'Not used',
	connecting: 'Connecting',
	starting: 'Starting',
	ready: 'Connected',
	offline: 'Offline',
}

/** How many layers get variables: 32, or more if a server reports more sources. */
export function layerCount(controller: DualController): number {
	return Math.max(DEFAULT_NUM_LAYERS, ...ROLES.map((r) => controller.states[r].maxSourceIndex()))
}

export function buildVariableDefinitions(numLayers: number): CompanionVariableDefinitions {
	const defs: CompanionVariableDefinitions = {
		status: { name: 'Servers connected, e.g. "Main + Backup"' },
	}
	for (const role of ROLES) {
		const L = ROLE_LABEL[role]
		defs[`${role}_status`] = { name: `${L}: connection` }
		defs[`${role}_version`] = { name: `${L}: server software version` }
		for (let n = 1; n <= numLayers; n++) {
			defs[`${role}_layer${n}_collection`] = { name: `${L}: layer ${n} collection` }
			defs[`${role}_layer${n}_slot`] = { name: `${L}: layer ${n} slot` }
			defs[`${role}_layer${n}_media`] = { name: `${L}: layer ${n} media file` }
			defs[`${role}_layer${n}_playstate`] = { name: `${L}: layer ${n} play state` }
			defs[`${role}_layer${n}_elapsed`] = { name: `${L}: layer ${n} elapsed` }
			defs[`${role}_layer${n}_remaining`] = { name: `${L}: layer ${n} remaining` }
			defs[`${role}_layer${n}_position`] = { name: `${L}: layer ${n} position "x, y, scale"` }
			defs[`${role}_layer${n}_opacity`] = { name: `${L}: layer ${n} opacity (0 to 1)` }
			defs[`${role}_layer${n}_fx1`] = { name: `${L}: layer ${n} effect 1` }
			defs[`${role}_layer${n}_fx2`] = { name: `${L}: layer ${n} effect 2` }
		}
		for (let n = 1; n <= NUM_PLAYBACKS; n++) {
			defs[`${role}_playback${n}_cuestack`] = { name: `${L}: playback ${n} cue stack` }
			defs[`${role}_playback${n}_cue`] = { name: `${L}: playback ${n} cue` }
			defs[`${role}_playback${n}_state`] = { name: `${L}: playback ${n} state` }
			defs[`${role}_playback${n}_progress`] = { name: `${L}: playback ${n} fade progress` }
		}
	}
	return defs
}

function overallStatus(controller: DualController): string {
	const up = ROLES.filter((r) => controller.connections[r].state === 'ready').map((r) => ROLE_LABEL[r])
	return up.length ? up.join(' + ') : 'None'
}

/** Every variable value, computed from the current state. */
export function computeVariableValues(controller: DualController, numLayers: number): CompanionVariableValues {
	const v: CompanionVariableValues = { status: overallStatus(controller) }
	for (const role of ROLES) Object.assign(v, computeServerValues(controller, role, numLayers))
	return v
}

function computeServerValues(controller: DualController, role: ServerRole, numLayers: number): CompanionVariableValues {
	const st = controller.states[role]
	const v: CompanionVariableValues = {
		[`${role}_status`]: STATE_TEXT[controller.connections[role].state],
		[`${role}_version`]: st.version,
	}
	for (let n = 1; n <= numLayers; n++) {
		const s = st.sources.get(n)
		v[`${role}_layer${n}_collection`] = s?.collection ?? ''
		v[`${role}_layer${n}_slot`] = s?.slot ?? ''
		v[`${role}_layer${n}_media`] = s?.mediaFile ?? ''
		v[`${role}_layer${n}_playstate`] = playStateName(s?.playState)
		v[`${role}_layer${n}_elapsed`] = s?.timecode !== undefined ? formatTime(s.timecode) : ''
		v[`${role}_layer${n}_remaining`] =
			s?.timecode !== undefined && s.mediaLength !== undefined ? formatTime(s.mediaLength - s.timecode) : ''
		const o = `layer${n}`
		const x = st.num(o, 'composition', 'x')
		const y = st.num(o, 'composition', 'y')
		const scale = st.num(o, 'composition', 'scale')
		v[`${role}_layer${n}_position`] =
			x !== undefined && y !== undefined && scale !== undefined ? `${short(x)}, ${short(y)}, ${short(scale)}` : ''
		const opacity = st.num(o, 'composition', 'intensity')
		v[`${role}_layer${n}_opacity`] = opacity !== undefined ? short(opacity) : ''
		for (const slot of [1, 2]) {
			const id = st.effect(n, slot).id
			v[`${role}_layer${n}_fx${slot}`] = id !== undefined ? effectName(id) : ''
		}
	}
	for (let n = 1; n <= NUM_PLAYBACKS; n++) {
		const s = st.stacks.get(n)
		v[`${role}_playback${n}_cuestack`] = s?.cuestack ?? ''
		v[`${role}_playback${n}_cue`] = s?.cue ?? ''
		v[`${role}_playback${n}_state`] = s?.state ?? ''
		v[`${role}_playback${n}_progress`] = s?.progress ?? ''
	}
	return v
}

/** Six decimals at most, like Commander shows them */
function short(n: number): string {
	return fmt(Math.round(n * 1e6) / 1e6)
}

/**
 * Sends only the variables that changed, at most every `intervalMs`, because a playing layer
 * reports its timecode many times a second.
 */
export class VariablePublisher {
	private last: CompanionVariableValues = {}
	private timer: NodeJS.Timeout | null = null

	constructor(
		private readonly compute: () => CompanionVariableValues,
		private readonly publish: (values: CompanionVariableValues) => void,
		private readonly intervalMs = 100,
	) {}

	/** Ask for a refresh. Several requests within the interval become one. */
	request(): void {
		if (this.timer) return
		this.timer = setTimeout(() => {
			this.timer = null
			this.flush()
		}, this.intervalMs)
	}

	/** Publish changes now. */
	flush(): void {
		const next = this.compute()
		const diff: CompanionVariableValues = {}
		let any = false
		for (const [k, val] of Object.entries(next)) {
			if (this.last[k] !== val) {
				diff[k] = val
				any = true
			}
		}
		this.last = next
		if (any) this.publish(diff)
	}

	/** Forget what was published, e.g. after variable definitions change. */
	reset(): void {
		this.last = {}
	}

	stop(): void {
		if (this.timer) clearTimeout(this.timer)
		this.timer = null
	}
}
