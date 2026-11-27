import { InstanceBase, type SomeCompanionConfigField } from '@companion-module/base'
import { buildActions, type ActionsSchema } from './actions.js'
import { GetConfigFields, normalizeConfig, type ModuleConfig } from './config.js'
import { ROLE_LABEL } from './connection.js'
import { DualController } from './controller.js'
import { computeStatus } from './status.js'
import { buildFeedbacks, type FeedbacksSchema } from './feedbacks.js'
import { UpgradeScripts } from './upgrades.js'
import { buildVariableDefinitions, computeVariableValues, layerCount, VariablePublisher } from './variables.js'

export type ModuleSchema = {
	config: ModuleConfig
	secrets: undefined
	actions: ActionsSchema
	feedbacks: FeedbacksSchema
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
		this.config = normalizeConfig(config)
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

		this.setActionDefinitions(buildActions({ controller, log: (level, msg) => this.log(level, msg) }))
		this.setFeedbackDefinitions(buildFeedbacks(controller))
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
			if (change.source !== undefined || change.stack !== undefined) this.publisher?.request()
		})

		this.refreshStatus()
		controller.start()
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
