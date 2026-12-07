import { type FormEvent, useEffect, useState } from 'react'
import { ApiError, api, type AccountForecast, type ForecastView, type ScheduleItem, type ScheduledPaymentInput } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { setHashParams, useHashParam } from '../../app/router'
import { Button, IconButton } from '../../components/Button'
import { Icon } from '../../components/icons/Icon'
import { ErrorState, Loading } from '../../components/LoadState'
import { PageHeader } from '../../components/PageHeader'
import { formatDate, formatMoney, monthLabel } from '../../lib/format'
import { notifyUndoable } from '../../lib/undo'
import { useLoad } from '../../lib/useLoad'

const FREQUENCIES = { monthly: 'Cada mes', weekly: 'Cada semana', yearly: 'Cada año', once: 'Una vez' } as const
const UNITS = { monthly: 'meses', weekly: 'semanas', yearly: 'años', once: '' } as const
const STATUS = { paid: 'Cobrado', pending: 'Pendiente', late: 'Atrasado' } as const
const HORIZON_DAYS = 90

type Draft = {
  name: string
  income: boolean
  amount: string
  account_id: string
  frequency: keyof typeof FREQUENCIES
  interval: string
  first_due: string
  ends_on: string
  category_id: string
  merchant: string
  variable: boolean
  active: boolean
}

const today = () => new Date().toISOString().slice(0, 10)

const blank = (account_id = ''): Draft => ({
  name: '',
  income: false,
  amount: '',
  account_id,
  frequency: 'monthly',
  interval: '1',
  first_due: today(),
  ends_on: '',
  category_id: '',
  merchant: '',
  variable: false,
  active: true,
})

function toInput(d: Draft): ScheduledPaymentInput {
  const amount = d.amount.trim().replace(/^[-+]/, '')
  return {
    name: d.name,
    amount: d.income ? amount : `-${amount}`,
    account_id: d.account_id,
    frequency: d.frequency,
    interval: d.frequency === 'once' ? 1 : Number(d.interval) || 1,
    first_due: d.first_due,
    ends_on: d.ends_on || null,
    category_id: !d.income && d.category_id ? d.category_id : null,
    merchant: d.merchant,
    variable: d.variable,
    active: d.active,
  }
}

function describe(p: ScheduleItem['payment']): string {
  if (p.frequency === 'once') return 'Una vez'
  return p.interval === 1 ? FREQUENCIES[p.frequency] : `Cada ${p.interval} ${UNITS[p.frequency]}`
}

/** Qué saldo previsto hay: el total de cada moneda y, si alguna cuenta se queda en negativo, cuándo. */
function Forecast({ view }: { view: ForecastView }) {
  const warnings = view.accounts.filter((a) => a.first_negative)
  const describe = (f: AccountForecast) => {
    const lowest = f.lowest
    return f.points.length > 1
      ? `Dentro de ${HORIZON_DAYS} días: ${formatMoney(f.end)} · mínimo ${formatMoney(lowest.balance)} el ${formatDate(lowest.day)}`
      : `Sin pagos programados: ${formatMoney(f.end)}`
  }
  return (
    <section className="card" aria-label="Previsión de saldo">
      <div className="card-head">
        <h2>Previsión de saldo</h2>
        <span className="small muted">Próximos {HORIZON_DAYS} días</span>
      </div>
      <div className="forecast-totals">
        {view.totals.map((t) => (
          <div key={t.currency} className="forecast-total">
            <span className="small muted">Total en {t.currency}</span>
            <span className="forecast-value num">{formatMoney(t.end)}</span>
            <span className="small muted">
              hoy {formatMoney(t.start)} · {describe(t)}
            </span>
          </div>
        ))}
      </div>
      {warnings.length > 0 && (
        <ul className="plain forecast-warnings" aria-label="Avisos de saldo negativo">
          {warnings.map((a) => (
            <li key={a.account_id} className="quiet-bar warn" role="alert">
              <Icon name="error" /> {a.name}: el saldo queda en negativo el {formatDate(String(a.first_negative))} ({formatMoney(a.lowest.balance)} como
              mínimo)
            </li>
          ))}
        </ul>
      )}
      <ul className="plain forecast-accounts small" aria-label="Previsión por cuenta">
        {view.accounts.map((a) => (
          <li key={a.account_id}>
            <strong>{a.name}</strong>
            <span className="muted">
              hoy {formatMoney(a.start)} · {describe(a)}
            </span>
          </li>
        ))}
      </ul>
      <p className="small muted">
        Solo suma lo que aún está pendiente: lo atrasado no se cuenta porque puede que no llegue, y lo ya cobrado ya está en el saldo.
        Las tarjetas y los préstamos no entran.
      </p>
    </section>
  )
}

/**
 * Calendario de los próximos días (OF-1813): cada fecha pendiente o atrasada de todos los pagos,
 * en orden y agrupada por mes.
 */
function Calendar({ items }: { items: ScheduleItem[] }) {
  const dates = items
    .flatMap((item) => item.occurrences.filter((o) => o.status !== 'paid').map((o) => ({ ...o, name: item.payment.name, id: item.payment.id })))
    .sort((a, b) => a.due.localeCompare(b.due))
  const months: { month: string; rows: typeof dates }[] = []
  for (const d of dates) {
    const m = d.due.slice(0, 7)
    const last = months.at(-1)
    if (last?.month === m) last.rows.push(d)
    else months.push({ month: m, rows: [d] })
  }
  return (
    <section className="card" aria-labelledby="calendar-title">
      <div className="card-head">
        <h2 id="calendar-title">
          <Icon name="calendar_month" className="accent" /> Calendario
        </h2>
        <span className="small muted">Próximos {HORIZON_DAYS} días</span>
      </div>
      {dates.length === 0 && <p className="muted">No hay nada pendiente en los próximos {HORIZON_DAYS} días.</p>}
      {months.map((m) => (
        <div key={m.month} className="calendar-month">
          <h3>{monthLabel(m.month)}</h3>
          <ul className="plain calendar-list" aria-label={`Fechas de ${monthLabel(m.month)}`}>
            {m.rows.map((d) => (
              <li key={`${d.id}-${d.due}`}>
                <span className="calendar-day num">
                  <strong>{Number(d.due.slice(8, 10))}</strong>
                  <span className="small muted">{weekday(d.due)}</span>
                </span>
                <span>{d.name}</span>
                <span className={`status-chip ${d.status === 'late' ? 'warn' : 'neutral'}`}>{STATUS[d.status]}</span>
                <span className={`num${d.amount.amount.startsWith('-') ? '' : ' pos'}`}>{formatMoney(d.amount, { signed: true })}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

const weekday = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '')
}

/** Pagos programados (ADR-0021, OF-1201): lo que sabéis que va a llegar, con su estado. */
export function SchedulePage() {
  const { me, categories, notify } = useHousehold()
  const schedule = useLoad<ScheduleItem[]>('schedule', (s) => api.schedule(HORIZON_DAYS, s))
  const forecast = useLoad<ForecastView>('forecast', (s) => api.forecast(HORIZON_DAYS, s))
  const accounts = useLoad('schedule-accounts', (s) => api.accounts(s))
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [draft, setDraft] = useState<Draft>(blank)
  const [error, setError] = useState<string | null>(null)

  // Un cargo detectado en «Ahorrar» trae su nombre, importe y fecha en la URL (OF-1201).
  const [preName] = useHashParam('nombre')
  const [preAmount] = useHashParam('importe')
  const [preDate] = useHashParam('fecha')
  const [preCategory] = useHashParam('categoria')
  const firstAccount = accounts.data?.[0]?.id
  const [prefilled, setPrefilled] = useState<string | null>(null)
  const prefillKey = preName ? [preName, preAmount, preDate, preCategory].join('|') : null
  if (prefillKey && firstAccount && prefillKey !== prefilled) {
    setPrefilled(prefillKey)
    setEditing('new')
    setDraft({
      ...blank(firstAccount),
      name: String(preName).slice(0, 60),
      income: !(preAmount ?? '').startsWith('-'),
      amount: (preAmount ?? '').replace(/^-/, ''),
      first_due: /^\d{4}-\d{2}-\d{2}$/.test(preDate ?? '') ? String(preDate) : today(),
      category_id: preCategory ?? '',
    })
  }
  useEffect(() => {
    if (prefilled) setHashParams({ nombre: null, importe: null, fecha: null, categoria: null })
  }, [prefilled])

  const reloadAll = () => {
    schedule.reload()
    forecast.reload()
  }

  const accountName = new Map((accounts.data ?? []).map((a) => [a.id, a.name]))
  const categoryName = new Map(categories.map((c) => [c.id, c.name]))

  function open(item?: ScheduleItem) {
    setError(null)
    if (!item) {
      setEditing('new')
      setDraft(blank(accounts.data?.[0]?.id ?? ''))
      return
    }
    const p = item.payment
    setEditing(p.id)
    setDraft({
      name: p.name,
      income: !p.amount.amount.startsWith('-'),
      amount: p.amount.amount.replace(/^-/, ''),
      account_id: p.account_id,
      frequency: p.frequency,
      interval: String(p.interval),
      first_due: p.first_due,
      ends_on: p.ends_on ?? '',
      category_id: p.category_id ?? '',
      merchant: p.merchant,
      variable: p.variable,
      active: p.active,
    })
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const input = toInput(draft)
    try {
      const r = editing === 'new' ? await api.createScheduledPayment(input) : await api.updateScheduledPayment(String(editing), input)
      setEditing(null)
      notifyUndoable(notify, me, `Pago «${r.payment.name}» guardado`, r.operation_id, reloadAll)
      reloadAll()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se ha podido guardar el pago')
    }
  }

  async function remove(item: ScheduleItem) {
    try {
      const r = await api.deleteScheduledPayment(item.payment.id)
      notifyUndoable(notify, me, `Pago «${item.payment.name}» borrado`, r.operation_id, reloadAll)
      reloadAll()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se ha podido borrar el pago')
    }
  }

  const items = schedule.data
  return (
    <section className="savings" aria-label="Pagos programados">
      <PageHeader eyebrow="Fechas esperadas, no movimientos" title="Pagos programados">
        <Button variant="primary" icon="add" disabled={!accounts.data?.length || editing !== null} onClick={() => open()}>
          Nuevo pago programado
        </Button>
      </PageHeader>
      <p className="small muted page-intro">
        Lo que sabéis que va a llegar: el alquiler, un seguro anual, la nómina. No se apunta nada hasta que el banco lo cobre y lo
        importéis. Cuando llega un cobro parecido (misma cuenta, importe similar, en una semana), la fecha se da por cumplida.
      </p>
      {error && editing === null && <p className="error small" role="alert">{error}</p>}
      <div className="savings-pair">
        {items && <Calendar items={items} />}
        {forecast.data && <Forecast view={forecast.data} />}
      </div>
      {schedule.error && <ErrorState message={schedule.error} onRetry={schedule.reload} />}
      {!items && !schedule.error && <Loading />}
      {items && items.length === 0 && editing === null && <p className="muted">Todavía no hay pagos programados.</p>}
      {items && items.length > 0 && (
        <section className="card" aria-labelledby="payments-title">
          <h2 id="payments-title">Tus pagos</h2>
          <ul className="plain payment-list" aria-label="Tus pagos programados">
            {items.map((item) => {
              const p = item.payment
              const shown = item.occurrences.filter((o) => o.status !== 'paid').slice(0, 3)
              return (
                <li key={p.id}>
                  <span className="payment-main">
                    <strong>
                      {p.name}
                      {p.active ? '' : ' · en pausa'}
                    </strong>
                    <span className="small muted">
                      {describe(p)} · {accountName.get(p.account_id) ?? 'Cuenta'}
                      {p.category_id ? ` · ${categoryName.get(p.category_id) ?? ''}` : ''}
                    </span>
                    {shown.length > 0 && (
                      <ul className="plain payment-dates small" aria-label={`Próximas fechas de ${p.name}`}>
                        {shown.map((o) => (
                          <li key={o.due} className={o.status === 'late' ? 'late' : undefined}>
                            {formatDate(o.due)} · {STATUS[o.status]}
                          </li>
                        ))}
                      </ul>
                    )}
                  </span>
                  <span className={`num payment-amount${p.amount.amount.startsWith('-') ? '' : ' pos'}`}>
                    {formatMoney(p.amount, { signed: true })}
                    {p.variable && <span className="block small muted">variable</span>}
                  </span>
                  <span className="payment-actions">
                    <IconButton icon="edit" label={`Editar el pago ${p.name}`} onClick={() => open(item)} />
                    <IconButton icon="delete" label={`Borrar el pago ${p.name}`} onClick={() => void remove(item)} />
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {editing !== null && (
        <form className="card payment-form" aria-label="Pago programado" onSubmit={(e) => void save(e)}>
          <h2>{editing === 'new' ? 'Nuevo pago programado' : 'Editar el pago'}</h2>
          <div className="payment-grid">
            <label className="field wide">
              <span>Nombre</span>
              <input required maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            <label className="field">
              <span>Tipo</span>
              <select value={draft.income ? 'in' : 'out'} onChange={(e) => setDraft({ ...draft, income: e.target.value === 'in' })}>
                <option value="out">Pago</option>
                <option value="in">Ingreso</option>
              </select>
            </label>
            <label className="field">
              <span>Importe</span>
              <input required inputMode="decimal" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} />
            </label>
            <label className="field">
              <span>Cuenta</span>
              <select required value={draft.account_id} onChange={(e) => setDraft({ ...draft, account_id: e.target.value })}>
                {(accounts.data ?? []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Se repite</span>
              <select value={draft.frequency} onChange={(e) => setDraft({ ...draft, frequency: e.target.value as Draft['frequency'] })}>
                {Object.entries(FREQUENCIES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            {draft.frequency !== 'once' && (
              <label className="field">
                <span>Cada cuántos {UNITS[draft.frequency]}</span>
                <input inputMode="numeric" aria-label="Cada cuántos" value={draft.interval} onChange={(e) => setDraft({ ...draft, interval: e.target.value })} />
              </label>
            )}
            <label className="field">
              <span>Primera fecha</span>
              <input type="date" required value={draft.first_due} onChange={(e) => setDraft({ ...draft, first_due: e.target.value })} />
            </label>
            {draft.frequency !== 'once' && (
              <label className="field">
                <span>Hasta (opcional)</span>
                <input type="date" value={draft.ends_on} onChange={(e) => setDraft({ ...draft, ends_on: e.target.value })} />
              </label>
            )}
            {!draft.income && (
              <label className="field">
                <span>Categoría (opcional)</span>
                <select value={draft.category_id} onChange={(e) => setDraft({ ...draft, category_id: e.target.value })}>
                  <option value="">Sin categoría</option>
                  {categories
                    .filter((c) => !c.hidden)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </div>
          <div className="payment-checks">
            <label className="check">
              <input type="checkbox" checked={draft.variable} onChange={(e) => setDraft({ ...draft, variable: e.target.checked })} /> Importe variable
            </label>
            <label className="check">
              <input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} /> Activo
            </label>
          </div>
          {error && <p className="error small" role="alert">{error}</p>}
          <div className="goal-panel-actions">
            <Button variant="primary" type="submit">
              Guardar
            </Button>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </section>
  )
}
