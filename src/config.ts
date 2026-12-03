import type { SomeCompanionConfigField } from '@companion-module/base'
import type { Target } from './controller.js'
import { DEFAULT_MACROS_TEXT } from './position.js'
import { DEFAULT_PORT } from './protocol.js'

export type ModuleConfig = {
	mainHost: string
	backupHost: string
	port: number
	defaultTarget: Target
	capture: boolean
	macros: string
}

export const DEFAULT_CONFIG: ModuleConfig = {
	mainHost: '',
	backupHost: '',
	port: DEFAULT_PORT,
	defaultTarget: 'both',
	capture: false,
	macros: DEFAULT_MACROS_TEXT,
}

/** Fill in anything missing, so an older or partial config never breaks start-up. */
export function normalizeConfig(config: Partial<ModuleConfig> | undefined): ModuleConfig {
	const c = { ...DEFAULT_CONFIG, ...(config ?? {}) }
	const target = String(c.defaultTarget)
	return {
		mainHost: String(c.mainHost ?? '').trim(),
		backupHost: String(c.backupHost ?? '').trim(),
		port: Number(c.port) > 0 && Number(c.port) < 65536 ? Number(c.port) : DEFAULT_PORT,
		defaultTarget: target === 'main' || target === 'backup' ? target : 'both',
		capture: Boolean(c.capture),
		macros: typeof c.macros === 'string' ? c.macros : DEFAULT_MACROS_TEXT,
	}
}

const IP_OR_HOST = '/^$|^[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?$/'

export function GetConfigFields(): SomeCompanionConfigField[] {
	return [
		{
			type: 'static-text',
			id: 'intro',
			label: '',
			width: 12,
			value:
				'One connection drives both Picturall servers. Every action has a Target: Default, Main and Backup, Main only or Backup only. ' +
				'Leave the Backup address empty for a single-server rig.',
		},
		{
			type: 'textinput',
			id: 'mainHost',
			label: 'Main server IP',
			tooltip: 'e.g. 192.168.10.21',
			width: 6,
			default: DEFAULT_CONFIG.mainHost,
			regex: IP_OR_HOST,
		},
		{
			type: 'textinput',
			id: 'backupHost',
			label: 'Backup server IP (empty = no backup)',
			tooltip: 'e.g. 192.168.10.22',
			width: 6,
			default: DEFAULT_CONFIG.backupHost,
			regex: IP_OR_HOST,
		},
		{
			type: 'number',
			id: 'port',
			label: 'Control port (both servers)',
			width: 4,
			default: DEFAULT_PORT,
			min: 1,
			max: 65535,
		},
		{
			type: 'dropdown',
			id: 'defaultTarget',
			label: 'Default target',
			tooltip: 'Used by every action whose Target is "Default"',
			width: 4,
			default: 'both',
			choices: [
				{ id: 'both', label: 'Main and Backup' },
				{ id: 'main', label: 'Main only' },
				{ id: 'backup', label: 'Backup only' },
			],
		},
		{
			type: 'checkbox',
			id: 'capture',
			label: 'Protocol capture',
			tooltip: 'Writes every command sent and every line received (except timecode ticks) to the Companion log',
			width: 4,
			default: false,
		},
		{
			type: 'textinput',
			id: 'macros',
			label: 'Position macros',
			tooltip:
				'One per line: NAME = x, y, scale, in Picturall values as Commander shows them. ' +
				'The "Layer: capture position into macro" action fills them in for you.',
			width: 12,
			default: DEFAULT_MACROS_TEXT,
			multiline: true,
		},
	]
}

/** True when a settings change needs the connections to restart (not just a macro edit). */
export function connectionChanged(a: ModuleConfig, b: ModuleConfig): boolean {
	return a.mainHost !== b.mainHost || a.backupHost !== b.backupHost || a.port !== b.port
}
