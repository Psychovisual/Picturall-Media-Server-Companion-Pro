import type { CompanionFeedbackDefinitions, SomeCompanionFeedbackInputField } from '@companion-module/base'
import type { DualController } from './controller.js'
import { EFFECT_CHOICES } from './effects.js'
import { CHECK_FIELD, checkServers, type CheckOn } from './feedbacks.js'
import { currentPosition } from './layer-actions.js'
import type { Macro, Position } from './position.js'

export type LayerFeedbacksSchema = {
	layer_at_macro: { type: 'boolean'; options: { check: CheckOn; layer: number; macro: string } }
	layer_effect: { type: 'boolean'; options: { check: CheckOn; layer: number; slot: number; effect: number } }
}

/** Positions closer than this count as the same (Commander shows 6 decimals). */
export const POSITION_TOLERANCE = 1e-4

export function samePosition(a: Position, b: Position, tol = POSITION_TOLERANCE): boolean {
	return Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol && Math.abs(a.scale - b.scale) <= tol
}

const LAYER_FIELD: SomeCompanionFeedbackInputField<'layer'> = {
	type: 'number',
	id: 'layer',
	label: 'Layer',
	default: 1,
	min: 1,
	max: 999,
	asInteger: true,
}

export function buildLayerFeedbacks(
	controller: DualController,
	getMacros: () => Macro[],
): CompanionFeedbackDefinitions<LayerFeedbacksSchema> {
	const macros = getMacros()
	return {
		layer_at_macro: {
			type: 'boolean',
			name: 'Layer is at macro position',
			defaultStyle: { bgcolor: 0x0055cc, color: 0xffffff },
			options: [
				CHECK_FIELD,
				LAYER_FIELD,
				{
					type: 'dropdown',
					id: 'macro',
					label: 'Macro',
					default: macros[0]?.name ?? '',
					allowCustom: true,
					choices: macros.map((m) => ({ id: m.name, label: m.name })),
				},
			],
			callback: (f) => {
				const m = getMacros().find((x) => x.name === String(f.options.macro ?? '').trim())
				if (!m?.position) return false
				const target = m.position
				return checkServers(controller, f.options.check, (s) => {
					const p = currentPosition(s, Number(f.options.layer))
					return p !== null && samePosition(p, target)
				})
			},
		},
		layer_effect: {
			type: 'boolean',
			name: 'Layer has effect',
			defaultStyle: { bgcolor: 0x8000a0, color: 0xffffff },
			options: [
				CHECK_FIELD,
				LAYER_FIELD,
				{
					type: 'dropdown',
					id: 'slot',
					label: 'Effect slot',
					default: 1,
					choices: [
						{ id: 1, label: 'Effect 1' },
						{ id: 2, label: 'Effect 2' },
					],
				},
				{
					type: 'dropdown',
					id: 'effect',
					label: 'Effect',
					default: 1,
					choices: EFFECT_CHOICES,
					minChoicesForSearch: 0,
				},
			],
			callback: (f) =>
				checkServers(
					controller,
					f.options.check,
					(s) => s.effect(Number(f.options.layer), Number(f.options.slot)).id === Number(f.options.effect),
				),
		},
	}
}
