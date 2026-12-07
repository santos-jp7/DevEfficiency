import { runBitdefenderAlerts } from '../utils/bitdefender/alerts'
import { syncGravityZone } from '../utils/bitdefender/gravityzone'
import { discoverCompanies } from '../utils/bitdefender/companies'
import { bitdefenderSettings } from '../utils/bitdefender/settings'
import { getConfig, nowInBusinessTimezone, setConfig } from '../utils/payablesAlert'

// A cada hora: (1) sincroniza o GravityZone uma vez por dia, se ligado; (2) roda os alertas de vencimento
// (idempotentes, um por marco). Com o módulo desligado não faz nada.
export default new (class bitdefenderWorker {
    private running = false

    public setup(): void {
        setTimeout(() => this.loop(), 60 * 1000)
        setInterval(() => this.loop(), 60 * 60 * 1000)
    }

    private async loop(): Promise<void> {
        if (this.running) return
        this.running = true
        try {
            const settings = await bitdefenderSettings()
            if (!settings.enabled) return

            const { date, hour } = nowInBusinessTimezone()
            if (hour < Number(process.env.BITDEFENDER_ALERT_HOUR ?? 7)) return

            if (settings.gravityzone.sync_enabled && settings.gravityzone.has_api_key && (await getConfig('gravityzone_last_sync')) !== date) {
                const found = await discoverCompanies().catch((err) => (console.error('[bitdefender] falha ao buscar empresas', err), null))
                if (found) console.log(`[bitdefender] GravityZone: ${found.found} empresa(s), ${found.created} nova(s), ${found.linked} vínculo(s) sugerido(s)`)
                const sync = await syncGravityZone()
                console.log(`[bitdefender] GravityZone: ${sync.synced} licença(s) sincronizada(s), ${sync.errors.length} erro(s)`)
                await setConfig('gravityzone_last_sync', date)
            }

            const result = await runBitdefenderAlerts()
            if (result.alerts || result.expired)
                console.log(`[bitdefender] ${result.alerts} alerta(s), ${result.tickets} chamado(s) novo(s), ${result.expired} expirada(s)`)
        } catch (err) {
            console.error('[bitdefender] falha na rotina de alertas', err)
        } finally {
            this.running = false
        }
    }
})()
