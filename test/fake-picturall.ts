import net from 'node:net'

/**
 * A stand-in Picturall server for tests. It answers the way firmware 3.5.8 does as far as we know:
 * `Show running!` after `wait_startup`, `enum_objects` as `id:name:` pairs joined by a literal \n,
 * code 13 control statuses, and for a selection the code 31 announcements (NotStarted, Done after
 * ~18 ms) followed by the info report naming the file (~82 ms on P1).
 */
export interface FakeOptions {
	numSources?: number
	numStacks?: number
	version?: string
	/** delays in ms; tests shorten them */
	doneDelay?: number
	infoDelay?: number
	/** media file name for a collection/slot */
	mediaName?: (collection: number, slot: number) => string
}

interface Source {
	collection: number
	slot: number
	playState: number
}

export class FakePicturall {
	readonly received: string[] = []
	private server: net.Server | null = null
	private clients = new Set<net.Socket>()
	private readonly objects: { id: number; name: string }[] = []
	private readonly sources = new Map<number, Source>()
	private readonly stacks = new Map<number, { cuestack: number; major: number; minor: number }>()
	/** Layer and effect controls: object name -> control -> params, echoed back on `set` */
	readonly controls = new Map<string, Map<string, Record<string, string>>>()
	private syncTimer: NodeJS.Timeout | null = null
	port = 0

	constructor(private readonly opts: FakeOptions = {}) {
		let id = 1
		this.objects.push({ id: id++, name: 'wallclock' })
		for (let i = 1; i <= (opts.numSources ?? 32); i++) {
			this.objects.push({ id: id++, name: `source${i}` })
			this.sources.set(i, { collection: 0, slot: 0, playState: 6 })
		}
		for (let i = 1; i <= (opts.numSources ?? 32); i++) {
			this.objects.push({ id: id++, name: `layer${i}` })
			this.controls.set(
				`layer${i}`,
				new Map([
					[
						'composition',
						{
							x: '0.0',
							y: '0.0',
							scale: '1.0',
							intensity: '1.0',
							rotation: '0.0',
							rotation_speed: '0.0',
							draw_mode: '0',
						},
					],
					[
						'color',
						Object.fromEntries(
							['saturation', 'brightness', 'contrast', 'gamma']
								.concat(['red', 'green', 'blue'].flatMap((c) => [`brightness_${c}`, `contrast_${c}`]))
								.map((k) => [k, '1.0']),
						),
					],
				]),
			)
			for (const fx of [1, 2]) {
				this.objects.push({ id: id++, name: `fx_l${i}_fx${fx}` })
				this.controls.set(
					`fx_l${i}_fx${fx}`,
					new Map([
						[
							'fx',
							{ id: '0', param1: '0.0', param2: '0.5', param3: '0.5', param4: '0.5', param5: '0.5', param6: '0.5' },
						],
					]),
				)
			}
		}
		for (let i = 1; i <= (opts.numStacks ?? 8); i++) {
			this.objects.push({ id: id++, name: `stack${i}` })
			this.stacks.set(i, { cuestack: 0, major: 0, minor: 0 })
		}
	}

	async listen(port = 0, host = '127.0.0.1'): Promise<number> {
		this.server = net.createServer((sock) => this.onClient(sock))
		await new Promise<void>((resolve) => this.server!.listen(port, host, resolve))
		this.port = (this.server.address() as net.AddressInfo).port
		return this.port
	}

	async close(): Promise<void> {
		this.stopSync()
		for (const c of this.clients) c.destroy()
		this.clients.clear()
		if (this.server) await new Promise<void>((resolve) => this.server!.close(() => resolve()))
		this.server = null
	}

	get clientCount(): number {
		return this.clients.size
	}

	/** Commands received that the test cares about (not the start-up chatter). */
	commands(): string[] {
		return this.received.filter((l) => l.startsWith('set ') || l.startsWith('cue '))
	}

	clearReceived(): void {
		this.received.length = 0
	}

	private objId(name: string): number {
		const o = this.objects.find((x) => x.name === name)
		if (!o) throw new Error(`no object ${name}`)
		return o.id
	}

	private broadcast(line: string): void {
		for (const c of this.clients) c.write(line + '\n')
	}

	private mediaName(collection: number, slot: number): string {
		if (slot === 0) return ''
		return this.opts.mediaName ? this.opts.mediaName(collection, slot) : `c${collection}_s${slot}.png`
	}

	private sendSourceStatus(i: number, to?: net.Socket): void {
		const s = this.sources.get(i)!
		const id = this.objId(`source${i}`)
		const lines = [
			`MSG(1, ${id}, 13, selection slot=${s.slot},collection=${s.collection})`,
			`MSG(1, ${id}, 13, info media_file="${this.mediaName(s.collection, s.slot)}",play_state=${s.playState},timecode=0,media_length=10000000000)`,
		]
		for (const l of lines) {
			if (to) to.write(l + '\n')
			else this.broadcast(l)
		}
	}

	private sendStackStatus(i: number, to?: net.Socket): void {
		const s = this.stacks.get(i)!
		const line = `MSG(1, ${this.objId(`stack${i}`)}, 13, select cue_stack=${s.cuestack},major=${s.major},minor=${s.minor})`
		if (to) to.write(line + '\n')
		else this.broadcast(line)
	}

	/** Send the timecode `sync` report a playing source sends many times a second. */
	sendSync(source: number, timecode = 14260000000): void {
		this.broadcast(
			`MSG(1, ${this.objId(`source${source}`)}, 13, sync source=0,timecode=${timecode},input_offset=0,output_offset=0)`,
		)
	}

	/** Keep sending sync lines with a changing timecode, like a playing layer. */
	startSync(source: number, everyMs = 5): void {
		let tc = 14260000000
		this.syncTimer = setInterval(() => this.sendSync(source, (tc += 40000000)), everyMs)
	}

	stopSync(): void {
		if (this.syncTimer) clearInterval(this.syncTimer)
		this.syncTimer = null
	}

	/** Simulate a change made in Commander to a layer or effect control. */
	changeControl(object: string, control: string, params: Record<string, string>): void {
		const perObj = this.controls.get(object)
		const cur = perObj?.get(control)
		if (!perObj || !cur) throw new Error(`no control ${object} ${control}`)
		Object.assign(cur, params)
		this.broadcast(`MSG(1, ${this.objId(object)}, 13, ${control} ${this.paramText(cur)})`)
	}

	private paramText(p: Record<string, string>): string {
		return Object.entries(p)
			.map(([k, v]) => `${k}=${v}`)
			.join(',')
	}

	private sendControls(to: net.Socket): void {
		for (const [name, perObj] of this.controls)
			for (const [control, p] of perObj) to.write(`MSG(1, ${this.objId(name)}, 13, ${control} ${this.paramText(p)})\n`)
	}

	/** Simulate a selection made by another controller, e.g. Commander. */
	announceSelection(source: number, collection: number, slot: number): void {
		this.applySelection(source, collection, slot)
	}

	private applySelection(source: number, collection: number, slot: number): void {
		const s = this.sources.get(source)
		if (!s) return
		s.collection = collection
		s.slot = slot
		const ann = `source="source${source}.selection.slot|collection"`
		this.broadcast(`MSG(1, 0, 31, ${ann}, state="NotStarted")`)
		setTimeout(() => {
			this.broadcast(`MSG(1, 0, 31, ${ann}, state="Done")`)
			this.broadcast(`MSG(1, ${this.objId(`source${source}`)}, 13, selection slot=${slot},collection=${collection})`)
		}, this.opts.doneDelay ?? 2)
		setTimeout(() => this.sendSourceStatus(source), this.opts.infoDelay ?? 5)
	}

	private onClient(sock: net.Socket): void {
		this.clients.add(sock)
		sock.on('close', () => this.clients.delete(sock))
		sock.on('error', () => undefined)
		let buf = ''
		sock.on('data', (chunk) => {
			buf += chunk.toString('utf8')
			let i: number
			while ((i = buf.indexOf('\n')) !== -1) {
				const line = buf.slice(0, i).replace(/\r$/, '')
				buf = buf.slice(i + 1)
				this.received.push(line)
				this.onLine(sock, line)
			}
		})
	}

	private onLine(sock: net.Socket, line: string): void {
		const write = (l: string): void => void sock.write(l + '\n')
		let m: RegExpExecArray | null
		if (line === 'wait_startup') return write('Show running!')
		if (line === 'config') return write(`config->version=${this.opts.version ?? '3.5.8'}`)
		if (line === 'enum_objects') {
			return write(`MSG(1, 0, 15, ${this.objects.map((o) => `${o.id}:${o.name}:`).join('\\n')})`)
		}
		if (line === 'ctrl_status') {
			for (const i of this.sources.keys()) this.sendSourceStatus(i, sock)
			for (const i of this.stacks.keys()) this.sendStackStatus(i, sock)
			this.sendControls(sock)
			return
		}
		if ((m = /^ctrl_status stack(\d+)$/.exec(line))) return this.sendStackStatus(Number(m[1]), sock)
		if (['loglevel all', 'loglevel none', 'receiving all'].includes(line)) return
		if ((m = /^set source(\d+) selection slot=(\d+),collection=(\d+)$/.exec(line))) {
			return this.applySelection(Number(m[1]), Number(m[3]), Number(m[2]))
		}
		if ((m = /^set source(\d+) control play_state_req=(\d+)$/.exec(line))) {
			const s = this.sources.get(Number(m[1]))
			if (s) {
				s.playState = Number(m[2])
				this.sendSourceStatus(Number(m[1]))
			}
			return
		}
		if ((m = /^set stack(\d+) select cue_stack=(\d+)(?:,major=(\d+),minor=(\d+))?$/.exec(line))) {
			const i = Number(m[1])
			const s = this.stacks.get(i)
			if (s) {
				s.cuestack = Number(m[2])
				s.major = Number(m[3] ?? 0)
				s.minor = Number(m[4] ?? 0)
				this.broadcast(`MSG(1, 0, 31, source="stack${i}.select.cue_stack", state="Done")`)
			}
			return
		}
		if ((m = /^set (\S+) (\w+) (.+)$/.exec(line)) && this.controls.get(m[1])?.has(m[2])) {
			const params: Record<string, string> = {}
			for (const kv of m[3].split(',')) {
				const [k, v] = kv.split('=')
				params[k] = v
			}
			this.changeControl(m[1], m[2], params)
			return
		}
		if (line.startsWith('set ') || /^cue \d+$/.test(line)) return
		write(`Unknown command: "${line}"`)
	}
}

/** Wait until `fn` returns true, or fail after `timeout` ms. */
export async function waitFor(fn: () => boolean, timeout = 2000, what = 'condition'): Promise<void> {
	const start = Date.now()
	while (!fn()) {
		if (Date.now() - start > timeout) throw new Error(`Timed out waiting for ${what}`)
		await new Promise((r) => setTimeout(r, 5))
	}
}
