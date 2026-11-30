/**
 * Effects as listed in Picturall Commander 3.5.8 (Effect 1 / Effect 2 dropdown), in list order.
 * The number sent as `id=` is assumed to be the position in that list (none = 0): confirm on the
 * rig with the `main_layerN_fx1` variable, which shows the name for the id the server reports.
 */
export const EFFECT_NAMES: readonly string[] = [
	'None',
	'Wave',
	'Water Ripple',
	'Scroll',
	'Blur',
	'Heavy blur',
	'Gaussian blur',
	'Radial Blur',
	'Radial Blur Advanced',
	'Directional Blur',
	'Glow',
	'Chromakey',
	'Chromakey Inverse',
	'Lumakey',
	'Lumakey Inverse',
	'Alpha Fill',
	'Alpha Fill Inverse',
	'Alpha Key',
	'Quick Border',
	'Edge Blur',
	'Mask',
	'Keystone',
	'3D Plane',
	'3D Cube',
	'3D Sphere',
	'Sepia',
	'Inverse',
	'Halftone',
	'Halftone Advanced',
	'Comic',
	'Pixelize',
	'Edge Laplace',
	'Edge Laplace Add',
	'Sharpening',
	'Pencil Sketch',
	'Cartoon',
	'Tiles',
	'Kaleidoscope',
	'Drop Shadow',
]

/** Parameter names known per effect (from Commander). Others show as Parameter 1-6. */
export const EFFECT_PARAM_NAMES: Record<number, readonly string[]> = {
	1: ['Amplitude', 'Amplitude aspect', 'Frequency', 'Frequency aspect', 'Speed', 'unused'],
}

/** Values Commander sends when an effect is picked: param1 = 0.0, the rest 0.5 */
export const DEFAULT_EFFECT_PARAMS: readonly number[] = [0, 0.5, 0.5, 0.5, 0.5, 0.5]

export function effectName(id: number | undefined): string {
	if (id === undefined || !Number.isFinite(id)) return ''
	return EFFECT_NAMES[id] ?? `Effect ${id}`
}

export const EFFECT_CHOICES = EFFECT_NAMES.map((label, id) => ({
	id,
	label: id === 0 ? 'None (off)' : `${label} (${id})`,
}))

/** Colour correction settings, as in Commander's Color Correction panel. 1.0 is neutral for all of them. */
export const COLOR_SETTINGS = [
	{ id: 'gamma', label: 'Gamma' },
	{ id: 'saturation', label: 'Saturation' },
	{ id: 'brightness', label: 'Brightness' },
	{ id: 'brightness_red', label: 'Brightness red' },
	{ id: 'brightness_green', label: 'Brightness green' },
	{ id: 'brightness_blue', label: 'Brightness blue' },
	{ id: 'contrast', label: 'Contrast' },
	{ id: 'contrast_red', label: 'Contrast red' },
	{ id: 'contrast_green', label: 'Contrast green' },
	{ id: 'contrast_blue', label: 'Contrast blue' },
] as const

export type ColorSetting = (typeof COLOR_SETTINGS)[number]['id']

/** The order Commander's Reset sends them in */
export const COLOR_RESET_ORDER: readonly ColorSetting[] = [
	'saturation',
	'brightness',
	'contrast',
	'gamma',
	'brightness_red',
	'brightness_green',
	'brightness_blue',
	'contrast_red',
	'contrast_green',
	'contrast_blue',
]
