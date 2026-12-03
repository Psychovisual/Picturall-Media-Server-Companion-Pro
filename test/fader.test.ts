import { afterEach, describe, expect, it, vi } from 'vitest'
import { Fader } from '../src/fader.js'

afterEach(() => vi.useRealTimers())

function setup() {
	vi.useFakeTimers()
	const sent: string[] = []
	const fader = new Fader({ send: (role, line) => sent.push(`${role} ${line}`) })
	return { sent, fader }
}

describe('Fader', () => {
	it('steps every 40 ms and ends exactly on the target', () => {
		const { sent, fader } = setup()
		fader.start('main', 3, 1, 0, 0.2, (v) => `i=${v}`)
		expect(sent).toEqual(['main i=0.8'])
		vi.advanceTimersByTime(200)
		expect(sent).toEqual(['main i=0.8', 'main i=0.6', 'main i=0.4', 'main i=0.2', 'main i=0'])
		expect(fader.isFading('main', 3)).toBe(false)
		vi.advanceTimersByTime(200)
		expect(sent).toHaveLength(5)
	})
	it('a 5 second fade sends 125 steps', () => {
		const { sent, fader } = setup()
		fader.start('backup', 1, 0, 1, 5, (v) => String(v))
		vi.advanceTimersByTime(6000)
		expect(sent).toHaveLength(125)
		expect(sent.at(-1)).toBe('backup 1')
	})
	it('zero time sets the value at once', () => {
		const { sent, fader } = setup()
		fader.start('main', 1, 0, 0.5, 0, (v) => String(v))
		expect(sent).toEqual(['main 0.5'])
		expect(fader.isFading('main', 1)).toBe(false)
	})
	it('a new fade on the same layer and server takes over; others keep going', () => {
		const { sent, fader } = setup()
		fader.start('main', 2, 0, 1, 1, (v) => `a${v}`)
		fader.start('backup', 2, 0, 1, 0.08, (v) => `b${v}`)
		vi.advanceTimersByTime(40)
		fader.start('main', 2, 0.5, 0, 0.08, (v) => `c${v}`)
		vi.advanceTimersByTime(1000)
		expect(sent.filter((l) => l.startsWith('main a'))).toEqual(['main a0.04', 'main a0.08'])
		expect(sent.filter((l) => l.startsWith('main c'))).toEqual(['main c0.25', 'main c0'])
		expect(sent.filter((l) => l.startsWith('backup'))).toEqual(['backup b0.5', 'backup b1'])
	})
	it('stopAll stops everything', () => {
		const { sent, fader } = setup()
		fader.start('main', 1, 0, 1, 1, String)
		fader.stopAll()
		vi.advanceTimersByTime(1000)
		expect(sent).toHaveLength(1)
	})
})
