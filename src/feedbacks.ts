import type { CompanionFeedbackDefinitions, SomeCompanionFeedbackInputField } from '@companion-module/base'
import type { ServerRole } from './connection.js'
import type { DualController } from './controller.js'
import { PlayState } from './protocol.js'
import type { ServerState } from './state.js'

export type CheckOn = 'main' | 'backup' | 'both' | 'either'

export type FeedbacksSchema = {
	server_connected: { type: 'boolean'; options: { server: ServerRole } }
	layer_playstate: { type: 'boolean'; options: { check: CheckOn; layer: number; state: number } }
	layer_selection: { type: 'boolean'; options: { check: CheckOn; layer: number; collection: number; slot: number } }
	playback_has_cuestack: { type: 'boolean'; options: { check: CheckOn; playback: number } }
}

export const CHECK_FIELD: SomeCompanionFeedbackInputField<'check'> = {
	type: 'dropdown',
	id: 'check',
	label: 'Check on',
	default: 'main',
	choices: [
		{ id: 'main', label: 'Main' },
		{ id: 'backup', label: 'Backup' },
		{ id: 'both', label: 'Main and Backup agree' },
		{ id: 'either', label: 'Main or Backup' },
	],
}

const RED = 0xcc0000
const GREEN = 0x00a000
const WHITE = 0xffffff

/**
 * Evaluate a test on the servers chosen by "Check on". Servers without an address are left out;
 * a configured server that is offline counts as false.
 */
export function checkServers(
	controller: DualController,
	check: CheckOn,
	test: (state: ServerState) => boolean,
): boolean {
	const roles: ServerRole[] = check === 'main' ? ['main'] : check === 'backup' ? ['backup'] : ['main', 'backup']
	const results = roles
		.filter((r) => controller.isConfigured(r))
		.map((r) => controller.connections[r].state === 'ready' && test(controller.states[r]))
	if (!results.length) return false
	return check === 'either' ? results.some(Boolean) : results.every(Boolean)
}

export function buildFeedbacks(controller: DualController): CompanionFeedbackDefinitions<FeedbacksSchema> {
	return {
		server_connected: {
			type: 'boolean',
			name: 'Server connected',
			defaultStyle: { bgcolor: GREEN, color: WHITE },
			options: [
				{
					type: 'dropdown',
					id: 'server',
					label: 'Server',
					default: 'main',
					choices: [
						{ id: 'main', label: 'Main' },
						{ id: 'backup', label: 'Backup' },
					],
				},
			],
			callback: (f) => controller.connections[f.options.server]?.state === 'ready',
		},
		layer_playstate: {
			type: 'boolean',
			name: 'Layer play state',
			defaultStyle: { bgcolor: RED, color: WHITE },
			options: [
				CHECK_FIELD,
				{ type: 'number', id: 'layer', label: 'Layer', default: 1, min: 1, max: 999, asInteger: true },
				{
					type: 'dropdown',
					id: 'state',
					label: 'State',
					default: PlayState.Play,
					choices: [
						{ id: PlayState.Play, label: 'Playing' },
						{ id: PlayState.Pause, label: 'Paused' },
						{ id: PlayState.Stop, label: 'Stopped' },
					],
				},
			],
			callback: (f) =>
				checkServers(
					controller,
					f.options.check,
					(s) => s.sources.get(Number(f.options.layer))?.playState === Number(f.options.state),
				),
		},
		layer_selection: {
			type: 'boolean',
			name: 'Layer shows collection / slot',
			description: 'True when the layer has this collection and slot selected',
			defaultStyle: { bgcolor: RED, color: WHITE },
			options: [
				CHECK_FIELD,
				{ type: 'number', id: 'layer', label: 'Layer', default: 1, min: 1, max: 999, asInteger: true },
				{ type: 'number', id: 'collection', label: 'Collection', default: 0, min: 0, max: 999, asInteger: true },
				{ type: 'number', id: 'slot', label: 'Slot', default: 1, min: 0, max: 9999, asInteger: true },
			],
			callback: (f) =>
				checkServers(controller, f.options.check, (s) => {
					const src = s.sources.get(Number(f.options.layer))
					return src?.collection === Number(f.options.collection) && src?.slot === Number(f.options.slot)
				}),
		},
		playback_has_cuestack: {
			type: 'boolean',
			name: 'Playback has a cue stack',
			defaultStyle: { bgcolor: RED, color: WHITE },
			options: [
				CHECK_FIELD,
				{ type: 'number', id: 'playback', label: 'Playback', default: 1, min: 1, max: 8, asInteger: true },
			],
			callback: (f) =>
				checkServers(
					controller,
					f.options.check,
					(s) => (s.stacks.get(Number(f.options.playback))?.cuestack ?? 0) >= 1,
				),
		},
	}
}
