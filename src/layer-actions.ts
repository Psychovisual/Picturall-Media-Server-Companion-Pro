import type { CompanionActionDefinitions, SomeCompanionActionInputField } from '@companion-module/base'
import type { ServerRole } from './connection.js'
import type { DualController, LogLevel, TargetOption } from './controller.js'
import {
	COLOR_RESET_ORDER,
	COLOR_SETTINGS,
	DEFAULT_EFFECT_PARAMS,
	EFFECT_CHOICES,
	type ColorSetting,
} from './effects.js'
import { pixelsToPosition, topLeftPixelsToPosition, type Macro, type Position } from './position.js'
import { targetField } from './actions.js'
import { MAX_FADE_SECONDS } from './fader.js'
import { Cmd, LayerCmd } from './protocol.js'
import type { ServerState } from './state.js'

/** What the layer actions need from the module. */
export interface LayerActionHost {
	controller: DualController
	log(level: LogLevel, message: string): void
	getMacros(): Macro[]
	saveMacro(name: string, position: Position): void
}

type T = { target: TargetOption }
export type PositionMode = 'none' | 'macro' | 'pixels_centre' | 'pixels_topleft' | 'raw'
export type PositionOptions = {
	pos_mode: PositionMode
	macro: string
	px: number
	py: number
	pw: number
	ph: number
	x: number
	y: number
	scale: number
}
type SetOrStep = 'set' | 'step'
type Fx6 = { p1: number; p2: number; p3: number; p4: number; p5: number; p6: number }
type ColorAll = Record<ColorSetting, number>

export type LayerActionsSchema = {
	select_media_at: { options: T & { layer: number; collection: number; slot: number } & PositionOptions }
	layer_position: { options: T & { layer: number } & PositionOptions }
	layer_capture_macro: { options: { from: ServerRole; layer: number; macro: string } }
	layer_opacity: { options: T & { layer: number; mode: SetOrStep; value: number } }
	layer_opacity_fade: {
		options: T & { layer: number; to: number; seconds: number; from_mode: 'current' | 'value'; from: number }
	}
	layer_rotation: { options: T & { layer: number; which: 'angle' | 'speed' | 'both'; angle: number; speed: number } }
	layer_color: { options: T & { layer: number; setting: ColorSetting; mode: SetOrStep; value: number } }
	layer_color_all: { options: T & { layer: number } & ColorAll }
	layer_color_reset: { options: T & { layer: number } }
	layer_fx: { options: T & { layer: number; slot: number; effect: number } & Fx6 }
	layer_fx_param: { options: T & { layer: number; slot: number; param: number; mode: SetOrStep; value: number } }
	layer_fx_off: { options: T & { layer: number; slot: number } }
}

const layerField: SomeCompanionActionInputField<'layer'> = {
	type: 'number',
	id: 'layer',
	label: 'Layer',
	default: 1,
	min: 1,
	max: 999,
	asInteger: true,
}

function num<K extends string>(
	id: K,
	label: string,
	def: number,
	min: number,
	max: number,
	step = 0.01,
	visible?: string,
) {
	const f: SomeCompanionActionInputField<K> = { type: 'number', id, label, default: def, min, max, step }
	if (visible) f.isVisibleExpression = visible
	return f
}

const setOrStepField: SomeCompanionActionInputField<'mode'> = {
	type: 'dropdown',
	id: 'mode',
	label: 'Mode',
	default: 'set',
	disableAutoExpression: true,
	choices: [
		{ id: 'set', label: 'Set to value' },
		{ id: 'step', label: 'Step by value (+ or -)' },
	],
}

const slotField: SomeCompanionActionInputField<'slot'> = {
	type: 'dropdown',
	id: 'slot',
	label: 'Effect slot',
	default: 1,
	choices: [
		{ id: 1, label: 'Effect 1' },
		{ id: 2, label: 'Effect 2' },
	],
}

function positionFields(macros: Macro[], withNone: boolean): SomeCompanionActionInputField<keyof PositionOptions>[] {
	const is = (m: PositionMode) => `$(options:pos_mode) == '${m}'`
	const pixels = `$(options:pos_mode) == 'pixels_centre' || $(options:pos_mode) == 'pixels_topleft'`
	const modeChoices = [
		...(withNone ? [{ id: 'none', label: "Don't move the layer" }] : []),
		{ id: 'macro', label: 'Macro' },
		{ id: 'pixels_centre', label: 'Pixels: centre X/Y + size' },
		{ id: 'pixels_topleft', label: 'Pixels: top-left X/Y + size' },
		{ id: 'raw', label: 'Picturall values (pos X, pos Y, scale)' },
	]
	return [
		{
			type: 'dropdown',
			id: 'pos_mode',
			label: 'Position',
			default: withNone ? 'none' : 'macro',
			disableAutoExpression: true,
			choices: modeChoices,
		},
		{
			type: 'dropdown',
			id: 'macro',
			label: 'Macro',
			default: macros[0]?.name ?? '',
			allowCustom: true,
			choices: macros.map((m) => ({ id: m.name, label: m.position ? m.name : `${m.name} (not captured yet)` })),
			isVisibleExpression: is('macro'),
		},
		num('px', 'X (pixels, canvas 12288 wide)', 5952, -20000, 40000, 1, pixels),
		num('py', 'Y (pixels, canvas 2848 high)', 1296, -20000, 40000, 1, pixels),
		num('pw', 'Width (pixels)', 11904, 1, 40000, 1, pixels),
		num('ph', 'Height (pixels)', 2592, 1, 40000, 1, pixels),
		num('x', 'Pos X', 0, -100, 100, 0.0001, is('raw')),
		num('y', 'Pos Y', 0, -100, 100, 0.0001, is('raw')),
		num('scale', 'Scale', 1, 0, 100, 0.0001, is('raw')),
	]
}

/** Turn position options into Picturall x/y/scale. Null means "don't move". Throws on bad input. */
export function resolvePosition(o: Partial<PositionOptions>, macros: Macro[]): Position | null {
	switch (o.pos_mode ?? 'none') {
		case 'none':
			return null
		case 'macro': {
			const m = macros.find((x) => x.name === String(o.macro ?? '').trim())
			if (!m) throw new Error(`No macro called "${o.macro}"`)
			if (!m.position) throw new Error(`Macro "${m.name}" has no position yet: capture it first`)
			return m.position
		}
		case 'pixels_centre':
			return pixelsToPosition(Number(o.px), Number(o.py), Number(o.pw), Number(o.ph))
		case 'pixels_topleft':
			return topLeftPixelsToPosition(Number(o.px), Number(o.py), Number(o.pw), Number(o.ph))
		case 'raw':
			return { x: Number(o.x), y: Number(o.y), scale: Number(o.scale) }
		default:
			throw new Error(`Unknown position mode "${o.pos_mode}"`)
	}
}

function positionCmd(layer: unknown, p: Position): string {
	return LayerCmd.composition(layer, { x: p.x, y: p.y, scale: p.scale })
}

/** The current position of a layer as a server reports it, or null if unknown. */
export function currentPosition(state: ServerState, layer: number): Position | null {
	const o = `layer${layer}`
	const x = state.num(o, 'composition', 'x')
	const y = state.num(o, 'composition', 'y')
	const scale = state.num(o, 'composition', 'scale')
	return x !== undefined && y !== undefined && scale !== undefined ? { x, y, scale } : null
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round = (v: number) => Math.round(v * 1e6) / 1e6

export function buildLayerActions(host: LayerActionHost): CompanionActionDefinitions<LayerActionsSchema> {
	const c = host.controller
	const macros = host.getMacros()
	const TARGET_FIELD = targetField(c.defaultTarget)

	const send = (target: unknown, build: () => string | string[]) => {
		let cmds: string | string[]
		try {
			cmds = build()
		} catch (e) {
			host.log('warn', `Action skipped: ${(e as Error).message}`)
			return
		}
		c.send(target, cmds)
	}

	/** State of the server Learn and Step read from: the first connected targeted server, Main first. */
	const refState = (target: unknown): ServerState | null => {
		const r = c.referenceServer(target)
		return r ? c.states[r] : null
	}
	const learnFail = (what: string) => {
		host.log('warn', `Learn: ${what}`)
		return undefined
	}

	return {
		select_media_at: {
			name: 'Layer: select media and position',
			description: 'Moves the layer first (if a position is chosen), then selects the media, so it appears in place.',
			options: [
				TARGET_FIELD,
				layerField,
				num('collection', 'Collection', 0, 0, 999, 1),
				num('slot', 'Slot', 1, 0, 9999, 1),
				...positionFields(host.getMacros(), true),
			],
			callback: (a) =>
				send(a.options.target, () => {
					const p = resolvePosition(a.options, host.getMacros())
					const sel = Cmd.selectMedia(a.options.layer, a.options.collection, a.options.slot)
					return p ? [positionCmd(a.options.layer, p), sel] : [sel]
				}),
		},
		layer_position: {
			name: 'Layer: position',
			description: 'Learn reads the layer position from the server, as Picturall values.',
			options: [TARGET_FIELD, layerField, ...positionFields(macros, false)],
			learn: (a) => {
				const p = refState(a.options.target) && currentPosition(refState(a.options.target)!, Number(a.options.layer))
				if (!p) return learnFail(`no position reported for layer ${a.options.layer} yet`)
				return { pos_mode: 'raw', x: round(p.x), y: round(p.y), scale: round(p.scale) }
			},
			callback: (a) =>
				send(a.options.target, () => {
					const p = resolvePosition(a.options, host.getMacros())
					return p ? positionCmd(a.options.layer, p) : []
				}),
		},
		layer_capture_macro: {
			name: 'Layer: capture position into macro',
			description:
				"Saves a layer's current position into a macro in the connection settings. Sends nothing to the servers.",
			options: [
				{
					type: 'dropdown',
					id: 'from',
					label: 'Read from',
					default: 'main',
					choices: [
						{ id: 'main', label: 'Main' },
						{ id: 'backup', label: 'Backup' },
					],
				},
				layerField,
				{
					type: 'dropdown',
					id: 'macro',
					label: 'Macro (pick one or type a new name)',
					default: macros[0]?.name ?? 'NEW_MACRO',
					allowCustom: true,
					choices: macros.map((m) => ({ id: m.name, label: m.name })),
				},
			],
			callback: (a) => {
				const name = String(a.options.macro ?? '').trim()
				if (!name || /[=#\n]/.test(name)) {
					host.log('warn', `Capture skipped: "${name}" is not a usable macro name`)
					return
				}
				const role = a.options.from === 'backup' ? 'backup' : 'main'
				const p = currentPosition(c.states[role], Number(a.options.layer))
				if (!p) {
					host.log('warn', `Capture skipped: ${role} hasn't reported a position for layer ${a.options.layer}`)
					return
				}
				host.saveMacro(name, p)
				host.log('info', `Macro ${name} = ${p.x}, ${p.y}, ${p.scale} (layer ${a.options.layer} on ${role})`)
			},
		},
		layer_opacity: {
			name: 'Layer: opacity',
			description: '0 to 1, as Commander shows Intensity. Step adds to the current value and stays within 0 to 1.',
			options: [TARGET_FIELD, layerField, setOrStepField, num('value', 'Value', 1, -1, 1, 0.01)],
			learn: (a) => {
				const v = refState(a.options.target)?.num(`layer${a.options.layer}`, 'composition', 'intensity')
				return v === undefined ? learnFail('no opacity reported yet') : { mode: 'set', value: round(v) }
			},
			callback: (a) =>
				send(a.options.target, () => {
					let v = Number(a.options.value)
					if (a.options.mode === 'step') {
						const cur = refState(a.options.target)?.num(`layer${a.options.layer}`, 'composition', 'intensity') ?? 1
						v = cur + v
					}
					for (const role of c.resolveTarget(a.options.target)) c.fader.cancel(role, Number(a.options.layer))
					return LayerCmd.composition(a.options.layer, { intensity: round(clamp(v, 0, 1)) })
				}),
		},
		layer_opacity_fade: {
			name: 'Layer: fade opacity',
			description:
				'Fades the layer opacity to a value over time, no Wait needed. Picturall has no timed fade, so the module sends ' +
				'25 small steps a second. A new fade or opacity action on the same layer takes over from where it is.',
			options: [
				TARGET_FIELD,
				layerField,
				num('to', 'Fade to (0 to 1)', 0, 0, 1, 0.01),
				num('seconds', `Time (seconds, up to ${MAX_FADE_SECONDS})`, 1, 0, MAX_FADE_SECONDS, 0.1),
				{
					type: 'dropdown',
					id: 'from_mode',
					label: 'Start from',
					default: 'current',
					disableAutoExpression: true,
					choices: [
						{ id: 'current', label: 'Where the layer is now' },
						{ id: 'value', label: 'A set value' },
					],
				},
				num('from', 'Start value (0 to 1)', 1, 0, 1, 0.01, "$(options:from_mode) == 'value'"),
			],
			callback: (a) => {
				const o = a.options
				const layer = Number(o.layer)
				if (!Number.isInteger(layer) || layer < 1) {
					host.log('warn', `Action skipped: Layer must be a whole number of at least 1, got "${o.layer}"`)
					return
				}
				const to = clamp(Number(o.to), 0, 1)
				const seconds = Number(o.seconds)
				if (!Number.isFinite(to) || !Number.isFinite(seconds)) {
					host.log('warn', 'Action skipped: fade value and time must be numbers')
					return
				}
				const roles = c.resolveTarget(o.target)
				for (const role of roles) c.fader.cancel(role, layer)
				for (const role of roles) {
					const from =
						o.from_mode === 'value'
							? clamp(Number(o.from), 0, 1)
							: (c.states[role].num(`layer${layer}`, 'composition', 'intensity') ?? 1)
					c.fader.start(role, layer, from, to, seconds, (v) => LayerCmd.composition(layer, { intensity: v }))
				}
			},
		},
		layer_rotation: {
			name: 'Layer: rotation and spin',
			options: [
				TARGET_FIELD,
				layerField,
				{
					type: 'dropdown',
					id: 'which',
					label: 'Set',
					default: 'angle',
					disableAutoExpression: true,
					choices: [
						{ id: 'angle', label: 'Rotation' },
						{ id: 'speed', label: 'Rotation speed' },
						{ id: 'both', label: 'Rotation and speed' },
					],
				},
				num('angle', 'Rotation (degrees)', 0, -3600, 3600, 0.1, "$(options:which) != 'speed'"),
				num('speed', 'Rotation speed', 0, -1000, 1000, 0.1, "$(options:which) != 'angle'"),
			],
			learn: (a) => {
				const s = refState(a.options.target)
				const o = `layer${a.options.layer}`
				const angle = s?.num(o, 'composition', 'rotation')
				const speed = s?.num(o, 'composition', 'rotation_speed')
				if (angle === undefined && speed === undefined) return learnFail('no rotation reported yet')
				return { which: 'both', angle: angle ?? 0, speed: speed ?? 0 }
			},
			callback: (a) =>
				send(a.options.target, () => {
					const p: Record<string, number> = {}
					if (a.options.which !== 'speed') p.rotation = Number(a.options.angle)
					if (a.options.which !== 'angle') p.rotation_speed = Number(a.options.speed)
					return LayerCmd.composition(a.options.layer, p)
				}),
		},
		layer_color: {
			name: 'Layer: colour correction',
			description: '1.0 is neutral. Step adds to the current value.',
			options: [
				TARGET_FIELD,
				layerField,
				{ type: 'dropdown', id: 'setting', label: 'Setting', default: 'brightness', choices: [...COLOR_SETTINGS] },
				setOrStepField,
				num('value', 'Value', 1, -4, 4, 0.01),
			],
			learn: (a) => {
				const v = refState(a.options.target)?.num(`layer${a.options.layer}`, 'color', a.options.setting)
				return v === undefined ? learnFail(`no ${a.options.setting} reported yet`) : { mode: 'set', value: round(v) }
			},
			callback: (a) =>
				send(a.options.target, () => {
					let v = Number(a.options.value)
					if (a.options.mode === 'step') {
						v += refState(a.options.target)?.num(`layer${a.options.layer}`, 'color', a.options.setting) ?? 1
					}
					return LayerCmd.color(a.options.layer, { [a.options.setting]: round(Math.max(0, v)) })
				}),
		},
		layer_color_all: {
			name: 'Layer: colour correction, all settings',
			description: 'Sets all ten values in one go. Learn copies them from the server.',
			options: [TARGET_FIELD, layerField, ...COLOR_SETTINGS.map((s) => num(s.id, s.label, 1, 0, 4, 0.01))],
			learn: (a) => {
				const s = refState(a.options.target)
				const out: Partial<ColorAll> = {}
				for (const k of COLOR_RESET_ORDER) {
					const v = s?.num(`layer${a.options.layer}`, 'color', k)
					if (v !== undefined) out[k] = round(v)
				}
				return Object.keys(out).length ? out : learnFail('no colour values reported yet')
			},
			callback: (a) =>
				send(a.options.target, () => {
					const p: Record<string, number> = {}
					for (const k of COLOR_RESET_ORDER) p[k] = Number(a.options[k])
					return LayerCmd.color(a.options.layer, p)
				}),
		},
		layer_color_reset: {
			name: 'Layer: colour correction reset',
			description: 'All ten settings back to 1.0, like the Reset button in Commander',
			options: [TARGET_FIELD, layerField],
			callback: (a) =>
				send(a.options.target, () =>
					LayerCmd.color(a.options.layer, Object.fromEntries(COLOR_RESET_ORDER.map((k) => [k, 1]))),
				),
		},
		layer_fx: {
			name: 'Layer: effect',
			description:
				'Picks an effect for slot 1 or 2, with its six parameters (0 to 1). Learn copies the effect and parameters from the server.',
			options: [
				TARGET_FIELD,
				layerField,
				slotField,
				{
					type: 'dropdown',
					id: 'effect',
					label: 'Effect',
					default: 1,
					choices: EFFECT_CHOICES,
					minChoicesForSearch: 0,
				},
				num('p1', 'Parameter 1 (Wave: amplitude)', DEFAULT_EFFECT_PARAMS[0], 0, 1, 0.01),
				num('p2', 'Parameter 2 (Wave: amplitude aspect)', DEFAULT_EFFECT_PARAMS[1], 0, 1, 0.01),
				num('p3', 'Parameter 3 (Wave: frequency)', DEFAULT_EFFECT_PARAMS[2], 0, 1, 0.01),
				num('p4', 'Parameter 4 (Wave: frequency aspect)', DEFAULT_EFFECT_PARAMS[3], 0, 1, 0.01),
				num('p5', 'Parameter 5 (Wave: speed)', DEFAULT_EFFECT_PARAMS[4], 0, 1, 0.01),
				num('p6', 'Parameter 6', DEFAULT_EFFECT_PARAMS[5], 0, 1, 0.01),
			],
			learn: (a) => {
				const s = refState(a.options.target)
				if (!s) return learnFail('no server connected')
				const fx = s.effect(Number(a.options.layer), Number(a.options.slot))
				if (fx.id === undefined)
					return learnFail(`no effect reported for layer ${a.options.layer} slot ${a.options.slot} yet`)
				const p = fx.params.map((v, i) => (Number.isFinite(v) ? round(v) : DEFAULT_EFFECT_PARAMS[i]))
				return { effect: fx.id, p1: p[0], p2: p[1], p3: p[2], p4: p[3], p5: p[4], p6: p[5] }
			},
			callback: (a) =>
				send(a.options.target, () => {
					const o = a.options
					return LayerCmd.effect(o.layer, o.slot, o.effect, [o.p1, o.p2, o.p3, o.p4, o.p5, o.p6].map(Number))
				}),
		},
		layer_fx_param: {
			name: 'Layer: effect parameter',
			description: 'Changes one parameter of the effect already in the slot. Values stay within 0 to 1.',
			options: [
				TARGET_FIELD,
				layerField,
				slotField,
				{
					type: 'dropdown',
					id: 'param',
					label: 'Parameter',
					default: 1,
					choices: [1, 2, 3, 4, 5, 6].map((n) => ({ id: n, label: `Parameter ${n}` })),
				},
				setOrStepField,
				num('value', 'Value', 0.5, -1, 1, 0.01),
			],
			learn: (a) => {
				const fx = refState(a.options.target)?.effect(Number(a.options.layer), Number(a.options.slot))
				const v = fx?.params[Number(a.options.param) - 1]
				return v === undefined || !Number.isFinite(v)
					? learnFail('no effect parameters reported yet')
					: { mode: 'set', value: round(v) }
			},
			callback: (a) =>
				send(a.options.target, () => {
					let v = Number(a.options.value)
					if (a.options.mode === 'step') {
						const cur = refState(a.options.target)?.effect(Number(a.options.layer), Number(a.options.slot)).params[
							Number(a.options.param) - 1
						]
						v += Number.isFinite(cur) ? (cur as number) : 0.5
					}
					return LayerCmd.effectParam(a.options.layer, a.options.slot, a.options.param, round(clamp(v, 0, 1)))
				}),
		},
		layer_fx_off: {
			name: 'Layer: effect off',
			description: 'Sets the slot to "none" (effect 0) with default parameters',
			options: [TARGET_FIELD, layerField, slotField],
			callback: (a) =>
				send(a.options.target, () => LayerCmd.effect(a.options.layer, a.options.slot, 0, DEFAULT_EFFECT_PARAMS)),
		},
	}
}
