/**
 * Layer positions. Picturall takes `x`, `y` and `scale` relative to the canvas width.
 * Maths from the layer calculator, calibrated on the rig:
 *   x = (cx - 6144) / 12288, y = (1424 - cy) / 12288, scale = max(w, h) / 12288
 * where cx, cy is the layer centre in canvas pixels (12288 x 2848, wall in the top-left corner).
 */
export const CANVAS_WIDTH = 12288
export const CANVAS_HEIGHT = 2848

export interface Position {
	x: number
	y: number
	scale: number
}

export function pixelsToPosition(cx: number, cy: number, w: number, h: number): Position {
	return {
		x: (cx - CANVAS_WIDTH / 2) / CANVAS_WIDTH,
		y: (CANVAS_HEIGHT / 2 - cy) / CANVAS_WIDTH,
		scale: Math.max(w, h) / CANVAS_WIDTH,
	}
}

export function topLeftPixelsToPosition(left: number, top: number, w: number, h: number): Position {
	return pixelsToPosition(left + w / 2, top + h / 2, w, h)
}

export interface Macro {
	name: string
	position: Position | null
}

/**
 * Macros live in the connection settings as text, one per line: `NAME = x, y, scale`.
 * A name with nothing after `=` is a macro not captured yet. Lines starting with # are notes.
 */
export function parseMacros(text: string): Macro[] {
	const out: Macro[] = []
	const seen = new Set<string>()
	for (const raw of String(text ?? '').split(/\r?\n/)) {
		const line = raw.trim()
		if (!line || line.startsWith('#')) continue
		const eq = line.indexOf('=')
		const name = (eq < 0 ? line : line.slice(0, eq)).trim()
		if (!name || seen.has(name)) continue
		seen.add(name)
		const nums =
			eq < 0
				? []
				: line
						.slice(eq + 1)
						.split(/[,;\s]+/)
						.filter(Boolean)
						.map(Number)
		const position =
			nums.length === 3 && nums.every((n) => Number.isFinite(n)) ? { x: nums[0], y: nums[1], scale: nums[2] } : null
		out.push({ name, position })
	}
	return out
}

export function formatMacroLine(name: string, p: Position | null): string {
	return p ? `${name} = ${fmt(p.x)}, ${fmt(p.y)}, ${fmt(p.scale)}` : `${name} =`
}

/** Replace or add one macro, keeping every other line (notes included) as it was. */
export function setMacro(text: string, name: string, p: Position): string {
	const lines = String(text ?? '').split(/\r?\n/)
	const idx = lines.findIndex((l) => {
		const t = l.trim()
		if (!t || t.startsWith('#')) return false
		const eq = t.indexOf('=')
		return (eq < 0 ? t : t.slice(0, eq)).trim() === name
	})
	const line = formatMacroLine(name, p)
	if (idx >= 0) lines[idx] = line
	else {
		while (lines.length && lines[lines.length - 1].trim() === '') lines.pop()
		lines.push(line)
	}
	return lines.join('\n')
}

/** A number as Picturall expects it: always with a decimal point, never in exponent form. */
export function fmt(n: number): string {
	if (!Number.isFinite(n)) throw new Error(`Not a number: ${n}`)
	if (Math.abs(n) < 1e-12) return '0.0'
	let s = Number(n.toPrecision(12)).toString()
	if (/e/i.test(s)) s = n.toFixed(12).replace(/0+$/, '')
	if (!s.includes('.')) s += '.0'
	if (s.endsWith('.')) s += '0'
	return s
}

/** The macro names 0.2.0 started with. Connections made before 0.2.1 keep them (see upgrades.ts). */
export const LEGACY_SEED_MACRO_NAMES = [
	'POS_BKG_V2',
	'POS_DESK',
	'POS_DESK_x3_V2',
	'POS_LOGO_CENTRE_V2',
	'POS_LOGO_LEFT_V2',
	'POS_LOGO_RIGHT_V2',
	'POS_LOGO_CENTER_PETIT',
	'POS_TROPHY_center',
	'POS_trophy_right',
	'TROPHY_LDC',
	'POS_TOTEM_LEFT_FULL',
	'POS_TOTEM_RIGHT_FULL',
	'UWCL_LP_VT',
	'POS_TROPHY_BRACKET_DR',
]

const MACROS_HEADER =
	'# One macro per line: NAME = x, y, scale (Picturall values, as Commander shows them)\n' +
	'# Fill them with the "Layer: capture position into macro" action.\n'

/** What a new connection starts with: a few examples to replace with your own. */
export const DEFAULT_MACROS_TEXT =
	MACROS_HEADER +
	'# Examples, replace them with your own:\n' +
	'FULL_CANVAS = 0.0, 0.0, 1.0\n' +
	'LEFT_HALF = -0.25, 0.0, 0.5\n' +
	'RIGHT_HALF = 0.25, 0.0, 0.5\n' +
	'NOT_CAPTURED_YET ='

/** The macro list 0.2.0 started with, for connections made before 0.2.1. */
export const LEGACY_MACROS_TEXT = MACROS_HEADER + LEGACY_SEED_MACRO_NAMES.map((n) => `${n} =`).join('\n')
