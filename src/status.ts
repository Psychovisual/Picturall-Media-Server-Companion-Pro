import { InstanceStatus } from '@companion-module/base'
import { ROLE_LABEL } from './connection.js'
import { ROLES, type DualController } from './controller.js'

/** Work out the Companion status line from both connections. */
export function computeStatus(controller: DualController): { status: InstanceStatus; message: string | null } {
	const configured = ROLES.filter((r) => controller.isConfigured(r))
	if (!configured.includes('main')) return { status: InstanceStatus.BadConfig, message: 'Set the Main server IP' }
	const ready = configured.filter((r) => controller.connections[r].state === 'ready')
	const down = configured.filter((r) => controller.connections[r].state !== 'ready')
	if (!down.length)
		return { status: InstanceStatus.Ok, message: configured.length === 2 ? 'Main + Backup' : 'Main only' }
	if (ready.length)
		return { status: InstanceStatus.UnknownWarning, message: `${down.map((r) => ROLE_LABEL[r]).join(' and ')} offline` }
	const trying = configured.some((r) => ['connecting', 'starting'].includes(controller.connections[r].state))
	return trying
		? { status: InstanceStatus.Connecting, message: null }
		: {
				status: InstanceStatus.ConnectionFailure,
				message: `${configured.map((r) => ROLE_LABEL[r]).join(' and ')} offline`,
			}
}
