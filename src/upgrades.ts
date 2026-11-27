import type { CompanionStaticUpgradeScript } from '@companion-module/base'
import type { ModuleConfig } from './config.js'

/**
 * Upgrade scripts keep people's buttons and settings working across versions.
 * Once one is added it must never be removed or reordered.
 */
export const UpgradeScripts: CompanionStaticUpgradeScript<ModuleConfig>[] = []
