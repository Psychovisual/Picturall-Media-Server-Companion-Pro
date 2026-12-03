import type { ServerRole } from './connection.js'

/** Picturall has no timed opacity command, so a fade is a series of small steps sent by the module. */
export const FADE_STEP_MS = 40
export const MAX_FADE_SECONDS = 10

export interface FadeHost {
	/** Send one line to one server. */
	send(role: ServerRole, line: string): void
}

interface RunningFade {
	timer: NodeJS.Timeout
}

/**
 * Runs value fades per server and layer. A new fade, or a plain set, on the same layer and server
 * stops the one running there, so the latest button always wins.
 */
export class Fader {
	private readonly running = new Map<string, RunningFade>()

	constructor(
		private readonly host: FadeHost,
		private readonly stepMs = FADE_STEP_MS,
	) {}

	private key(role: ServerRole, layer: number): string {
		return `${role}:${layer}`
	}

	/** Stop the fade on this layer, if any (the layer keeps the value it reached). */
	cancel(role: ServerRole, layer: number): void {
		const k = this.key(role, layer)
		const f = this.running.get(k)
		if (f) {
			clearInterval(f.timer)
			this.running.delete(k)
		}
	}

	isFading(role: ServerRole, layer: number): boolean {
		return this.running.has(this.key(role, layer))
	}

	/**
	 * Fade from `from` to `to` over `seconds`, sending `line(value)` at each step.
	 * The first step goes out at once and the last one is exactly `to`.
	 */
	start(role: ServerRole, layer: number, from: number, to: number, seconds: number, line: (v: number) => string): void {
		this.cancel(role, layer)
		const ms = Math.max(0, Math.min(MAX_FADE_SECONDS, seconds)) * 1000
		const steps = Math.max(1, Math.round(ms / this.stepMs))
		if (steps === 1 || from === to) {
			this.host.send(role, line(to))
			return
		}
		let i = 1
		const tick = (): void => {
			const v = i >= steps ? to : from + ((to - from) * i) / steps
			this.host.send(role, line(Math.round(v * 1e4) / 1e4))
			if (i >= steps) this.cancel(role, layer)
			i++
		}
		const k = this.key(role, layer)
		this.running.set(k, { timer: setInterval(tick, this.stepMs) })
		tick()
	}

	stopAll(): void {
		for (const f of this.running.values()) clearInterval(f.timer)
		this.running.clear()
	}
}
