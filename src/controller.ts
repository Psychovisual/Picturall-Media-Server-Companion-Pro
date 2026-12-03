import { EventEmitter } from 'node:events'
import { PicturallConnection, type ConnectionState, type ServerRole } from './connection.js'
import { Fader } from './fader.js'
import { isNoise, parseUnknownCommand, parseVersion, startupCommands } from './protocol.js'
import { ServerState, type StateChange } from './state.js'

export type Target = 'both' | 'main' | 'backup'
export type TargetOption = Target | 'default'

export const ROLES: readonly ServerRole[] = ['main', 'backup']

export const NUM_PLAYBACKS = 8

export interface ControllerOptions {
	mainHost: string
	backupHost: string
	port?: number
	/** per-server port overrides, mainly for tests */
	mainPort?: number
	backupPort?: number
	defaultTarget?: Target
	reconnectDelay?: number
	connectTimeout?: number
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

interface ControllerEvents {
	/** any connection changed state */
	connection: [role: ServerRole, state: ConnectionState, detail: string]
	/** a server's state changed */
	change: [role: ServerRole, change: StateChange]
	/** the list of objects (layers, playbacks) changed */
	objects: [role: ServerRole]
	version: [role: ServerRole, version: string]
	log: [level: LogLevel, message: string]
	/** every line received, every command sent: for the protocol capture */
	traffic: [role: ServerRole, direction: 'in' | 'out', line: string]
}

export interface SendResult {
	/** servers the commands were written to */
	sent: ServerRole[]
	/** targeted servers that were not connected */
	skipped: ServerRole[]
}

/**
 * Holds the Main and Backup connections and what each server reports.
 * It doesn't depend on Companion, so it can be tested against fake servers.
 */
export class DualController extends EventEmitter<ControllerEvents> {
	readonly connections: Record<ServerRole, PicturallConnection>
	readonly states: Record<ServerRole, ServerState> = { main: new ServerState(), backup: new ServerState() }
	defaultTarget: Target
	/** Opacity fades run by the module, one per server and layer */
	readonly fader = new Fader({
		send: (role, line) => {
			const conn = this.connections[role]
			if (conn.isOpen) conn.send(line)
		},
	})

	constructor(opts: ControllerOptions) {
		super()
		this.defaultTarget = opts.defaultTarget ?? 'both'
		this.connections = {
			main: new PicturallConnection({
				role: 'main',
				host: opts.mainHost,
				port: opts.mainPort ?? opts.port,
				reconnectDelay: opts.reconnectDelay,
				connectTimeout: opts.connectTimeout,
			}),
			backup: new PicturallConnection({
				role: 'backup',
				host: opts.backupHost,
				port: opts.backupPort ?? opts.port,
				reconnectDelay: opts.reconnectDelay,
				connectTimeout: opts.connectTimeout,
			}),
		}
		for (const role of ROLES) this.wire(role)
	}

	start(): void {
		for (const role of ROLES) this.connections[role].start()
	}

	stop(): void {
		this.fader.stopAll()
		for (const role of ROLES) this.connections[role].stop()
	}

	/** A server counts as configured when it has an address. */
	isConfigured(role: ServerRole): boolean {
		return this.connections[role].host !== ''
	}

	/** Turn an action's Target option into the list of servers it addresses. */
	resolveTarget(option: unknown): ServerRole[] {
		let t = (typeof option === 'string' ? option : 'default').trim().toLowerCase()
		if (t === 'default' || t === '') t = this.defaultTarget
		let roles: ServerRole[]
		if (t === 'main') roles = ['main']
		else if (t === 'backup') roles = ['backup']
		else roles = ['main', 'backup']
		return roles.filter((r) => this.isConfigured(r))
	}

	/** Send the same commands, in order, to every targeted server in the same tick. */
	send(target: unknown, cmds: string | string[]): SendResult {
		const lines = Array.isArray(cmds) ? cmds : [cmds]
		const result: SendResult = { sent: [], skipped: [] }
		for (const role of this.resolveTarget(target)) {
			const conn = this.connections[role]
			if (!conn.isOpen) {
				result.skipped.push(role)
				continue
			}
			for (const line of lines) conn.send(line)
			result.sent.push(role)
		}
		if (result.skipped.length && lines.length) {
			this.emit(
				'log',
				'warn',
				`Not sent to ${result.skipped.map((r) => this.connections[r].label).join(' and ')} (not connected): ${lines.join(' | ')}`,
			)
		}
		return result
	}

	/**
	 * The server whose state decides things like Toggle play/pause: the first targeted server that
	 * is connected, Main before Backup. Using one server keeps both outputs doing the same thing.
	 */
	referenceServer(target: unknown): ServerRole | null {
		const roles = this.resolveTarget(target)
		return roles.find((r) => this.connections[r].isOpen) ?? roles[0] ?? null
	}

	/** Most recent learnable control change, Main first. */
	lastLearnable(target: unknown): string {
		const ref = this.referenceServer(target)
		const order: ServerRole[] = ref === 'backup' ? ['backup', 'main'] : ['main', 'backup']
		for (const r of order) if (this.states[r].lastLearnable) return this.states[r].lastLearnable
		return ''
	}

	private wire(role: ServerRole): void {
		const conn = this.connections[role]
		const state = this.states[role]

		conn.on('state', (s, detail) => {
			if (s === 'connecting' || s === 'offline' || s === 'disabled') {
				if (state.objects.size || state.version) {
					state.reset()
					this.emit('objects', role)
				}
			}
			if (s === 'offline') this.emit('log', 'warn', `${conn.label} (${conn.host}): ${detail}, retrying`)
			this.emit('connection', role, s, detail)
		})

		conn.on('ready', () => {
			this.emit('log', 'info', `${conn.label} (${conn.host}) is ready`)
			for (const c of startupCommands(NUM_PLAYBACKS)) conn.send(c)
		})

		conn.on('sent', (cmd) => this.emit('traffic', role, 'out', cmd))

		conn.on('line', (line) => {
			if (!isNoise(line)) this.emit('traffic', role, 'in', line)
			const version = parseVersion(line)
			if (version) {
				state.version = version
				this.emit('version', role, version)
				// human readable messages were only needed for the version
				conn.send('loglevel none')
			}
			const unknown = parseUnknownCommand(line)
			if (unknown) this.emit('log', 'error', `${conn.label} rejected an unknown command: ${unknown}`)
		})

		conn.on('message', (msg) => {
			const change = state.apply(msg)
			if (!change) return
			if (change.objects) {
				this.emit('objects', role)
				// ask for the current value of every control, as Commander does on connect
				conn.send('ctrl_status')
			}
			// a playback's cue stack was changed by someone: ask for its new status
			if (msg.code === 31 && change.stack !== undefined) conn.send(`ctrl_status stack${change.stack}`)
			this.emit('change', role, change)
		})
	}
}
