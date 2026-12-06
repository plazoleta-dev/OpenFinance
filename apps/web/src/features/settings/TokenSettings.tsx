import { useEffect, useState } from 'react'
import { ApiError, api, type ApiToken, type Integrations, type TokenInput } from '../../api/client'
import { useHousehold } from '../../app/household-context'

const SCOPES: { id: TokenInput['scope']; label: string }[] = [
  { id: 'read', label: 'Solo leer' },
  { id: 'write', label: 'Leer y escribir (lo que permita tu rol)' },
]
const DAYS: TokenInput['expires_in_days'][] = [30, 90, 365]

function dateLabel(iso: string) {
  return new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })
}

/** Tokens personales para usar la API desde scripts y otras aplicaciones (ADR-0027, OF-1701). */
export function TokenSettings() {
  const { notify } = useHousehold()
  const [tokens, setTokens] = useState<ApiToken[] | null>(null)
  const [name, setName] = useState('')
  const [scope, setScope] = useState<TokenInput['scope']>('read')
  const [days, setDays] = useState<TokenInput['expires_in_days']>(90)
  const [value, setValue] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [integrations, setIntegrations] = useState<Integrations | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    // Es un complemento de Ajustes: si falla, el resto sigue funcionando.
    api.tokens(controller.signal).then(setTokens, () => undefined)
    api.integrations(controller.signal).then(setIntegrations, () => undefined)
    return () => controller.abort()
  }, [])

  if (!tokens) return null

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true)
    try {
      await action()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : failure)
    } finally {
      setBusy(false)
    }
  }

  const create = () =>
    run(async () => {
      const created = await api.createToken({ name, scope, expires_in_days: days })
      setValue(created.value)
      setName('')
      setTokens(await api.tokens())
    }, 'No se ha podido crear el token')

  const revoke = (t: ApiToken) =>
    run(async () => {
      await api.revokeToken(t.id)
      setTokens((all) => (all ?? []).filter((x) => x.id !== t.id))
      notify(`Token «${t.name}» revocado`)
    }, 'No se ha podido revocar el token')

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value ?? '')
      notify('Token copiado')
    } catch {
      notify('Copia el token a mano: el navegador no lo ha permitido')
    }
  }

  return (
    <section className="card stack" aria-label="Tokens de la API">
      <h2>Tokens de la API</h2>
      <p className="small muted">
        Para usar OpenFinance desde un script u otra aplicación. Un token actúa como tú: ve lo que tú ves y nunca puede
        más que tu rol. No sirve para cambiar la contraseña, gestionar personas, conectar el banco ni exportar.
      </p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void create()
        }}
      >
        <label className="field">
          <span>Para qué es</span>
          <input value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} placeholder="Hoja de cálculo" />
        </label>
        <label className="field">
          <span>Qué podrá hacer</span>
          <select value={scope} onChange={(e) => setScope(e.target.value as TokenInput['scope'])}>
            {SCOPES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Caduca en</span>
          <select value={days} onChange={(e) => setDays(Number(e.target.value) as TokenInput['expires_in_days'])}>
            {DAYS.map((d) => (
              <option key={d} value={d}>
                {d} días
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn" disabled={busy || !name.trim()}>
          Crear token
        </button>
      </form>
      {value && (
        <div className="stack" role="status">
          <p className="small">
            Guárdalo ahora: <strong>solo se enseña esta vez</strong>. Se envía en la cabecera{' '}
            <code>Authorization: Bearer …</code>.
          </p>
          <input readOnly value={value} aria-label="Token nuevo" onFocus={(e) => e.currentTarget.select()} />
          <button type="button" className="btn small" onClick={() => void copy()}>
            Copiar token
          </button>
        </div>
      )}
      {integrations && <McpHelp integrations={integrations} />}
      {tokens.length > 0 && (
        <ul className="plain" aria-label="Tus tokens">
          {tokens.map((t) => (
            <li key={t.id}>
              <strong>{t.name}</strong> · {t.scope === 'read' ? 'solo leer' : 'leer y escribir'} ·{' '}
              {t.expired ? 'caducado' : `caduca el ${dateLabel(t.expires_at)}`} ·{' '}
              {t.last_used_at ? `usado el ${dateLabel(t.last_used_at)}` : 'sin usar'}{' '}
              <button type="button" className="btn small" disabled={busy} onClick={() => void revoke(t)}>
                Revocar «{t.name}»
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Cómo conectar Claude Desktop, Claude Code u otro cliente MCP (ADR-0027, OF-1703). */
function McpHelp({ integrations }: { integrations: Integrations }) {
  const url = `${window.location.origin}${integrations.mcp_path}`
  return (
    <div className="stack" aria-label="Servidor MCP">
      <h3>Asistentes de IA (MCP)</h3>
      {integrations.mcp_enabled ? (
        <>
          <p className="small">
            Conecta un cliente MCP a <code>{url}</code> con un token de <strong>solo leer</strong>. Podrá consultar tus
            cuentas, movimientos e informes, nunca cambiar nada. Lo que le preguntes pasa por ese cliente y su proveedor.
          </p>
          <pre className="small">
            claude mcp add --transport http openfinance {url} --header "Authorization: Bearer of_…"
          </pre>
        </>
      ) : (
        <p className="small muted">
          Apagado en esta instalación. Quien la administra lo enciende con <code>OPENFINANCE_MCP_ENABLED=true</code>.
        </p>
      )}
    </div>
  )
}
