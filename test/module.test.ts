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
		actions: {} as Record<string, { callback: (e: unknown) => unknown }>,
		feedbacks: {} as Record<string, unknown>,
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
		saveConfig: () => undefined,
		updateStatus: (status: InstanceStatus, message: string | null) => record.status.push({ status, message }),
		oscSend: () => undefined,
		recordAction: () => undefined,
		setActionDefinitions: (a: typeof record.actions) => (record.actions = a),
		subscribeActions: () => undefined,
		unsubscribeActions: () => undefined,
		setFeedbackDefinitions: (f: Record<string, unknown>) => (record.feedbacks = f),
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
})
