import { describe, expect, it } from 'vitest'
import {
	Cmd,
	formatTime,
	isShowRunning,
	parseAnnouncement,
	parseControlStatus,
	parseCue,
	parseEnumObjects,
	parseLayerList,
	parseMessage,
	parseParams,
	parseStackState,
	parseVersion,
} from '../src/protocol.js'

describe('parseMessage', () => {
	it('reads the four fields of a MSG line', () => {
		expect(parseMessage('MSG(1, 42, 13, select cue_stack=1,major=0,minor=0)')).toEqual({
			a: 1,
			objectId: 42,
			code: 13,
			body: 'select cue_stack=1,major=0,minor=0',
		})
	})
	it('keeps parentheses inside the body', () => {
		expect(parseMessage('MSG(1, 3, 13, info media_file="a (1).png",play_state=0)\r')?.body).toBe(
			'info media_file="a (1).png",play_state=0',
		)
	})
	it('ignores other lines', () => {
		expect(parseMessage('Show running!')).toBeNull()
	})
})

describe('parseEnumObjects', () => {
	it('splits on the literal backslash-n and drops the trailing colon', () => {
		const objs = parseEnumObjects('1:wallclock:\\n2:source1:\\n3:source12:\\n4:stack8:\\n5:fx_l28_fx1:')
		expect(objs).toEqual([
			{ id: 1, name: 'wallclock' },
			{ id: 2, name: 'source1', type: 'source', index: 1 },
			{ id: 3, name: 'source12', type: 'source', index: 12 },
			{ id: 4, name: 'stack8', type: 'stack', index: 8 },
			{ id: 5, name: 'fx_l28_fx1' },
		])
	})
})

describe('parseParams', () => {
	it('handles quoted values with commas', () => {
		expect(parseParams('media_file="a, b.png",play_state=5,timecode=12')).toEqual({
			media_file: 'a, b.png',
			play_state: '5',
			timecode: '12',
		})
	})
	it('handles empty quoted values', () => {
		expect(parseParams('media_file="",play_state=6')).toEqual({ media_file: '', play_state: '6' })
	})
})

describe('parseControlStatus', () => {
	it('splits the control name from its parameters', () => {
		expect(parseControlStatus('selection slot=3,collection=11')).toEqual({
			control: 'selection',
			params: { slot: '3', collection: '11' },
		})
	})
})

describe('parseStackState / parseAnnouncement / parseVersion', () => {
	it('reads a stack state', () => {
		expect(parseStackState('state="Waiting for trigger", progress=0.5, timing=0.0/1.0/0.0')).toEqual({
			state: 'Waiting for trigger',
			progress: 0.5,
			timing: [0, 1, 0],
		})
	})
	it('reads a selection announcement', () => {
		expect(parseAnnouncement('source="source5.selection.slot|collection", state="Done"')).toEqual({
			object: 'source5',
			control: 'selection',
			params: ['slot', 'collection'],
			state: 'Done',
		})
	})
	it('reads the version and Show running!', () => {
		expect(parseVersion('config->version=3.5.8')).toBe('3.5.8')
		expect(isShowRunning('Show running!')).toBe(true)
	})
})

describe('command builders', () => {
	it('builds the exact bytes the servers expect', () => {
		expect(Cmd.selectMedia(5, 11, 3)).toBe('set source5 selection slot=3,collection=11')
		expect(Cmd.playState(28, 0)).toBe('set source28 control play_state_req=0')
		expect(Cmd.seek(2, 'in')).toBe('set source2 control seek=0.0')
		expect(Cmd.seek(2, 'out')).toBe('set source2 control seek=1.0')
		expect(Cmd.seek(2, 'prev')).toBe('set source2 tools step=-1')
		expect(Cmd.seek(2, 'next')).toBe('set source2 tools step=1')
		expect(Cmd.endAction(4, 10)).toBe('set source4 control media_end_action=10')
		expect(Cmd.runCue(7)).toBe('cue 7')
		expect(Cmd.playbackGo(2)).toBe('set stack2 control command=1')
		expect(Cmd.playbackGoto(2, '3.1')).toBe('set stack2 select major=3,minor=1')
		expect(Cmd.playbackGoto(2, '3')).toBe('set stack2 select major=3,minor=0')
	})
	it('fixes the stock module bug: select cuestack has its comma', () => {
		expect(Cmd.playbackSelectCuestack(2, 1)).toBe('set stack2 select cue_stack=1,major=0,minor=0')
		expect(Cmd.playbackRelease(2)).toBe('set stack2 select cue_stack=0')
	})
	it('refuses bad numbers instead of sending garbage', () => {
		expect(() => Cmd.selectMedia('x', 1, 1)).toThrow(/Layer/)
		expect(() => Cmd.selectMedia(0, 1, 1)).toThrow(/Layer/)
		expect(() => Cmd.playbackGoto(1, 'abc')).toThrow(/Cue/)
	})
	it('accepts numbers given as text (from expressions)', () => {
		expect(Cmd.selectMedia('5', '11', '3')).toBe('set source5 selection slot=3,collection=11')
	})
})

describe('helpers', () => {
	it('parses layer lists', () => {
		expect(parseLayerList('2, 11-14')).toEqual([2, 11, 12, 13, 14])
		expect(parseLayerList('5 3 3; 1')).toEqual([1, 3, 5])
		expect(parseLayerList('24-22')).toEqual([22, 23, 24])
		expect(parseLayerList('abc')).toEqual([])
	})
	it('parses cues', () => {
		expect(parseCue('3.12')).toEqual({ major: 3, minor: 12 })
		expect(parseCue('x')).toBeNull()
	})
	it('formats nanoseconds', () => {
		expect(formatTime(3_725_000_000_000)).toBe('1:02:05')
		expect(formatTime(-5)).toBe('0:00:00')
	})
})
