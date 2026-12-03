import type { CompanionActionDefinitions, SomeCompanionActionInputField } from '@companion-module/base'
import type { DualController, LogLevel, Target, TargetOption } from './controller.js'
import { Cmd, parseLayerList, PlayState, type SeekKind } from './protocol.js'

/** What the actions need from the module. Kept small so tests can provide a stub. */
export interface ActionHost {
	controller: DualController
	log(level: LogLevel, message: string): void
}

type T = { target: TargetOption }

export type ActionsSchema = {
	select_media: { options: T & { layer: number; collection: number; slot: number } }
	layer_playstate: { options: T & { layer: number; command: 'play' | 'pause' | 'stop' | 'toggle' } }
	layers_playstate: { options: T & { layers: string; command: 'play' | 'pause' | 'stop' } }
	layer_seek: { options: T & { layer: number; seek: SeekKind } }
	layer_end_action: { options: T & { layer: number; endaction: number } }
	run_cue: { options: T & { cue: number } }
	playback_go: { options: T & { playback: number } }
	playback_goto: { options: T & { playback: number; cue: string } }
	playback_select_cuestack: { options: T & { playback: number; cuestack: number } }
	playback_release: { options: T & { playback: number } }
	custom_command: { options: T & { command: string } }
}

export const TARGET_LABEL: Record<Target, string> = {
	both: 'Main and Backup',
	main: 'Main only',
	backup: 'Backup only',
}

/**
 * The Target option. A new action starts on the connection's default target, so it shows the real
 * servers. "Default" stays for actions that should follow the connection setting, and names what
 * that setting is now.
 */
export function targetField(defaultTarget: Target): SomeCompanionActionInputField<'target'> {
	return {
		type: 'dropdown',
		id: 'target',
		label: 'Target',
		default: defaultTarget,
		choices: [
			{ id: 'both', label: TARGET_LABEL.both },
			{ id: 'main', label: TARGET_LABEL.main },
			{ id: 'backup', label: TARGET_LABEL.backup },
			{ id: 'default', label: `${TARGET_LABEL[defaultTarget]} (follows the connection default)` },
		],
		tooltip: 'Which server gets the command. Can also be an expression returning both, main, backup or default.',
	}
}

function numberField<K extends string>(
	id: K,
	label: string,
	def = 1,
	min = 1,
	max = 999,
): SomeCompanionActionInputField<K> {
	return { type: 'number', id, label, default: def, min, max, asInteger: true }
}

const layerField = numberField('layer', 'Layer')
const playbackField = numberField('playback', 'Playback', 1, 1, 8)

/** Run a command builder and send its result, logging bad input instead of throwing into Companion. */
function sendTo(host: ActionHost, target: unknown, build: () => string | string[]): void {
	let cmds: string | string[]
	try {
		cmds = build()
	} catch (e) {
		host.log('warn', `Action skipped: ${(e as Error).message}`)
		return
	}
	host.controller.send(target, cmds)
}

const PLAY_COMMAND: Record<'play' | 'pause' | 'stop', number> = {
	play: PlayState.Play,
	pause: PlayState.Pause,
	stop: PlayState.Stop,
}

export function buildActions(host: ActionHost): CompanionActionDefinitions<ActionsSchema> {
	const c = host.controller
	const TARGET_FIELD = targetField(c.defaultTarget)
	return {
		select_media: {
			name: 'Layer: select media',
			description: 'Puts media from a collection slot on a layer. Never moves the layer.',
			options: [
				TARGET_FIELD,
				layerField,
				numberField('collection', 'Collection', 0, 0, 999),
				numberField('slot', 'Slot', 1, 0, 9999),
			],
			callback: (a) =>
				sendTo(host, a.options.target, () => Cmd.selectMedia(a.options.layer, a.options.collection, a.options.slot)),
		},
		layer_playstate: {
			name: 'Layer: play / pause / stop',
			description:
				'Toggle decides from the first connected targeted server (Main first), then sends the same command to all targets.',
			options: [
				TARGET_FIELD,
				layerField,
				{
					type: 'dropdown',
					id: 'command',
					label: 'Command',
					default: 'play',
					choices: [
						{ id: 'play', label: 'Play' },
						{ id: 'pause', label: 'Pause' },
						{ id: 'stop', label: 'Stop' },
						{ id: 'toggle', label: 'Toggle play/pause' },
					],
				},
			],
			callback: (a) => {
				const { target, layer, command } = a.options
				let state: number
				if (command === 'toggle') {
					const ref = c.referenceServer(target)
					const current = ref ? c.states[ref].sources.get(Number(layer))?.playState : undefined
					state = current === PlayState.Play ? PlayState.Pause : PlayState.Play
				} else {
					state = PLAY_COMMAND[command] ?? PlayState.Stop
				}
				sendTo(host, target, () => Cmd.playState(layer, state))
			},
		},
		layers_playstate: {
			name: 'Layers: play / pause / stop a group',
			description: 'One action for many layers, e.g. STOP LOGO on 2, 11-24',
			options: [
				TARGET_FIELD,
				{
					type: 'textinput',
					id: 'layers',
					label: 'Layers (e.g. 2, 11-24)',
					default: '2, 11-24',
					regex: '/^[\\d\\s,;-]+$/',
				},
				{
					type: 'dropdown',
					id: 'command',
					label: 'Command',
					default: 'stop',
					choices: [
						{ id: 'stop', label: 'Stop' },
						{ id: 'pause', label: 'Pause' },
						{ id: 'play', label: 'Play' },
					],
				},
			],
			callback: (a) => {
				const layers = parseLayerList(a.options.layers)
				if (!layers.length) {
					host.log('warn', `Action skipped: no layers in "${a.options.layers}"`)
					return
				}
				const state = PLAY_COMMAND[a.options.command] ?? PlayState.Stop
				sendTo(host, a.options.target, () => layers.map((l) => Cmd.playState(l, state)))
			},
		},
		layer_seek: {
			name: 'Layer: seek',
			options: [
				TARGET_FIELD,
				layerField,
				{
					type: 'dropdown',
					id: 'seek',
					label: 'Seek',
					default: 'in',
					choices: [
						{ id: 'in', label: 'Go to in point' },
						{ id: 'out', label: 'Go to out point' },
						{ id: 'prev', label: 'Previous frame' },
						{ id: 'next', label: 'Next frame' },
					],
				},
			],
			callback: (a) => sendTo(host, a.options.target, () => Cmd.seek(a.options.layer, a.options.seek)),
		},
		layer_end_action: {
			name: 'Layer: media end action',
			options: [
				TARGET_FIELD,
				layerField,
				{
					type: 'dropdown',
					id: 'endaction',
					label: 'End action',
					default: 0,
					choices: [
						{ id: 0, label: 'Default' },
						{ id: 4, label: 'Loop' },
						{ id: 10, label: 'Loop collection' },
						{ id: 11, label: 'Random' },
						{ id: 1, label: 'Play next' },
						{ id: 3, label: 'Pause' },
						{ id: 2, label: 'Stop' },
					],
				},
			],
			callback: (a) => sendTo(host, a.options.target, () => Cmd.endAction(a.options.layer, a.options.endaction)),
		},
		run_cue: {
			name: 'Cue: run cue',
			options: [TARGET_FIELD, numberField('cue', 'Cue', 1, 1, 99999)],
			callback: (a) => sendTo(host, a.options.target, () => Cmd.runCue(a.options.cue)),
		},
		playback_go: {
			name: 'Playback: go',
			options: [TARGET_FIELD, playbackField],
			callback: (a) => sendTo(host, a.options.target, () => Cmd.playbackGo(a.options.playback)),
		},
		playback_goto: {
			name: 'Playback: go to cue',
			options: [
				TARGET_FIELD,
				playbackField,
				{ type: 'textinput', id: 'cue', label: 'Cue (e.g. 3 or 3.1)', default: '1.0', regex: '/^\\d+(\\.\\d+)?$/' },
			],
			callback: (a) => sendTo(host, a.options.target, () => Cmd.playbackGoto(a.options.playback, a.options.cue)),
		},
		playback_select_cuestack: {
			name: 'Playback: load cue stack',
			options: [TARGET_FIELD, playbackField, numberField('cuestack', 'Cue stack', 1, 1, 9999)],
			callback: (a) =>
				sendTo(host, a.options.target, () => Cmd.playbackSelectCuestack(a.options.playback, a.options.cuestack)),
		},
		playback_release: {
			name: 'Playback: release',
			options: [TARGET_FIELD, playbackField],
			callback: (a) => sendTo(host, a.options.target, () => Cmd.playbackRelease(a.options.playback)),
		},
		custom_command: {
			name: 'Custom command',
			description:
				'Any Picturall command. Lines pasted from the Commander log work as they are (the part before --> is dropped). Learn copies the last change made on the server.',
			options: [
				TARGET_FIELD,
				{
					type: 'textinput',
					id: 'command',
					label: 'Command (one per line)',
					default: '',
					multiline: true,
					useVariables: true,
				},
			],
			learn: (a) => {
				const learned = c.lastLearnable(a.options.target)
				if (!learned) {
					host.log('warn', 'Nothing to learn yet: change something in Commander first')
					return undefined
				}
				return { command: learned }
			},
			callback: (a) => {
				const lines = String(a.options.command ?? '')
					.split(/\r?\n/)
					.map((l) => l.replace(/^.*-->\s*/, '').trim())
					.filter((l) => l.length > 0)
				if (!lines.length) return
				c.send(a.options.target, lines)
			},
		},
	}
}
