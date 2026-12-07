import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { ApiError, api, type Account, type CategorizeResult, type Operation, type Transaction, type TransactionKind } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { CategoryTile } from '../../components/category/CategoryTile'
import { Icon } from '../../components/icons/Icon'
import { ErrorState, Loading } from '../../components/LoadState'
import { formatDate, formatMoney, toCents } from '../../lib/format'
import { useLoad } from '../../lib/useLoad'
import { Attachments } from './Attachments'
import { CategorySuggestion } from './CategorySuggestion'
import { kindLabel, transactionTile } from './labels'
import { SplitEditor } from './SplitEditor'
import { CategorySelect } from './TransactionRows'
import { TransferLink } from './TransferLink'

const KINDS: { value: TransactionKind; label: string }[] = [
  { value: 'expense', label: 'Gasto' },
  { value: 'income', label: 'Ingreso' },
  { value: 'contribution', label: 'Aportación' },
  { value: 'savings_transfer', label: 'Hucha' },
  { value: 'internal_transfer', label: 'Entre cuentas' },
]

/** De dónde vino el movimiento: un extracto, la conexión con el banco o a mano. */
function origin(source: string): string {
  if (source === 'manual') return 'Añadido a mano'
  if (source.startsWith('import:')) return `Extracto ${source.slice('import:'.length)}`
  if (source.startsWith('bank')) return 'Conexión con el banco'
  return source
}

/** «Domingo, 5 de octubre». */
function longDate(iso: string): string {
  const text = new Date(iso).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

type Props = {
  t: Transaction
  /** Cambia cuando el movimiento se ha corregido o deshecho, para recargar el historial. */
  version: number
  accounts: Account[]
  /** Si el panel tapa la lista (móvil): es un diálogo. */
  modal: boolean
  locked: boolean
  onCategory: (t: Transaction, categoryId: string | null, learn: boolean) => void
  onSaved: (result: CategorizeResult) => void
  onClose: () => void
  /** Solo en los movimientos añadidos a mano (OF-705). */
  onDelete?: () => void
  /** Tras guardar las etiquetas, con la operación para «Deshacer» (OF-1002). */
  onTagsSaved: (operationId: string | null) => void
  /** Tras dividir o deshacer la división (OF-1003), enlazar un traspaso (OF-1004), marcar como
   * revisado (OF-1006) o cambiar un adjunto (OF-1007), con la operación para «Deshacer». */
  onChanged: (message: string, operationId: string | null) => void
}

/**
 * Panel de detalle de un movimiento (OF-1809, antes OF-701): la categoría con su sugerencia
 * (OF-1821) y «Aplicar siempre», los datos del banco, tipo, persona y nota, etiquetas, división,
 * traspaso, adjuntos, revisado y el historial. Al abrirse recibe el foco; Escape o «Cerrar» lo cierran.
 */
export function TransactionDetail({ t, version, accounts, modal, locked, onCategory, onSaved, onClose, onDelete, onTagsSaved, onChanged }: Props) {
  const { me, notify, categoryById } = useHousehold()
  const [kind, setKind] = useState<TransactionKind>(t.kind)
  const [memberId, setMemberId] = useState(t.member_id ?? me.user.id)
  const [note, setNote] = useState(t.note)
  const [saving, setSaving] = useState(false)
  const [tagText, setTagText] = useState(t.tags.join(', '))
  const [tagError, setTagError] = useState<string | null>(null)
  const [learn, setLearn] = useState(true)
  const [showHistory, setShowHistory] = useState(false)
  const history = useLoad<Operation[] | null>(`${t.id}|${version}|${showHistory}`, (s) =>
    showHistory ? api.transactionHistory(t.id, s) : Promise.resolve(null),
  )
  const heading = useRef<HTMLHeadingElement>(null)
  const memberName = (id: string) => me.members.find((m) => m.id === id)?.display_name ?? 'Alguien'
  const account = accounts.find((a) => a.id === t.account_id)
  const tile = transactionTile(t, categoryById)
  const label = kindLabel(t, me, categoryById)

  // El foco pasa al panel al abrir otro movimiento, no al guardar en este.
  useEffect(() => {
    heading.current?.focus()
  }, [t.id])

  const changed = kind !== t.kind || (kind === 'contribution' && memberId !== t.member_id) || note.trim() !== t.note
  const newTags = tagText
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
  const tagsChanged = newTags.join('|') !== t.tags.join('|')

  async function saveTags(e: FormEvent) {
    e.preventDefault()
    if (!tagsChanged) return
    setSaving(true)
    setTagError(null)
    try {
      const r = await api.setTags(t.id, newTags)
      onTagsSaved(r.operation_id)
    } catch (err) {
      setTagError(err instanceof ApiError ? err.message : 'No se han podido guardar las etiquetas')
    } finally {
      setSaving(false)
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!changed) return
    setSaving(true)
    try {
      const patch: Parameters<typeof api.editTransaction>[1] = { note: note.trim() }
      if (kind !== t.kind || kind === 'contribution') patch.kind = kind
      if (kind === 'contribution') patch.member_id = memberId
      onSaved(await api.editTransaction(t.id, patch))
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido guardar')
    } finally {
      setSaving(false)
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault()
      onClose()
    }
  }

  const whose =
    !account || account.kind !== 'personal'
      ? 'Hogar (compartido)'
      : account.owner_id === me.user.id
        ? 'Solo tú'
        : `Personal de ${memberName(account.owner_id ?? '')}`

  return (
    <aside
      id="tx-panel"
      className="card tx-panel"
      aria-labelledby="tx-panel-title"
      role={modal ? 'dialog' : undefined}
      aria-modal={modal || undefined}
      onKeyDown={onKeyDown}
    >
      <div className="tx-panel-head">
        <span className="muted small">
          {longDate(t.booked_at)}
          {account && ` · ${account.name}`}
        </span>
        <button type="button" className="icon-btn" aria-label="Cerrar detalle" title="Cerrar detalle" onClick={onClose}>
          <Icon name="close" size={20} />
        </button>
      </div>
      <h2 id="tx-panel-title" className="tx-panel-title" tabIndex={-1} ref={heading}>
        <CategoryTile icon={tile.icon} tone={tile.tone} size={40} />
        {t.merchant || t.description}
      </h2>
      <p className={`tx-panel-amount num${toCents(t.amount.amount) > 0n ? ' pos' : ''}`}>{formatMoney(t.amount, { signed: true })}</p>

      {t.kind === 'expense' ? (
        <div className="tx-panel-category">
          <label className="small strong" htmlFor={`tx-cat-${t.id}`}>
            Categoría
          </label>
          <CategorySelect t={t} id={`tx-cat-${t.id}`} label={null} disabled={locked} onChange={(id) => onCategory(t, id, learn)} />
          {!t.category_id && t.parts.length === 0 && !locked && (
            <CategorySuggestion t={t} selectId={`tx-cat-${t.id}`} onUse={(id) => onCategory(t, id, learn)} />
          )}
          <label className="learn small">
            <input type="checkbox" checked={learn} onChange={(e) => setLearn(e.target.checked)} />
            <span>
              Aplicar siempre a <strong>{t.merchant || t.description}</strong>
              <br />
              <span className="muted">Crea una regla para lo que ya hay y las próximas importaciones</span>
            </span>
          </label>
        </div>
      ) : (
        <p className="small">
          <span className="muted">Tipo:</span> {label.text}
        </p>
      )}

      <dl className="tx-facts">
        <dt>Concepto del banco</dt>
        <dd>{t.description}</dd>
        <dt>Origen</dt>
        <dd>{origin(t.source)}</dd>
        <dt>Cuenta para</dt>
        <dd>{whose}</dd>
        {t.kind === 'contribution' && t.member_id && (
          <>
            <dt>Persona</dt>
            <dd>{memberName(t.member_id)}</dd>
          </>
        )}
        {t.value_date !== t.booked_at.slice(0, 10) && (
          <>
            <dt>Fecha valor</dt>
            <dd>{formatDate(t.value_date)}</dd>
          </>
        )}
      </dl>

      <form className="tx-panel-form" onSubmit={(e) => void save(e)}>
        <label className="small">
          Tipo
          <select className="field" value={kind} onChange={(e) => setKind(e.target.value as TransactionKind)}>
            {KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        {kind === 'contribution' && (
          <label className="small">
            De
            <select className="field" value={memberId} onChange={(e) => setMemberId(e.target.value)}>
              {me.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.display_name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="small">
          Nota
          <textarea className="field" rows={note.includes('\n') || note.length > 60 ? 4 : 2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="row-actions">
          <button className="btn primary small" type="submit" disabled={!changed || saving}>
            Guardar
          </button>
          {onDelete && (
            <button className="btn small danger" type="button" onClick={onDelete}>
              Borrar
            </button>
          )}
        </div>
      </form>

      <form className="tx-panel-form" onSubmit={(e) => void saveTags(e)} aria-label="Etiquetas">
        <label className="small">
          Etiquetas (separadas por comas)
          <input
            className="field"
            value={tagText}
            maxLength={440}
            placeholder="viaje, regalos"
            onChange={(e) => {
              setTagText(e.target.value)
              setTagError(null)
            }}
            aria-invalid={tagError ? true : undefined}
            aria-describedby={tagError ? `tags-error-${t.id}` : undefined}
          />
        </label>
        {tagError && (
          <p id={`tags-error-${t.id}`} className="error small" role="alert">
            {tagError}
          </p>
        )}
        <div className="row-actions">
          <button className="btn small" type="submit" disabled={!tagsChanged || saving}>
            Guardar etiquetas
          </button>
        </div>
      </form>

      {t.kind === 'expense' && <SplitEditor t={t} onChanged={onChanged} />}
      <TransferLink t={t} accountName={(id) => accounts.find((a) => a.id === id)?.name ?? ''} onChanged={onChanged} />
      <Attachments transactionId={t.id} onChanged={onChanged} />
      <label className="small">
        <input
          type="checkbox"
          checked={t.reviewed}
          onChange={(e) => {
            const reviewed = e.target.checked
            api.reviewTransactions([t.id], reviewed).then(
              (r) => onChanged(reviewed ? 'Marcado como revisado' : 'Marca de revisado quitada', r.operation_id),
              (err: unknown) => notify(err instanceof ApiError ? err.message : 'No se ha podido marcar'),
            )
          }}
        />{' '}
        Revisado con el banco
      </label>
      <p className="small muted">
        {onDelete ? 'Añadido a mano: puedes borrarlo y deshacerlo después.' : 'El importe, la fecha y el concepto vienen del banco y no se cambian.'}
      </p>

      <button type="button" className="linkish small history-toggle" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
        <Icon name="history" size={16} /> {showHistory ? 'Ocultar historial de cambios' : 'Ver historial de cambios'}
      </button>
      {showHistory && (
        <>
          {history.error && <ErrorState message={history.error} onRetry={history.reload} />}
          {!history.data && !history.error && <Loading />}
          {history.data && history.data.length === 0 && <p className="small muted">Sin correcciones.</p>}
          {history.data && history.data.length > 0 && (
            <ul className="plain history" aria-label="Historial de correcciones">
              {history.data.map((o) => (
                <li key={o.id} className={o.undone ? 'undone' : ''}>
                  <strong>{o.actor_id === me.user.id ? 'Tú' : memberName(o.actor_id)}</strong> · {formatDate(o.created_at)} · {o.summary}
                  {o.undone && ' (deshecho)'}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </aside>
  )
}

