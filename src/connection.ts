import { EventEmitter } from 'node:events'
import net from 'node:net'
import { StringDecoder } from 'node:string_decoder'
import { DEFAULT_PORT, isShowRunning, parseMessage, type PicturallMessage } from './protocol.js'

export type ServerRole = 'main' | 'backup'

export const ROLE_LABEL: Record<ServerRole, string> = { main: 'Main', backup: 'Backup' }

/**
 * - `disabled`: no address configured
 * - `connecting`: opening the socket
 * - `starting`: socket open, waiting for the server's `Show running!`
 * - `ready`: the server answered and is taking commands
 * - `offline`: the last attempt failed, a retry is scheduled
 */
export type ConnectionState = 'disabled' | 'connecting' | 'starting' | 'ready' | 'offline'

export interface ConnectionOptions {
	role: ServerRole
	host: string
	port?: number
	/** delay before a reconnect, in ms */
	reconnectDelay?: number
	/** how long to wait for the socket to open, in ms */
	connectTimeout?: number
}

interface ConnectionEvents {
	state: [state: ConnectionState, detail: string]
	line: [line: string]
	message: [msg: PicturallMessage]
	ready: []
	sent: [cmd: string]
}

/**
 * One TCP link to one Picturall server, with its own reconnect loop.
 * The two links are fully independent: one going down never blocks the other.
 */
export class PicturallConnection extends EventEmitter<ConnectionEvents> {
	readonly role: ServerRole
	readonly host: string
	readonly port: number
	private readonly reconnectDelay: number
	private readonly connectTimeout: number
	private socket: net.Socket | null = null
	private timer: NodeJS.Timeout | null = null
	private buffer = ''
	private decoder = new StringDecoder('utf8')
	private stopped = false
	private _state: ConnectionState = 'disabled'

	constructor(opts: ConnectionOptions) {
		super()
		this.role = opts.role
		this.host = opts.host.trim()
		this.port = opts.port || DEFAULT_PORT
		this.reconnectDelay = opts.reconnectDelay ?? 2000
		this.connectTimeout = opts.connectTimeout ?? 5000
	}

	get state(): ConnectionState {
		return this._state
	}

	get label(): string {
		return ROLE_LABEL[this.role]
	}

	/** True when a command written now reaches the server. */
	get isOpen(): boolean {
		return this._state === 'starting' || this._state === 'ready'
	}

	start(): void {
		this.stopped = false
		if (!this.host) {
			this.setState('disabled', 'No address set')
			return
		}
		this.open()
	}

	stop(): void {
		this.stopped = true
		this.clearTimer()
		if (this.socket) {
			this.socket.removeAllListeners()
			this.socket.on('error', () => undefined)
			this.socket.destroy()
			this.socket = null
		}
		this.setState(this.host ? 'offline' : 'disabled', 'Stopped')
	}

	/** Write one command line. Returns false if the server isn't connected. */
	send(cmd: string): boolean {
		if (!this.socket || !this.isOpen) return false
		this.socket.write(cmd + '\n')
		this.emit('sent', cmd)
		return true
	}

	private setState(state: ConnectionState, detail: string): void {
		if (this._state === state) return
		this._state = state
		this.emit('state', state, detail)
	}

	private clearTimer(): void {
		if (this.timer) clearTimeout(this.timer)
		this.timer = null
	}

	private scheduleReconnect(reason: string): void {
		if (this.stopped) return
		this.setState('offline', reason)
		this.clearTimer()
		this.timer = setTimeout(() => this.open(), this.reconnectDelay)
	}

	private open(): void {
		if (this.stopped) return
		this.clearTimer()
		if (this.socket) {
			this.socket.removeAllListeners()
			this.socket.on('error', () => undefined)
			this.socket.destroy()
		}
		this.buffer = ''
		this.decoder = new StringDecoder('utf8')
		this.setState('connecting', `Connecting to ${this.host}:${this.port}`)

		const socket = new net.Socket()
		this.socket = socket
		socket.setNoDelay(true)
		socket.setKeepAlive(true, 10000)
		socket.setTimeout(this.connectTimeout)

		socket.on('timeout', () => {
			if (this._state === 'connecting') socket.destroy(new Error('Timed out'))
		})
		socket.on('connect', () => {
			socket.setTimeout(0)
			this.setState('starting', 'Connected, waiting for the server to be ready')
			socket.write('wait_startup\n')
		})
		socket.on('data', (chunk) => this.onData(chunk))
		socket.on('error', (err) => {
			// 'close' always follows and schedules the retry
			this.lastError = err.message
		})
		socket.on('close', () => {
			if (this.socket !== socket) return
			this.socket = null
			this.scheduleReconnect(this.lastError || 'Connection closed')
			this.lastError = ''
		})
		socket.connect({ host: this.host, port: this.port })
	}

	private lastError = ''

	private onData(chunk: Buffer): void {
		this.buffer += this.decoder.write(chunk)
		if (this.buffer.length > 1_000_000) this.buffer = '' // runaway protection
		let i: number
		while ((i = this.buffer.indexOf('\n')) !== -1) {
			const line = this.buffer.slice(0, i).replace(/\r$/, '')
			this.buffer = this.buffer.slice(i + 1)
			this.onLine(line)
		}
	}

	private onLine(line: string): void {
		this.emit('line', line)
		if (isShowRunning(line) && this._state !== 'ready') {
			this.setState('ready', 'Connected')
			this.emit('ready')
			return
		}
		const msg = parseMessage(line)
		if (msg) this.emit('message', msg)
	}
}
