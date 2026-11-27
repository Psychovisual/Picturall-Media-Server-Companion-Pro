import { InstanceStatus } from '@companion-module/base'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildActions, type ActionsSchema } from '../src/actions.js'
import { DualController, type Target } from '../src/controller.js'
import { buildFeedbacks, checkServers } from '../src/feedbacks.js'
import { computeStatus } from '../src/status.js'
import { buildVariableDefinitions, computeVariableValues, VariablePublisher } from '../src/variables.js'
import { FakePicturall, waitFor } from './fake-picturall.js'

let main: FakePicturall
let backup: FakePicturall
let controller: DualController
let logs: string[]

async function startPair(defaultTarget: Target = 'both', withBackup = true): Promise<void> {
	main = new FakePicturall()
	backup = new FakePicturall()
	const mainPort = await main.listen()
	const backupPort = await backup.listen()
	controller = new DualController({
		mainHost: '127.0.0.1',
		backupHost: withBackup ? '127.0.0.1' : '',
		mainPort,
		backupPort,
		defaultTarget,
		reconnectDelay: 50,
		connectTimeout: 500,
	})
	logs = []
	controller.on('log', (level, msg) => logs.push(`${level}: ${msg}`))
	controller.start()
	await waitFor(() => controller.connections.main.state === 'ready', 2000, 'main ready')
	if (withBackup) await waitFor(() => controller.connections.backup.state === 'ready', 2000, 'backup ready')
	// let the start-up status replies land
	await waitFor(() => controller.states.main.stacks.size === 8, 2000, 'main status')
	if (withBackup) await waitFor(() => controller.states.backup.stacks.size === 8, 2000, 'backup status')
	main.clearReceived()
	backup.clearReceived()
}

afterEach(async () => {
	controller?.removeAllListeners()
	controller?.stop()
	await main?.close()
	await backup?.close()
})

type ActionId = keyof ActionsSchema
async function run<K extends ActionId>(id: K, options: ActionsSchema[K]['options']): Promise<void> {
	const defs = buildActions({ controller, log: (level, msg) => logs.push(`${level}: ${msg}`) })
	const def = (defs as Record<string, unknown>)[id] as { callback: (e: unknown) => unknown }
	await def.callback({ id: 'x', controlId: 'c', actionId: id, options, surfaceId: undefined })
}

const settle = async (ms = 30) => new Promise((r) => setTimeout(r, ms))

describe('connecting', () => {
	it('sends the start-up handshake to both servers', async () => {
		main = new FakePicturall()
		backup = new FakePicturall()
		const mp = await main.listen()
		const bp = await backup.listen()
		controller = new DualController({
			mainHost: '127.0.0.1',
			backupHost: '127.0.0.1',
			mainPort: mp,
			backupPort: bp,
			reconnectDelay: 50,
		})
		controller.start()
		await waitFor(() => controller.states.backup.version === '3.5.8' && controller.states.main.version === '3.5.8')
		for (const fake of [main, backup]) {
			await waitFor(() => fake.received.includes('ctrl_status'))
			expect(fake.received.slice(0, 5)).toEqual([
				'wait_startup',
				'loglevel all',
				'config',
				'receiving all',
				'enum_objects',
			])
			expect(fake.received).toContain('ctrl_status stack8')
			expect(fake.received).toContain('loglevel none')
		}
		expect(controller.states.main.maxSourceIndex()).toBe(32)
		expect(computeStatus(controller)).toEqual({ status: InstanceStatus.Ok, message: 'Main + Backup' })
	})
})

describe('targets', () => {
	beforeEach(async () => startPair('both'))

	it('Both reaches both servers with the same bytes', async () => {
		await run('select_media', { target: 'both', layer: 5, collection: 11, slot: 3 })
		await settle()
		expect(main.commands()).toEqual(['set source5 selection slot=3,collection=11'])
		expect(backup.commands()).toEqual(['set source5 selection slot=3,collection=11'])
	})

	it('Main and Backup reach only that server', async () => {
		await run('playback_go', { target: 'main', playback: 2 })
		await run('playback_go', { target: 'backup', playback: 3 })
		await settle()
		expect(main.commands()).toEqual(['set stack2 control command=1'])
		expect(backup.commands()).toEqual(['set stack3 control command=1'])
	})

	it('Default follows the connection setting, and an expression value works', async () => {
		controller.defaultTarget = 'backup'
		await run('run_cue', { target: 'default', cue: 4 })
		await run('run_cue', { target: 'MAIN ' as never, cue: 5 })
		await settle()
		expect(main.commands()).toEqual(['cue 5'])
		expect(backup.commands()).toEqual(['cue 4'])
	})

	it('a group stop sends one line per layer, in order', async () => {
		await run('layers_playstate', { target: 'both', layers: '2, 11-13', command: 'stop' })
		await settle()
		const expected = [2, 11, 12, 13].map((l) => `set source${l} control play_state_req=6`)
		expect(main.commands()).toEqual(expected)
		expect(backup.commands()).toEqual(expected)
	})

	it('toggle decides from Main and sends the same command to both', async () => {
		await run('layer_playstate', { target: 'both', layer: 4, command: 'play' })
		await waitFor(() => controller.states.main.sources.get(4)?.playState === 0)
		// Backup drifts: someone paused it there
		backup.clearReceived()
		main.clearReceived()
		await run('layer_playstate', { target: 'both', layer: 4, command: 'toggle' })
		await settle()
		expect(main.commands()).toEqual(['set source4 control play_state_req=5'])
		expect(backup.commands()).toEqual(['set source4 control play_state_req=5'])
	})

	it('custom command accepts several lines and pasted Commander log lines', async () => {
		await run('custom_command', {
			target: 'both',
			command:
				'2026-11-27 15:26:45.021 INFO [TXTOUT]:  194494.8761  192.168.10.21:11000    --> set layer28 composition intensity=0.5\nset layer28 color brightness=1.0\n',
		})
		await settle()
		expect(main.commands()).toEqual(['set layer28 composition intensity=0.5', 'set layer28 color brightness=1.0'])
		expect(backup.commands()).toEqual(main.commands())
	})

	it('bad input is logged and nothing is sent', async () => {
		await run('select_media', { target: 'both', layer: 'abc' as never, collection: 1, slot: 1 })
		await settle()
		expect(main.commands()).toEqual([])
		expect(logs.some((l) => l.startsWith('warn: Action skipped: Layer'))).toBe(true)
	})
})

describe('one server down', () => {
	beforeEach(async () => startPair('both'))

	it('Main keeps working when Backup goes away, and Backup comes back on its own', async () => {
		const backupPort = backup.port
		await backup.close()
		await waitFor(() => controller.connections.backup.state !== 'ready', 2000, 'backup down')
		expect(computeStatus(controller)).toEqual({ status: InstanceStatus.UnknownWarning, message: 'Backup offline' })

		await run('select_media', { target: 'both', layer: 1, collection: 2, slot: 3 })
		await settle()
		expect(main.commands()).toEqual(['set source1 selection slot=3,collection=2'])
		expect(logs.some((l) => /Not sent to Backup/.test(l))).toBe(true)

		backup = new FakePicturall()
		await backup.listen(backupPort)
		await waitFor(() => controller.connections.backup.state === 'ready', 3000, 'backup back')
		expect(computeStatus(controller).status).toBe(InstanceStatus.Ok)
	})

	it('no backup address means Main only, with no warnings', async () => {
		controller.removeAllListeners()
		controller.stop()
		await main.close()
		await backup.close()
		await startPair('both', false)
		expect(computeStatus(controller)).toEqual({ status: InstanceStatus.Ok, message: 'Main only' })
		await run('playback_go', { target: 'both', playback: 1 })
		await settle()
		expect(main.commands()).toEqual(['set stack1 control command=1'])
		expect(logs.some((l) => /Not sent/.test(l))).toBe(false)
	})

	it('reports both offline when nothing answers', async () => {
		await main.close()
		await backup.close()
		await waitFor(
			() => controller.connections.main.state === 'offline' && controller.connections.backup.state === 'offline',
			2000,
		)
		// between retries the status is either failure or connecting, never OK
		expect([InstanceStatus.ConnectionFailure, InstanceStatus.Connecting]).toContain(computeStatus(controller).status)
	})
})

describe('state, feedbacks and variables', () => {
	beforeEach(async () => startPair('both'))

	it('learns selections made by another controller from the announcements', async () => {
		main.announceSelection(18, 11, 4)
		await waitFor(() => controller.states.main.sources.get(18)?.mediaFile === 'c11_s4.png')
		const src = controller.states.main.sources.get(18)!
		expect([src.collection, src.slot]).toEqual([11, 4])

		const fb = buildFeedbacks(controller)
		const sel = fb.layer_selection as unknown as { callback: (f: unknown) => boolean }
		const ev = (check: string) => ({ options: { check, layer: 18, collection: 11, slot: 4 } })
		expect(sel.callback(ev('main'))).toBe(true)
		expect(sel.callback(ev('backup'))).toBe(false)
		expect(sel.callback(ev('both'))).toBe(false)
		expect(sel.callback(ev('either'))).toBe(true)

		const vars = computeVariableValues(controller, 32)
		expect(vars.main_layer18_media).toBe('c11_s4.png')
		expect(vars.main_layer18_collection).toBe(11)
		expect(vars.backup_layer18_media).toBe('')
		expect(vars.status).toBe('Main + Backup')
	})

	it('tracks play state and cue stacks per server', async () => {
		await run('layer_playstate', { target: 'main', layer: 3, command: 'play' })
		await run('playback_select_cuestack', { target: 'both', playback: 2, cuestack: 7 })
		await waitFor(() => controller.states.main.sources.get(3)?.playState === 0)
		await waitFor(() => controller.states.backup.stacks.get(2)?.cuestack === 7)
		expect(checkServers(controller, 'main', (s) => s.sources.get(3)?.playState === 0)).toBe(true)
		expect(checkServers(controller, 'both', (s) => s.sources.get(3)?.playState === 0)).toBe(false)
		const vars = computeVariableValues(controller, 32)
		expect(vars.main_layer3_playstate).toBe('Play')
		expect(vars.backup_playback2_cuestack).toBe(7)
		expect(vars.main_playback2_cue).toBe('0.0')
	})

	it('Learn picks up the last change, never the read-only info reports', async () => {
		main.announceSelection(6, 2, 9)
		await waitFor(() => controller.states.main.sources.get(6)?.mediaFile === 'c2_s9.png')
		expect(controller.lastLearnable('both')).toBe('set source6 selection slot=9,collection=2')
		const defs = buildActions({ controller, log: () => undefined })
		const learn = (defs.custom_command as unknown as { learn: (a: unknown) => unknown }).learn
		expect(learn({ options: { target: 'both', command: '' } })).toEqual({
			command: 'set source6 selection slot=9,collection=2',
		})
	})

	it('variable definitions cover both servers and every layer', () => {
		const defs = buildVariableDefinitions(32)
		expect(Object.keys(defs)).toContain('main_layer32_remaining')
		expect(Object.keys(defs)).toContain('backup_playback8_progress')
		const values = computeVariableValues(controller, 32)
		for (const k of Object.keys(values)) expect(defs).toHaveProperty(k)
	})
})

describe('VariablePublisher', () => {
	it('publishes only what changed, and batches requests', async () => {
		let value = 1
		const published: Record<string, unknown>[] = []
		const pub = new VariablePublisher(
			() => ({ a: value, b: 'x' }),
			(v) => published.push(v),
			10,
		)
		pub.flush()
		value = 2
		pub.request()
		pub.request()
		await settle(40)
		pub.request()
		await settle(40)
		expect(published).toEqual([{ a: 1, b: 'x' }, { a: 2 }])
		pub.stop()
	})
})
