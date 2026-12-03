import { InstanceStatus } from '@companion-module/base'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, type ModuleConfig } from '../src/config.js'
import PicturallDualInstance from '../src/main.js'
import { FakePicturall, waitFor } from './fake-picturall.js'

/**
 * Runs the real module class the way Companion does, with a stand-in for Companion's side
 * (the instance context), against two fake servers on 127.0.0.1 and 127.0.0.2 sharing one port.
 */
function fakeCompanion() {
	const record = {
		status: [] as { status: InstanceStatus; message: string | null }[],
		actions: {} as Record<string, { callback: (e: unknown) => unknown; learn?: (e: unknown) => unknown }>,
		feedbacks: {} as Record<string, { callback: (e: unknown) => unknown }>,
		saved: [] as ModuleConfig[],
		variableDefs: {} as Record<string, unknown>,
		variables: {} as Record<string, unknown>,
		checked: [] as string[],
	}
	const context = {
		_isInstanceContext: true,
		id: 'test',
		label: 'picturall',
		upgradeScripts: [],
		sharedUdpSocketHandlers: new Map(),
		sharedUdpSocketJoin: async () => '',
		sharedUdpSocketLeave: async () => undefined,
		sharedUdpSocketSend: async () => undefined,
		saveConfig: (c: ModuleConfig) => record.saved.push(c),
		updateStatus: (status: InstanceStatus, message: string | null) => record.status.push({ status, message }),
		oscSend: () => undefined,
		recordAction: () => undefined,
		setActionDefinitions: (a: typeof record.actions) => (record.actions = a),
		subscribeActions: () => undefined,
		unsubscribeActions: () => undefined,
		setFeedbackDefinitions: (f: typeof record.feedbacks) => (record.feedbacks = f),
		unsubscribeFeedbacks: () => undefined,
		checkFeedbacks: (types: string[]) => record.checked.push(...types),
		checkAllFeedbacks: () => undefined,
		checkFeedbacksById: () => undefined,
		setPresetDefinitions: () => undefined,
		setCompositeElementDefinitions: () => undefined,
		setVariableDefinitions: (v: Record<string, unknown>) => (record.variableDefs = v),
		setVariableValues: (v: Record<string, unknown>) => Object.assign(record.variables, v),
		getVariableValue: (id: string) => record.variables[id],
	}
	return { context, record }
}

let instance: PicturallDualInstance | null = null
const fakes: FakePicturall[] = []

afterEach(async () => {
	await instance?.destroy()
	instance = null
	for (const f of fakes.splice(0)) await f.close()
})

async function boot(overrides: Partial<ModuleConfig> = {}) {
	const main = new FakePicturall()
	const port = await main.listen(0, '127.0.0.1')
	const backup = new FakePicturall()
	await backup.listen(port, '127.0.0.2')
	fakes.push(main, backup)
	const { context, record } = fakeCompanion()
	instance = new PicturallDualInstance(context)
	await instance.init({ ...DEFAULT_CONFIG, mainHost: '127.0.0.1', backupHost: '127.0.0.2', port, ...overrides })
	return { main, backup, record, port }
}

describe('module in a stand-in Companion', () => {
	it('connects to both servers, goes green and fills variables', async () => {
		const { record } = await boot()
		await waitFor(() => record.status.at(-1)?.status === InstanceStatus.Ok, 3000, 'status ok')
		expect(record.status.at(-1)).toEqual({ status: InstanceStatus.Ok, message: 'Main + Backup' })
		expect(Object.keys(record.actions).sort()).toEqual(
			[
				'custom_command',
				'layer_end_action',
				'layer_playstate',
				'layer_seek',
				'layers_playstate',
				'playback_go',
				'playback_goto',
				'playback_release',
				'playback_select_cuestack',
				'run_cue',
				'select_media',
				'select_media_at',
				'layer_position',
				'layer_capture_macro',
				'layer_opacity',
				'layer_opacity_fade',
				'layer_rotation',
				'layer_color',
				'layer_color_all',
				'layer_color_reset',
				'layer_fx',
				'layer_fx_param',
				'layer_fx_off',
			].sort(),
		)
		expect(record.variableDefs).toHaveProperty('backup_layer32_media')
		await waitFor(() => record.variables.main_version === '3.5.8' && record.variables.backup_version === '3.5.8')
		expect(record.variables.status).toBe('Main + Backup')
		expect(record.variables.main_status).toBe('Connected')
	})

	it('one action changes a layer on both servers and the variables follow', async () => {
		const { main, backup, record } = await boot()
		await waitFor(() => record.status.at(-1)?.status === InstanceStatus.Ok, 3000)
		await waitFor(() => record.variables.backup_playback1_cuestack === 0, 3000, 'start-up status')
		await record.actions.select_media.callback({ options: { target: 'default', layer: 7, collection: 12, slot: 2 } })
		await waitFor(
			() =>
				record.variables.main_layer7_media === 'c12_s2.png' && record.variables.backup_layer7_media === 'c12_s2.png',
		)
		expect(main.commands()).toContain('set source7 selection slot=2,collection=12')
		expect(backup.commands()).toContain('set source7 selection slot=2,collection=12')
		expect(record.checked).toContain('layer_selection')
	})

	it('default target Main only leaves Backup alone', async () => {
		const { main, backup, record } = await boot({ defaultTarget: 'main' })
		await waitFor(() => record.status.at(-1)?.status === InstanceStatus.Ok, 3000)
		await record.actions.playback_go.callback({ options: { target: 'default', playback: 1 } })
		await waitFor(() => main.commands().length > 0)
		expect(main.commands()).toEqual(['set stack1 control command=1'])
		expect(backup.commands()).toEqual([])
	})

	it('shows amber when Backup is unreachable, and Main still works', async () => {
		const { main, record } = await boot({ backupHost: '127.0.0.3' })
		await waitFor(() => record.status.at(-1)?.status === InstanceStatus.UnknownWarning, 3000, 'warning')
		expect(record.status.at(-1)?.message).toBe('Backup offline')
		await record.actions.run_cue.callback({ options: { target: 'both', cue: 2 } })
		await waitFor(() => main.commands().length > 0)
		expect(main.commands()).toEqual(['cue 2'])
	})

	it('asks for a Main address when there is none', async () => {
		const { record } = await boot({ mainHost: '' })
		expect(record.status.at(-1)).toEqual({ status: InstanceStatus.BadConfig, message: 'Set the Main server IP' })
	})

	it('reconnects to new addresses when the settings change', async () => {
		const { record, port } = await boot({ backupHost: '' })
		await waitFor(() => record.status.at(-1)?.message === 'Main only', 3000)
		await instance!.configUpdated({ ...DEFAULT_CONFIG, mainHost: '127.0.0.1', backupHost: '127.0.0.2', port })
		await waitFor(() => record.status.at(-1)?.message === 'Main + Backup', 3000)
	})

	it('Learn ignores the sync lines a playing layer keeps sending', async () => {
		const { main, record } = await boot({ backupHost: '' })
		await waitFor(() => record.variables.main_layer1_fx1 === 'None', 3000, 'start-up status')
		main.changeControl('layer3', 'composition', { intensity: '0.4' })
		main.startSync(1, 2)
		await new Promise((r) => setTimeout(r, 60))
		const learned = await record.actions.custom_command.learn!({ options: { target: 'main', commands: '' } })
		main.stopSync()
		expect(learned).toEqual({ command: 'set layer3 composition intensity=0.4' })
	})

	it('positions a layer from a macro, a pixel rectangle and raw values', async () => {
		const pos = 'POS_DESK = 0.25, -0.1, 0.5'
		const { main, backup, record } = await boot({ macros: pos })
		await waitFor(() => record.variables.backup_layer2_position === '0.0, 0.0, 1.0', 3000, 'start-up status')
		const base = { target: 'default', layer: 2, macro: 'POS_DESK', px: 5952, py: 1296, pw: 8754, ph: 1989 }
		await record.actions.layer_position.callback({ options: { ...base, pos_mode: 'macro' } })
		await record.actions.layer_position.callback({ options: { ...base, pos_mode: 'pixels_centre' } })
		await record.actions.layer_position.callback({ options: { ...base, pos_mode: 'raw', x: 0, y: 0.5, scale: 2 } })
		const expected = [
			'set layer2 composition x=0.25,y=-0.1,scale=0.5',
			'set layer2 composition x=-0.015625,y=0.0104166666667,scale=0.71240234375',
			'set layer2 composition x=0.0,y=0.5,scale=2.0',
		]
		await waitFor(() => backup.commands().length === 3)
		expect(main.commands()).toEqual(expected)
		expect(backup.commands()).toEqual(expected)
		await waitFor(() => record.variables.main_layer2_position === '0.0, 0.5, 2.0')
		expect(record.feedbacks.layer_at_macro.callback({ options: { check: 'both', layer: 2, macro: 'POS_DESK' } })).toBe(
			false,
		)
	})

	it('select media and position sends the position first', async () => {
		const { main, record } = await boot({ backupHost: '', macros: 'LOGO = 0.1, 0.2, 0.3' })
		await waitFor(() => record.status.at(-1)?.message === 'Main only', 3000)
		await record.actions.select_media_at.callback({
			options: { target: 'main', layer: 4, collection: 3, slot: 7, pos_mode: 'macro', macro: 'LOGO' },
		})
		await waitFor(() => main.commands().length === 2)
		expect(main.commands()).toEqual([
			'set layer4 composition x=0.1,y=0.2,scale=0.3',
			'set source4 selection slot=7,collection=3',
		])
	})

	it('captures a layer position into a macro without reconnecting', async () => {
		const { main, record } = await boot({ macros: '# notes\nPOS_DESK =\nPOS_LOGO =' })
		await waitFor(() => record.variables.main_layer5_position === '0.0, 0.0, 1.0', 3000, 'start-up status')
		main.changeControl('layer5', 'composition', { x: '-0.015625', y: '0.010417', scale: '0.712402' })
		await waitFor(() => record.variables.main_layer5_position === '-0.015625, 0.010417, 0.712402')
		await record.actions.layer_capture_macro.callback({ options: { from: 'main', layer: 5, macro: 'POS_DESK' } })
		expect(record.saved.at(-1)?.macros).toBe('# notes\nPOS_DESK = -0.015625, 0.010417, 0.712402\nPOS_LOGO =')
		expect(record.feedbacks.layer_at_macro.callback({ options: { check: 'main', layer: 5, macro: 'POS_DESK' } })).toBe(
			true,
		)

		// Companion hands the saved config back: macros change, the connections stay up.
		const clients = main.clientCount
		const statuses = record.status.length
		await instance!.configUpdated(record.saved.at(-1)!)
		expect(main.clientCount).toBe(clients)
		expect(record.status.length).toBe(statuses)
		main.clearReceived()
		await record.actions.layer_position.callback({
			options: { target: 'main', layer: 1, pos_mode: 'macro', macro: 'POS_DESK' },
		})
		await waitFor(() => main.commands().length === 1)
		expect(main.commands()).toEqual(['set layer1 composition x=-0.015625,y=0.010417,scale=0.712402'])
	})

	it('sets effects, opacity and colour, and Learn reads them back', async () => {
		const { main, backup, record } = await boot()
		await waitFor(() => record.variables.backup_layer6_fx2 === 'None', 3000, 'start-up status')
		const t = { target: 'both', layer: 6 }
		await record.actions.layer_fx.callback({
			options: { ...t, slot: 2, effect: 4, p1: 0.3, p2: 0.5, p3: 0.5, p4: 0.5, p5: 0.5, p6: 0.5 },
		})
		await waitFor(() => record.variables.main_layer6_fx2 === 'Blur' && record.variables.backup_layer6_fx2 === 'Blur')
		expect(record.feedbacks.layer_effect.callback({ options: { check: 'both', layer: 6, slot: 2, effect: 4 } })).toBe(
			true,
		)
		const learned = await record.actions.layer_fx.learn!({ options: { ...t, slot: 2, effect: 0 } })
		expect(learned).toEqual({ effect: 4, p1: 0.3, p2: 0.5, p3: 0.5, p4: 0.5, p5: 0.5, p6: 0.5 })

		// Step stays within 0..1
		await record.actions.layer_fx_param.callback({ options: { ...t, slot: 2, param: 1, mode: 'step', value: 0.9 } })
		await record.actions.layer_opacity.callback({ options: { ...t, mode: 'step', value: -0.25 } })
		await record.actions.layer_color_reset.callback({ options: t })
		await waitFor(() => backup.commands().length === 4)
		expect(main.commands().slice(1)).toEqual([
			'set fx_l6_fx2 fx param1=1.0',
			'set layer6 composition intensity=0.75',
			'set layer6 color saturation=1.0,brightness=1.0,contrast=1.0,gamma=1.0,brightness_red=1.0,brightness_green=1.0,brightness_blue=1.0,contrast_red=1.0,contrast_green=1.0,contrast_blue=1.0',
		])
		await waitFor(() => record.variables.main_layer6_opacity === '0.75')
	})

	it('fades opacity on both servers without a Wait', async () => {
		const { main, backup, record } = await boot()
		await waitFor(() => record.variables.backup_layer4_opacity === '1.0', 3000, 'start-up status')
		await record.actions.layer_opacity_fade.callback({
			options: { target: 'both', layer: 4, to: 0, seconds: 0.2, from_mode: 'current', from: 1 },
		})
		await waitFor(
			() => record.variables.main_layer4_opacity === '0.0' && record.variables.backup_layer4_opacity === '0.0',
		)
		const steps = ['0.8', '0.6', '0.4', '0.2', '0.0'].map((v) => `set layer4 composition intensity=${v}`)
		expect(main.commands()).toEqual(steps)
		expect(backup.commands()).toEqual(steps)
	})
})
