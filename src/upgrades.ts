import type { CompanionStaticUpgradeScript } from '@companion-module/base'
import type { ModuleConfig } from './config.js'
import { LEGACY_MACROS_TEXT } from './position.js'

/**
 * 0.2.1: new connections start with empty addresses and example macros. A connection made before
 * that keeps what it had: the old addresses and the old macro names, if it never saved its own.
 */
export const keepPre021Defaults: CompanionStaticUpgradeScript<ModuleConfig> = (_context, props) => {
	const config = props.config
	if (!config) return { updatedConfig: null, updatedActions: [], updatedFeedbacks: [] }
	const old = config as Partial<ModuleConfig>
	const updated: ModuleConfig = { ...config }
	let changed = false
	if (old.mainHost === undefined) {
		updated.mainHost = '192.168.10.21'
		changed = true
	}
	if (old.backupHost === undefined) {
		updated.backupHost = '192.168.10.22'
		changed = true
	}
	if (old.macros === undefined) {
		updated.macros = LEGACY_MACROS_TEXT
		changed = true
	}
	return { updatedConfig: changed ? updated : null, updatedActions: [], updatedFeedbacks: [] }
}

/**
 * Upgrade scripts keep people's buttons and settings working across versions.
 * Once one is added it must never be removed or reordered.
 */
export const UpgradeScripts: CompanionStaticUpgradeScript<ModuleConfig>[] = [keepPre021Defaults]
