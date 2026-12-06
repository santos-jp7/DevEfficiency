import { getConfigValue } from '../clientMail'
import { parseAlertDays } from './schedule'

export class BitdefenderError extends Error {}

// O módulo só existe para quem ligar bitdefender_enabled = true (padrão: desligado).
export async function isBitdefenderEnabled(): Promise<boolean> {
    return (await getConfigValue('bitdefender_enabled', 'false')).toLowerCase() === 'true'
}

export async function bitdefenderSettings() {
    return {
        enabled: await isBitdefenderEnabled(),
        alert_days: parseAlertDays(await getConfigValue('bitdefender_alert_days', '')),
        alert_email: await getConfigValue(
            'bitdefender_alert_email',
            await getConfigValue('tickets_notify_email', await getConfigValue('payables_alert_email', '')),
        ),
        alert_ticket: (await getConfigValue('bitdefender_alert_ticket', 'true')).toLowerCase() !== 'false',
        gravityzone: {
            api_url: await getConfigValue('gravityzone_api_url', 'https://cloud.gravityzone.bitdefender.com/api'),
            sync_enabled: (await getConfigValue('gravityzone_sync_enabled', 'false')).toLowerCase() === 'true',
            has_api_key: !!process.env.GRAVITYZONE_API_KEY,
        },
    }
}
