import { useEffect, useState } from 'react'
import { ApiError, api, type Account, type BankConnection } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { Button } from '../../components/Button'
import { CategoryTile } from '../../components/category/CategoryTile'
import { Icon } from '../../components/icons/Icon'
import { syncMessage } from '../settings/bankSync'

const when = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/**
 * Bancos conectados (OF-1401) desde Importar (OF-1815): las cuentas que llegan solas se traen con
 * «Sincronizar ahora» en vez de subir un extracto. Sin conexiones activas no se dibuja nada.
 */
export function BankSyncCard({ accounts, onSynced }: { accounts: Account[]; onSynced: () => void }) {
  const { notify } = useHousehold()
  const [connections, setConnections] = useState<BankConnection[]>([])
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    api.bank(controller.signal).then(
      (b) => setConnections(b.configured ? b.connections.filter((c) => c.status === 'active' && c.links.some((l) => l.account_id)) : []),
      () => undefined, // la conexión con el banco es opcional: sin ella, solo extractos
    )
    return () => controller.abort()
  }, [])

  if (connections.length === 0) return null

  async function sync(c: BankConnection) {
    setBusy(c.id)
    try {
      const result = await api.syncBank(c.id)
      setConnections((list) => list.map((x) => (x.id === c.id ? result.connection : x)))
      notify(syncMessage(result))
      onSynced()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido sincronizar')
    } finally {
      setBusy(null)
    }
  }

  const name = (id: string | null) => accounts.find((a) => a.id === id)?.name
  return (
    <section className="card" aria-labelledby="bank-sync-title">
      <div className="card-head">
        <h2 id="bank-sync-title">
          <Icon name="sync" className="accent" /> Bancos conectados
        </h2>
      </div>
      <ul className="plain import-banks">
        {connections.map((c) => (
          <li key={c.id}>
            <CategoryTile icon="account_balance" tone="slate" size={32} />
            <span className="import-bank-text">
              <strong>{c.aspsp}</strong>
              <span className="muted small">
                {c.links.map((l) => name(l.account_id)).filter(Boolean).join(', ')} ·{' '}
                {c.last_sync_at ? `última vez ${when(c.last_sync_at)}` : 'aún sin sincronizar'}
              </span>
            </span>
            <Button
              size="sm"
              icon="sync"
              disabled={busy !== null}
              aria-label={`Sincronizar ahora ${c.aspsp}`}
              onClick={() => void sync(c)}
            >
              {busy === c.id ? 'Sincronizando…' : 'Sincronizar ahora'}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
