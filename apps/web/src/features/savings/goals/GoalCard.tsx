import { type FormEvent, useEffect, useRef, useState } from 'react'
import { ApiError, api, type Contribution, type Goal } from '../../../api/client'
import { useHousehold } from '../../../app/household-context'
import { Button, IconButton } from '../../../components/Button'
import { CategoryTile } from '../../../components/category/CategoryTile'
import { Icon } from '../../../components/icons/Icon'
import { Menu, type MenuItem } from '../../../components/Menu'
import { ProgressBar } from '../../../components/ProgressBar'
import { formatDate, formatMoney, formatMoneyRounded, monthLabel, parseAmountInput, toCents } from '../../../lib/format'
import { notifyUndoable } from '../../../lib/undo'
import { useLoad } from '../../../lib/useLoad'
import { goalStatus, reminderHref } from './status'

type Panel = 'aportar' | 'retirar' | 'editar' | 'historial' | null

/** La frase de cuándo se llega (OF-1813): con la aportación de ahora y, si va con retraso, lo que haría falta. */
function EtaSentence({ goal }: { goal: Goal }) {
  if (goal.months_to_go === 0) return <p className="goal-eta">Habéis llegado a la meta.</p>
  if (goal.on_track === false && !goal.needed_monthly)
    return <p className="goal-eta">La fecha límite ya ha llegado y aún faltan {formatMoneyRounded(goal.remaining)}.</p>
  const monthly = toCents(goal.monthly.amount) > 0n
  if (goal.on_track === false && goal.needed_monthly && goal.deadline)
    return (
      <p className="goal-eta">
        {monthly && goal.eta ? `Con ${formatMoneyRounded(goal.monthly)}/mes llegáis en ${monthLabel(goal.eta)}. ` : 'Sin aportación mensual no hay fecha. '}
        Para {monthLabel(goal.deadline)} necesitáis <strong>{formatMoneyRounded(goal.needed_monthly)}/mes</strong>.
      </p>
    )
  if (monthly && goal.eta)
    return (
      <p className="goal-eta">
        {formatMoneyRounded(goal.monthly)}/mes programados · lo alcanzáis en <strong>{monthLabel(goal.eta)}</strong>
      </p>
    )
  return <p className="goal-eta">Indica cuánto apartáis al mes para calcular la fecha.</p>
}

/** Aportar o retirar a mano en un objetivo sin hucha (OF-1206). */
function MoveMoney({ goal, sign, onDone, onClose }: { goal: Goal; sign: 1 | -1; onDone: () => void; onClose: () => void }) {
  const { me, notify } = useHousehold()
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => first.current?.focus(), [sign])
  const verb = sign === 1 ? 'Aportar' : 'Retirar'

  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = parseAmountInput(amount)
    if (value === null || toCents(value) === 0n) {
      notify('Escribe una cantidad mayor que cero, por ejemplo 150')
      return
    }
    try {
      const r = await api.addContribution(goal.id, sign === 1 ? value : `-${value}`, note)
      notifyUndoable(notify, me, sign === 1 ? 'Aportación anotada' : 'Retirada anotada', r.operation_id, onDone)
      onDone()
      onClose()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido anotar')
    }
  }

  return (
    <form className="goal-panel" aria-label={`${verb}: ${goal.name}`} onSubmit={(e) => void submit(e)}>
      <label className="field">
        <span>Cantidad</span>
        <input ref={first} aria-label={`Cantidad para ${goal.name}`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <label className="field">
        <span>Nota (opcional)</span>
        <input aria-label={`Nota para ${goal.name}`} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="goal-panel-actions">
        <Button variant="primary" size="sm" type="submit" aria-label={`${verb} ${sign === 1 ? 'a' : 'de'} ${goal.name}`}>
          {verb}
        </Button>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}

/** Lo anotado a mano en el objetivo, con borrar y deshacer (OF-1206). */
function History({ goal, onChanged }: { goal: Goal; onChanged: () => void }) {
  const { me, notify } = useHousehold()
  const list = useLoad<Contribution[]>(`contrib-${goal.id}`, (s) => api.goalContributions(goal.id, s))

  async function remove(c: Contribution) {
    try {
      const r = await api.deleteContribution(goal.id, c.id)
      notifyUndoable(notify, me, 'Aportación borrada', r.operation_id, () => {
        list.reload()
        onChanged()
      })
      list.reload()
      onChanged()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido borrar')
    }
  }

  if (!list.data) return null
  return (
    <ul className="plain goal-history" aria-label={`Aportaciones a ${goal.name}`}>
      {list.data.length === 0 && <li className="muted small">Aún no hay aportaciones anotadas.</li>}
      {list.data.slice(0, 10).map((c) => (
        <li key={c.id}>
          <span className="small muted">{formatDate(c.made_on)}</span>
          <span className="small">{c.note}</span>
          <span className={`num${c.amount.amount.startsWith('-') ? '' : ' pos'}`}>{formatMoney(c.amount, { signed: true })}</span>
          <IconButton icon="close" label={`Borrar la aportación de ${formatMoney(c.amount)}`} onClick={() => void remove(c)} />
        </li>
      ))}
    </ul>
  )
}

function EditGoal({ goal, onDone, onClose }: { goal: Goal; onDone: () => void; onClose: () => void }) {
  const { notify } = useHousehold()
  const [monthly, setMonthly] = useState(goal.monthly.amount)
  const [saved, setSaved] = useState(goal.saved.amount)
  const [priority, setPriority] = useState(String(goal.priority))

  async function save(e: FormEvent) {
    e.preventDefault()
    const m = parseAmountInput(monthly)
    const s = parseAmountInput(saved)
    if (m === null || (!goal.account_id && s === null)) {
      notify('Revisa las cantidades (por ejemplo 150 o 150,50)')
      return
    }
    const p = Number(priority)
    if (!Number.isInteger(p) || p < 1 || p > 99) {
      notify('La prioridad va de 1 a 99 (1 es la primera)')
      return
    }
    try {
      await api.updateGoal(goal.id, goal.account_id ? { monthly: m, priority: p } : { monthly: m, saved: s, priority: p })
      onClose()
      onDone()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido guardar')
    }
  }

  return (
    <form className="goal-panel" onSubmit={(e) => void save(e)} aria-label={`Editar ${goal.name}`}>
      <label className="field">
        <span>Al mes</span>
        <input value={monthly} onChange={(e) => setMonthly(e.target.value)} inputMode="decimal" />
      </label>
      {!goal.account_id && (
        <label className="field">
          <span>Ahorrado</span>
          <input value={saved} onChange={(e) => setSaved(e.target.value)} inputMode="decimal" />
        </label>
      )}
      <label className="field">
        <span>Prioridad (1 es la primera)</span>
        <input value={priority} onChange={(e) => setPriority(e.target.value)} inputMode="numeric" />
      </label>
      <div className="goal-panel-actions">
        <Button variant="primary" size="sm" type="submit">
          Guardar
        </Button>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}

/**
 * Tarjeta de un objetivo (OF-1813): ficha, estado, cifras, barra con la marca de dónde debería ir
 * hoy, la frase de cuándo se llega, una acción principal (Aportar) y el resto en un menú.
 */
export function GoalCard({ goal, onChanged }: { goal: Goal; onChanged: () => void }) {
  const { notify } = useHousehold()
  const [panel, setPanel] = useState<Panel>(null)
  const status = goalStatus(goal)
  const manual = !goal.account_id
  const late = goal.on_track === false && goal.needed_monthly !== null

  async function raiseMonthly() {
    if (!goal.needed_monthly) return
    try {
      await api.updateGoal(goal.id, { monthly: goal.needed_monthly.amount })
      notify(`Ahora apartáis ${formatMoneyRounded(goal.needed_monthly)}/mes para «${goal.name}»`)
      onChanged()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido guardar')
    }
  }

  async function remove() {
    if (!window.confirm(`¿Borrar el objetivo «${goal.name}»? Se borran también sus aportaciones anotadas.`)) return
    try {
      await api.deleteGoal(goal.id)
      onChanged()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido borrar')
    }
  }

  const items: MenuItem[] = [
    ...(manual ? [{ label: 'Retirar', icon: 'remove' as const, onSelect: () => setPanel('retirar') }] : []),
    ...(late && goal.needed_monthly
      ? [{ label: `Subir a ${formatMoneyRounded(goal.needed_monthly)}/mes`, icon: 'trending_up' as const, onSelect: () => void raiseMonthly() }]
      : []),
    { label: 'Editar', icon: 'edit', onSelect: () => setPanel('editar') },
    ...(manual ? [{ label: 'Historial', icon: 'history' as const, onSelect: () => setPanel(panel === 'historial' ? null : 'historial') }] : []),
    ...(toCents(goal.monthly.amount) > 0n
      ? [{ label: 'Programar la aportación mensual', icon: 'event_repeat' as const, onSelect: () => (window.location.hash = reminderHref(goal)) }]
      : []),
    { label: 'Borrar', icon: 'delete', danger: true, onSelect: () => void remove() },
  ]

  return (
    <article className="card goal-card" aria-label={goal.name}>
      <div className="goal-head">
        <div className="goal-title">
          <h2>
            <CategoryTile icon={goal.icon} tone={status.tone === 'warn' ? 'orange' : 'teal'} size={40} /> {goal.name}
          </h2>
          <span className={`status-chip ${status.tone}`}>
            <Icon name={status.icon} size={18} filled /> {status.label}
          </span>
        </div>
        <Menu label={`Más acciones de ${goal.name}`} items={items} />
      </div>
      <div className="goal-figures num">
        <span className="goal-saved">{formatMoneyRounded(goal.saved)}</span>
        <span className="muted">de {formatMoneyRounded(goal.target)}</span>
        <span className="goal-pct">{goal.progress} %</span>
      </div>
      <ProgressBar
        value={Math.min(goal.progress, 100)}
        label={`Progreso de ${goal.name}`}
        valueText={`${goal.progress} % de la meta`}
        target={goal.expected_progress ?? undefined}
        targetLabel="Donde debería ir hoy"
        tone={status.tone === 'warn' ? 'warn' : 'accent'}
      />
      <EtaSentence goal={goal} />
      {goal.account_id && <p className="small muted">Lo ahorrado es el saldo de la hucha vinculada.</p>}
      {manual && (
        <div className="goal-actions">
          <Button variant="primary" size="sm" icon="add" aria-expanded={panel === 'aportar'} onClick={() => setPanel(panel === 'aportar' ? null : 'aportar')}>
            Aportar
          </Button>
        </div>
      )}
      {(panel === 'aportar' || panel === 'retirar') && (
        <MoveMoney key={panel} goal={goal} sign={panel === 'aportar' ? 1 : -1} onDone={onChanged} onClose={() => setPanel(null)} />
      )}
      {panel === 'editar' && <EditGoal goal={goal} onDone={onChanged} onClose={() => setPanel(null)} />}
      {panel === 'historial' && <History goal={goal} onChanged={onChanged} />}
    </article>
  )
}
