import { InstanceBase, type SomeCompanionConfigField } from '@companion-module/base'
import { buildActions, type ActionsSchema } from './actions.js'
import { connectionChanged, GetConfigFields, normalizeConfig, type ModuleConfig } from './config.js'
import { ROLE_LABEL } from './connection.js'
import { DualController } from './controller.js'
import { computeStatus } from './status.js'
import { buildFeedbacks, type FeedbacksSchema } from './feedbacks.js'
import { buildLayerActions, type LayerActionsSchema } from './layer-actions.js'
import { buildLayerFeedbacks, type LayerFeedbacksSchema } from './layer-feedbacks.js'
import { parseMacros, setMacro, type Position } from './position.js'
import { UpgradeScripts } from './upgrades.js'
import { buildVariableDefinitions, computeVariableValues, layerCount, VariablePublisher } from './variables.js'

export type ModuleSchema = {
	config: ModuleConfig
	secrets: undefined
	actions: ActionsSchema & LayerActionsSchema
	feedbacks: FeedbacksSchema & LayerFeedbacksSchema
	variables: Record<string, string | number>
}

export { UpgradeScripts }

export default class PicturallDualInstance extends InstanceBase<ModuleSchema> {
	config!: ModuleConfig
	controller!: DualController
	private publisher: VariablePublisher | null = null
	private numLayers = 0

	constructor(internal: unknown) {
		super(internal)
	}

	async init(config: ModuleConfig): Promise<void> {
		this.config = normalizeConfig(config)
		this.startController()
	}

	async destroy(): Promise<void> {
		this.publisher?.stop()
		this.controller?.removeAllListeners()
		this.controller?.stop()
	}

	async configUpdated(config: ModuleConfig): Promise<void> {
		const before = this.config
		this.config = normalizeConfig(config)
		if (!connectionChanged(before, this.config)) {
			// Macros, default target or capture changed: keep the connections up.
			this.controller.defaultTarget = this.config.defaultTarget
			this.defineActions()
			this.defineFeedbacks()
			return
		}
		this.publisher?.stop()
		this.controller.removeAllListeners()
		this.controller.stop()
		this.startController()
	}

	getConfigFields(): SomeCompanionConfigField[] {
		return GetConfigFields()
	}

	private startController(): void {
		const controller = new DualController({
			mainHost: this.config.mainHost,
			backupHost: this.config.backupHost,
			port: this.config.port,
			defaultTarget: this.config.defaultTarget,
		})
		this.controller = controller

		this.defineActions()
		this.defineFeedbacks()
		this.setPresetDefinitions([], {})

		this.publisher = new VariablePublisher(
			() => computeVariableValues(controller, this.numLayers),
			(values) => this.setVariableValues(values as ModuleSchema['variables']),
		)
		this.defineVariables()

		controller.on('log', (level, msg) => this.log(level, msg))
		controller.on('traffic', (role, dir, line) => {
			if (this.config.capture) this.log('info', `[${ROLE_LABEL[role]} ${dir === 'out' ? '>>' : '<<'}] ${line}`)
		})
		controller.on('connection', () => {
			this.refreshStatus()
			this.checkFeedbacks('server_connected', 'layer_playstate', 'layer_selection', 'playback_has_cuestack')
			this.publisher?.request()
		})
		controller.on('version', (role, version) => {
			this.log('info', `${ROLE_LABEL[role]} runs Picturall ${version}`)
			this.publisher?.request()
		})
		controller.on('objects', () => {
			if (layerCount(controller) !== this.numLayers) this.defineVariables()
			this.publisher?.request()
		})
		controller.on('change', (_role, change) => {
			if (change.playState) this.checkFeedbacks('layer_playstate')
			if (change.selection) this.checkFeedbacks('layer_selection')
			if (change.cuestack) this.checkFeedbacks('playback_has_cuestack')
			if (change.layer !== undefined) this.checkFeedbacks('layer_at_macro', 'layer_effect')
			if (change.source !== undefined || change.stack !== undefined || change.layer !== undefined)
				this.publisher?.request()
		})

		this.refreshStatus()
		controller.start()
	}

	private defineActions(): void {
		const log = (level: Parameters<InstanceBase<ModuleSchema>['log']>[0], msg: string) => this.log(level, msg)
		this.setActionDefinitions({
			...buildActions({ controller: this.controller, log }),
			...buildLayerActions({
				controller: this.controller,
				log,
				getMacros: () => parseMacros(this.config.macros),
				saveMacro: (name, position) => this.saveMacro(name, position),
			}),
		})
	}

	private defineFeedbacks(): void {
		this.setFeedbackDefinitions({
			...buildFeedbacks(this.controller),
			...buildLayerFeedbacks(this.controller, () => parseMacros(this.config.macros)),
		})
	}

	/** Store a captured macro in the connection settings, then refresh the macro dropdowns. */
	saveMacro(name: string, position: Position): void {
		this.config = { ...this.config, macros: setMacro(this.config.macros, name, position) }
		this.saveConfig(this.config, undefined)
		this.defineActions()
		this.defineFeedbacks()
		this.checkFeedbacks('layer_at_macro')
	}

	private defineVariables(): void {
		this.numLayers = layerCount(this.controller)
		this.setVariableDefinitions(buildVariableDefinitions(this.numLayers))
		this.publisher?.reset()
		this.publisher?.flush()
	}

	private refreshStatus(): void {
		const { status, message } = computeStatus(this.controller)
		this.updateStatus(status, message)
	}
}
