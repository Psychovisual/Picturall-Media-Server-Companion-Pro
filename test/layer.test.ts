import { describe, expect, it } from 'vitest'
import { targetField } from '../src/actions.js'
import { DEFAULT_CONFIG } from '../src/config.js'
import { keepPre021Defaults } from '../src/upgrades.js'
import { EFFECT_CHOICES, effectName } from '../src/effects.js'
import { resolvePosition } from '../src/layer-actions.js'
import { samePosition } from '../src/layer-feedbacks.js'
import {
	DEFAULT_MACROS_TEXT,
	fmt,
	parseMacros,
	pixelsToPosition,
	setMacro,
	topLeftPixelsToPosition,
} from '../src/position.js'
import { LayerCmd, parseMessage } from '../src/protocol.js'
import { ServerState } from '../src/state.js'

describe('layer calculator maths', () => {
	it('matches the rig calibration (8754 x 1989 layer centred at 5952, 1296)', () => {
		const p = pixelsToPosition(5952, 1296, 8754, 1989)
		expect(p.x).toBeCloseTo(-0.015625, 6)
		expect(p.y).toBeCloseTo(0.010417, 6)
		expect(p.scale).toBeCloseTo(0.712402, 6)
	})
	it('top-left mode is the same rectangle', () => {
		expect(topLeftPixelsToPosition(5952 - 4377, 1296 - 994.5, 8754, 1989)).toEqual(
			pixelsToPosition(5952, 1296, 8754, 1989),
		)
	})
	it('full canvas is centred at scale 1', () => {
		expect(pixelsToPosition(6144, 1424, 12288, 2848)).toEqual({ x: 0, y: 0, scale: 1 })
	})
})

describe('numbers as Picturall expects them', () => {
	it('always has a decimal point and never an exponent', () => {
		expect(fmt(0)).toBe('0.0')
		expect(fmt(1)).toBe('1.0')
		expect(fmt(-0.015625)).toBe('-0.015625')
		expect(fmt(1e-7)).toBe('0.0000001')
		expect(fmt(0.1 + 0.2)).toBe('0.3')
		expect(() => fmt(NaN)).toThrow()
	})
})

describe('macros', () => {
	it('parses values, uncaptured names, notes and duplicates', () => {
		expect(parseMacros('# note\nA = 0.1, -0.2, 0.5\nB =\nA = 9, 9, 9\nC = 1, 2\n\n')).toEqual([
			{ name: 'A', position: { x: 0.1, y: -0.2, scale: 0.5 } },
			{ name: 'B', position: null },
			{ name: 'C', position: null },
		])
	})
	it('the default list parses: three examples and one not captured', () => {
		const m = parseMacros(DEFAULT_MACROS_TEXT)
		expect(m[1]).toEqual({ name: 'LEFT_HALF', position: { x: -0.25, y: 0, scale: 0.5 } })
		expect(m[3]).toEqual({ name: 'NOT_CAPTURED_YET', position: null })
	})
	it('setMacro replaces one line and keeps the rest', () => {
		const text = '# note\nA =\nB = 1.0, 1.0, 1.0'
		expect(setMacro(text, 'A', { x: 0.5, y: 0, scale: 1 })).toBe('# note\nA = 0.5, 0.0, 1.0\nB = 1.0, 1.0, 1.0')
		expect(setMacro(text + '\n\n', 'NEW', { x: 0, y: 0, scale: 0.25 })).toBe(text + '\nNEW = 0.0, 0.0, 0.25')
	})
	it('resolvePosition refuses missing or uncaptured macros', () => {
		const macros = parseMacros('A = 0.1, 0.2, 0.3\nB =')
		expect(resolvePosition({ pos_mode: 'macro', macro: 'A' }, macros)).toEqual({ x: 0.1, y: 0.2, scale: 0.3 })
		expect(() => resolvePosition({ pos_mode: 'macro', macro: 'B' }, macros)).toThrow(/capture it first/)
		expect(() => resolvePosition({ pos_mode: 'macro', macro: 'Z' }, macros)).toThrow(/No macro/)
		expect(resolvePosition({ pos_mode: 'none' }, macros)).toBeNull()
	})
	it('feedback tolerance ignores the rounding Commander shows', () => {
		expect(
			samePosition({ x: -0.015625, y: 0.0104166, scale: 0.7124023 }, { x: -0.015625, y: 0.010417, scale: 0.712402 }),
		).toBe(true)
		expect(samePosition({ x: 0, y: 0, scale: 1 }, { x: 0.001, y: 0, scale: 1 })).toBe(false)
	})
})

describe('layer commands, byte for byte as Commander sends them', () => {
	it('composition, colour and draw mode', () => {
		expect(LayerCmd.composition(3, { intensity: 0.5 })).toBe('set layer3 composition intensity=0.5')
		expect(LayerCmd.composition(3, { rotation: 90, rotation_speed: 0 })).toBe(
			'set layer3 composition rotation=90.0,rotation_speed=0.0',
		)
		expect(LayerCmd.drawMode(3, 1)).toBe('set layer3 composition draw_mode=1')
		expect(LayerCmd.color(12, { brightness_red: 1.2 })).toBe('set layer12 color brightness_red=1.2')
	})
	it('effects', () => {
		expect(LayerCmd.effect(28, 1, 1, [0, 0.5, 0.5, 0.5, 0.5, 0.5])).toBe(
			'set fx_l28_fx1 fx id=1,param1=0.0,param2=0.5,param3=0.5,param4=0.5,param5=0.5,param6=0.5',
		)
		expect(LayerCmd.effectParam(28, 2, 6, 0.25)).toBe('set fx_l28_fx2 fx param6=0.25')
		expect(() => LayerCmd.effect(1, 3, 1, [])).toThrow(/slot/)
		expect(() => LayerCmd.effectParam(1, 1, 7, 0)).toThrow(/Parameter/)
		expect(() => LayerCmd.composition(0, { x: 0 })).toThrow(/Layer/)
	})
	it('effect names', () => {
		expect(effectName(1)).toBe('Wave')
		expect(effectName(38)).toBe('Drop Shadow')
		expect(effectName(99)).toBe('Effect 99')
		expect(EFFECT_CHOICES[0]).toEqual({ id: 0, label: 'None (off)' })
	})
})

describe('Learn', () => {
	const st = new ServerState()
	const feed = (line: string) => st.apply(parseMessage(line)!)
	feed('MSG(1, 0, 15, 1:source1:\\n2:layer1:\\n3:fx_l1_fx1:\\n4:wallclock:)')

	it('skips the first report, sync, info and wallclock', () => {
		feed('MSG(1, 2, 13, composition x=0.0,y=0.0,scale=1.0,intensity=1.0)')
		feed('MSG(1, 1, 13, sync source=0,timecode=1,input_offset=0,output_offset=0)')
		feed('MSG(1, 1, 13, sync source=0,timecode=2,input_offset=0,output_offset=0)')
		feed('MSG(1, 1, 13, info media_file="a.mov",play_state=0,timecode=1)')
		feed('MSG(1, 1, 13, info media_file="a.mov",play_state=0,timecode=2)')
		feed('MSG(1, 4, 13, time t=1)')
		feed('MSG(1, 4, 13, time t=2)')
		expect(st.lastLearnable).toBe('')
	})
	it('learns only the values that changed', () => {
		const change = feed('MSG(1, 2, 13, composition x=0.25,y=0.0,scale=1.0,intensity=1.0)')
		expect(change?.learned).toBe('set layer1 composition x=0.25')
		expect(change?.layer).toBe(1)
	})
	it('keeps collection and slot together for a selection', () => {
		feed('MSG(1, 1, 13, selection slot=1,collection=2)')
		expect(feed('MSG(1, 1, 13, selection slot=3,collection=2)')?.learned).toBe(
			'set source1 selection slot=3,collection=2',
		)
	})
	it('reads effects per layer', () => {
		feed('MSG(1, 3, 13, fx id=0,param1=0.0,param2=0.5,param3=0.5,param4=0.5,param5=0.5,param6=0.5)')
		const change = feed('MSG(1, 3, 13, fx id=4,param1=0.3)')
		expect(change?.layer).toBe(1)
		expect(st.effect(1, 1)).toEqual({ id: 4, params: [0.3, 0.5, 0.5, 0.5, 0.5, 0.5] })
		expect(st.effect(1, 2).id).toBeUndefined()
	})
})

describe('0.2.1 defaults and upgrade', () => {
	const run = (config: Record<string, unknown> | null) =>
		keepPre021Defaults({} as never, { config: config as never, secrets: null, actions: [], feedbacks: [] })

	it('new connections start empty, with example macros', () => {
		expect(DEFAULT_CONFIG.mainHost).toBe('')
		expect(DEFAULT_CONFIG.backupHost).toBe('')
		expect(parseMacros(DEFAULT_CONFIG.macros).map((m) => m.name)).toEqual([
			'FULL_CANVAS',
			'LEFT_HALF',
			'RIGHT_HALF',
			'NOT_CAPTURED_YET',
		])
	})
	it('keeps what an older connection saved', () => {
		const saved = { mainHost: '10.0.0.1', backupHost: '', port: 11000, macros: 'A = 1, 2, 3' }
		expect(run(saved).updatedConfig).toBeNull()
	})
	it('gives a 0.1 connection the old addresses and macro names back', () => {
		const out = run({ port: 11000 }).updatedConfig as Record<string, unknown>
		expect(out.mainHost).toBe('192.168.10.21')
		expect(out.backupHost).toBe('192.168.10.22')
		expect(parseMacros(String(out.macros))).toHaveLength(14)
		expect(run(null).updatedConfig).toBeNull()
	})
})

describe('Target option', () => {
	it('new actions start on the connection default, and Default names the servers', () => {
		const f = targetField('both') as { default: string; choices: { id: string; label: string }[] }
		expect(f.default).toBe('both')
		expect(f.choices.map((c) => c.label)).toEqual([
			'Main and Backup',
			'Main only',
			'Backup only',
			'Main and Backup (follows the connection default)',
		])
		const m = targetField('main') as { default: string; choices: { id: string; label: string }[] }
		expect(m.default).toBe('main')
		expect(m.choices.at(-1)).toEqual({ id: 'default', label: 'Main only (follows the connection default)' })
	})
})
