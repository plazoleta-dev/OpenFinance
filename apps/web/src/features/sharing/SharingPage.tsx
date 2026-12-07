import { useMemo, useState } from 'react'
import {
  ApiError,
  api,
  type Balances,
  type TripEvent,
  type Expense,
  type ExpenseInput,
  type Participant,
  type Settlement,
  type SplitPart,
} from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { Initials } from '../../app/Sidebar'
import { Button, IconButton } from '../../components/Button'
import { CategoryTile } from '../../components/category/CategoryTile'
import { EmptyState } from '../../components/EmptyState'
import { Icon } from '../../components/icons/Icon'
import { ErrorState, Loading } from '../../components/LoadState'
import { PageHeader } from '../../components/PageHeader'
import { formatDate, formatMoney } from '../../lib/format'
import { useLoad } from '../../lib/useLoad'

type Method = ExpenseInput['method']

const METHODS: { id: Method; label: string; hint: string }[] = [
  { id: 'equal', label: 'A partes iguales', hint: '' },
  { id: 'percentage', label: 'Por porcentaje', hint: 'Porcentaje (suman 100)' },
  { id: 'exact', label: 'Por importe', hint: 'Importe (suman el total)' },
  { id: 'shares', label: 'Por pesos', hint: 'Peso (2 es el doble que 1)' },
]

const SETTLEMENT_STATUS: Record<Settlement['status'], { label: string; tone: 'pos' | 'warn' | 'neutral' }> = {
  pending: { label: 'Pendiente de confirmar', tone: 'warn' },
  confirmed: { label: 'Confirmado', tone: 'pos' },
  cancelled: { label: 'Cancelado', tone: 'neutral' },
}

const today = () => new Date().toISOString().slice(0, 10)

type Data = {
  participants: Participant[]
  expenses: Expense[]
  balances: Balances
  settlements: Settlement[]
  events: TripEvent[]
}

type Run = (action: () => Promise<void>, failure: string) => Promise<void>

/** Signo de un saldo para colorearlo: a favor en verde, en contra en rojo. */
function netTone(amount: string): string {
  const n = Number(amount)
  return n > 0 ? 'num pos' : n < 0 ? 'num neg' : 'num'
}

/**
 * Reparto y viajes (ADR-0026, OF-1602, rediseño OF-1817): quién debe a quién, los gastos
 * repartidos y los pagos entre personas; a un lado, repartir un gasto, los viajes y los invitados.
 */
export function SharingPage() {
  const { me, notify } = useHousehold()
  const canWrite = me.role !== 'viewer'
  const [busy, setBusy] = useState(false)
  const { data, error, reload } = useLoad<Data>(
    'sharing',
    async (signal) => {
      const [participants, expenses, balances, settlements, events] = await Promise.all([
        api.participants(signal),
        api.expenses(signal),
        api.balances(signal),
        api.settlements(signal),
        api.events(signal),
      ])
      return { participants, expenses, balances, settlements, events }
    },
    'No se ha podido cargar el reparto',
  )

  const run: Run = async (action, failure) => {
    setBusy(true)
    try {
      await action()
      reload()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : failure)
    } finally {
      setBusy(false)
    }
  }

  const names = useMemo(() => new Map((data?.participants ?? []).map((p) => [p.id, p.name])), [data])
  const order = useMemo(() => new Map((data?.participants ?? []).map((p, i) => [p.id, i])), [data])
  const nameOf = (id: string) => names.get(id) ?? data?.balances.balances.find((b) => b.participant.id === id)?.participant.name ?? 'Alguien'

  const header = (
    <PageHeader eyebrow="Hogar" title="Reparto y viajes" />
  )
  if (error)
    return (
      <div className="page-stack">
        {header}
        <ErrorState message={error} onRetry={reload} />
      </div>
    )
  if (!data)
    return (
      <div className="page-stack">
        {header}
        <Loading />
      </div>
    )

  const active = data.participants.filter((p) => p.active)
  const guests = data.participants.filter((p) => p.is_guest && p.active)
  const guestIds = new Set(guests.map((g) => g.id))

  return (
    <div className="page-stack">
      {header}
      <p className="lead">
        Lo que paga uno por todos, quién debe a quién y cuánto costó cada viaje. Solo cuenta lo que anotáis aquí: los movimientos del
        banco no se reparten solos.
      </p>
      <div className="two-columns">
        <div className="stack">
          <section className="card" aria-labelledby="sharing-balances">
            <div className="card-head">
              <h2 id="sharing-balances">
                <Icon name="group" className="accent" /> Quién debe a quién
              </h2>
            </div>
            <ul className="plain line-list" aria-label="Saldos">
              {data.balances.balances
                .filter((b) => b.participant.active || Number(b.net.amount) !== 0)
                .map((b) => (
                  <li key={b.participant.id} className="person-row">
                    <Initials names={[b.participant.name]} size="lg" first={order.get(b.participant.id) ?? 0} />
                    <span className="line-text">
                      <strong>{b.participant.name}</strong>
                      {b.participant.is_guest && <span className="status-chip neutral">Invitado</span>}
                      {!b.participant.active && <span className="status-chip neutral">Ya no está</span>}
                      <span className="small muted">
                        pagó {formatMoney(b.paid)} · le tocaba {formatMoney(b.share)}
                      </span>
                    </span>
                    <strong className={netTone(b.net.amount)}>{formatMoney(b.net, { signed: true })}</strong>
                  </li>
                ))}
            </ul>
            {data.balances.suggestions.length === 0 ? (
              <p className="settled">
                <span className="status-chip pos">
                  <Icon name="check_circle" size={16} /> Todo saldado
                </span>
              </p>
            ) : (
              <>
                <h3 className="sub-title">Para quedar en paz</h3>
                <ul className="plain line-list" aria-label="Pagos sugeridos">
                  {data.balances.suggestions.map((t) => (
                    <li key={`${t.from_id}-${t.to_id}`}>
                      <span>
                        {nameOf(t.from_id)} paga <strong className="num">{formatMoney(t.amount)}</strong> a {nameOf(t.to_id)}
                      </span>
                      {canWrite && (t.from_id === me.user.id || guestIds.has(t.from_id)) && (
                        <Button
                          size="sm"
                          icon="check"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              await api.createSettlement({ from_id: t.from_id, to_id: t.to_id, amount: t.amount.amount, on: today() })
                              notify('Pago registrado: falta que lo confirme quien lo recibe')
                            }, 'No se ha podido registrar el pago')
                          }
                        >
                          Registrar pago de {nameOf(t.from_id)}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <ExpensesCard expenses={data.expenses} canWrite={canWrite} busy={busy} run={run} nameOf={nameOf} />

          <section className="card" aria-labelledby="sharing-settlements">
            <div className="card-head">
              <h2 id="sharing-settlements">
                <Icon name="swap_horiz" className="accent" /> Pagos entre personas
              </h2>
            </div>
            {data.settlements.length === 0 ? (
              <p className="muted">Todavía no hay pagos registrados.</p>
            ) : (
              <ul className="plain line-list">
                {data.settlements.map((s) => {
                  const mine = s.to_id === me.user.id || guestIds.has(s.to_id)
                  const status = SETTLEMENT_STATUS[s.status]
                  return (
                    <li key={s.id}>
                      <span className="line-text">
                        <span>
                          {nameOf(s.from_id)} → {nameOf(s.to_id)} · <strong className="num">{formatMoney(s.amount)}</strong>
                        </span>
                        <span className="small muted">{formatDate(s.on)}</span>
                      </span>
                      <span className={`status-chip ${status.tone}`}>{status.label}</span>
                      {canWrite && s.status === 'pending' && (
                        <span className="row-actions">
                          {mine && (
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={busy}
                              onClick={() => void run(async () => void (await api.confirmSettlement(s.id)), 'No se ha podido confirmar')}
                            >
                              Confirmar pago de {nameOf(s.from_id)}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => void run(async () => void (await api.cancelSettlement(s.id)), 'No se ha podido cancelar')}
                          >
                            Cancelar pago de {nameOf(s.from_id)}
                          </Button>
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>

        <div className="stack">
          {canWrite && (
            <ExpenseForm people={active} events={data.events.filter((e) => !e.closed)} me={me.user.id} busy={busy} run={run} notify={notify} />
          )}
          <EventsCard events={data.events} canWrite={canWrite} busy={busy} run={run} nameOf={nameOf} />
          {canWrite && <GuestForm busy={busy} run={run} />}
        </div>
      </div>
    </div>
  )
}

function ExpensesCard({
  expenses,
  canWrite,
  busy,
  run,
  nameOf,
}: {
  expenses: Expense[]
  canWrite: boolean
  busy: boolean
  run: Run
  nameOf: (id: string) => string
}) {
  return (
    <section className="card" aria-labelledby="sharing-expenses">
      <div className="card-head">
        <h2 id="sharing-expenses">
          <Icon name="receipt_long" className="accent" /> Gastos compartidos
        </h2>
        {expenses.length > 0 && <span className="muted small">{expenses.length === 1 ? '1 gasto' : `${expenses.length} gastos`}</span>}
      </div>
      {expenses.length === 0 ? (
        <EmptyState icon="call_split" title="Todavía no hay gastos repartidos">
          Anota uno con «Repartir un gasto»: quién pagó y entre quién se reparte.
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Concepto</th>
                <th scope="col">Pagó</th>
                <th scope="col">Se reparte entre</th>
                <th scope="col" className="num">
                  Importe
                </th>
                {canWrite && (
                  <th scope="col">
                    <span className="sr-only">Acciones</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {expenses.map((e) => (
                <tr key={e.id}>
                  <th scope="row">
                    <span className="cell-main">{e.description}</span>
                    <span className="cell-sub">{formatDate(e.on)}</span>
                  </th>
                  <td>{e.payers.map((p) => nameOf(p.participant_id)).join(' y ')}</td>
                  <td className="small">{e.parts.map((p) => `${nameOf(p.participant_id)} ${formatMoney(p.amount)}`).join(', ')}</td>
                  <td className="num strong">{formatMoney(e.amount)}</td>
                  {canWrite && (
                    <td className="actions">
                      <IconButton
                        icon="block"
                        label={`Anular ${e.description}`}
                        disabled={busy}
                        onClick={() => void run(async () => api.voidExpense(e.id), 'No se ha podido anular el gasto')}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function GuestForm({ busy, run }: { busy: boolean; run: Run }) {
  const [name, setName] = useState('')
  return (
    <section className="card" aria-label="Invitados">
      <div className="card-head">
        <h2>
          <Icon name="person" className="accent" /> Alguien sin cuenta
        </h2>
      </div>
      <p className="small muted">Un invitado no tiene acceso a nada: quien edita anota por él.</p>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await api.addGuest(name.trim())
            setName('')
          }, 'No se ha podido añadir')
        }}
      >
        <label className="field">
          <span>Nombre</span>
          <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
        <Button type="submit" icon="add" disabled={busy || !name.trim()}>
          Añadir invitado
        </Button>
      </form>
    </section>
  )
}

function ExpenseForm({
  people,
  events,
  me,
  busy,
  run,
  notify,
}: {
  people: Participant[]
  events: TripEvent[]
  me: string
  busy: boolean
  run: Run
  notify: (message: string) => void
}) {
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [on, setOn] = useState(today())
  const [payer, setPayer] = useState(me)
  const [method, setMethod] = useState<Method>('equal')
  const [chosen, setChosen] = useState<Record<string, boolean>>(() => Object.fromEntries(people.map((p) => [p.id, true])))
  const [values, setValues] = useState<Record<string, string>>({})
  const [preview, setPreview] = useState<SplitPart[] | null>(null)
  const [eventId, setEventId] = useState('')

  const shares = (): ExpenseInput['shares'] =>
    people
      .filter((p) => chosen[p.id] ?? false)
      .map((p) => ({ participant_id: p.id, value: method === 'equal' ? null : (values[p.id] ?? '') || null }))

  const body = (): ExpenseInput => ({
    on,
    description: description.trim(),
    amount: amount.trim(),
    payers: [{ participant_id: payer, amount: amount.trim() }],
    method,
    shares: shares(),
    event_id: eventId || null,
  })

  return (
    <section className="card" aria-label="Nuevo gasto compartido">
      <div className="card-head">
        <h2>
          <Icon name="call_split" className="accent" /> Repartir un gasto
        </h2>
      </div>
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await api.createExpense(body())
            setDescription('')
            setAmount('')
            setPreview(null)
            notify('Gasto repartido')
          }, 'No se ha podido repartir el gasto')
        }}
      >
        <label className="field wide">
          <span>Concepto</span>
          <input required value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label className="field">
          <span>Importe</span>
          <input required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="90.00" />
        </label>
        <label className="field">
          <span>Fecha</span>
          <input type="date" required value={on} onChange={(e) => setOn(e.target.value)} />
        </label>
        <label className="field">
          <span>Quién pagó</span>
          <select value={payer} onChange={(e) => setPayer(e.target.value)}>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Cómo se reparte</span>
          <select value={method} onChange={(e) => setMethod(e.target.value as Method)}>
            {METHODS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        {events.length > 0 && (
          <label className="field wide">
            <span>Viaje o evento</span>
            <select value={eventId} onChange={(e) => setEventId(e.target.value)}>
              <option value="">Ninguno</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <fieldset className="wide share-people">
          <legend>Entre quién</legend>
          {people.map((p) => (
            <div key={p.id} className="share-person">
              <label className="check">
                <input
                  type="checkbox"
                  checked={chosen[p.id] ?? false}
                  onChange={(e) => setChosen((c) => ({ ...c, [p.id]: e.target.checked }))}
                />{' '}
                {p.name}
              </label>
              {method !== 'equal' && (chosen[p.id] ?? false) && (
                <input
                  className="field"
                  aria-label={`${METHODS.find((m) => m.id === method)?.hint} de ${p.name}`}
                  inputMode="decimal"
                  value={values[p.id] ?? ''}
                  onChange={(e) => setValues((v) => ({ ...v, [p.id]: e.target.value }))}
                />
              )}
            </div>
          ))}
        </fieldset>
        {preview && (
          <ul className="plain wide split-preview" aria-label="Así quedaría">
            {preview.map((p) => (
              <li key={p.participant_id}>
                {people.find((x) => x.id === p.participant_id)?.name ?? 'Alguien'} · <strong className="num">{formatMoney(p.amount)}</strong>
              </li>
            ))}
          </ul>
        )}
        <div className="toolbar end wide">
          <Button
            disabled={busy || !amount.trim()}
            onClick={() =>
              void run(async () => setPreview(await api.previewSplit(amount.trim(), method, shares())), 'No se ha podido calcular el reparto')
            }
          >
            Ver reparto
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            Repartir
          </Button>
        </div>
      </form>
    </section>
  )
}

function EventsCard({
  events,
  canWrite,
  busy,
  run,
  nameOf,
}: {
  events: TripEvent[]
  canWrite: boolean
  busy: boolean
  run: Run
  nameOf: (id: string) => string
}) {
  const [name, setName] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  return (
    <section className="card" aria-label="Viajes y eventos">
      <div className="card-head">
        <h2>
          <Icon name="luggage" className="accent" /> Viajes y eventos
        </h2>
      </div>
      {events.length === 0 ? (
        <p className="small muted">Un viaje o un evento agrupa gastos para ver cuánto costó y quién debe a quién solo con ellos.</p>
      ) : (
        <ul className="plain line-list event-list">
          {events.map((ev) => (
            <li key={ev.id}>
              <div className="event-line">
                <CategoryTile icon={ev.icon} tone="sky" size={32} />
                <strong className="event-name">{ev.name}</strong>
                {ev.closed && <span className="status-chip neutral">Cerrado</span>}
                <span className="row-actions">
                  <Button size="sm" variant="ghost" aria-expanded={open === ev.id} onClick={() => setOpen(open === ev.id ? null : ev.id)}>
                    {open === ev.id ? `Ocultar resumen de ${ev.name}` : `Ver resumen de ${ev.name}`}
                  </Button>
                  {canWrite && (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          async () => void (ev.closed ? await api.reopenEvent(ev.id) : await api.closeEvent(ev.id)),
                          'No se ha podido cambiar el evento',
                        )
                      }
                    >
                      {ev.closed ? `Reabrir ${ev.name}` : `Cerrar ${ev.name}`}
                    </Button>
                  )}
                </span>
              </div>
              {open === ev.id && <EventSummaryView id={ev.id} nameOf={nameOf} />}
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              await api.createEvent(name.trim())
              setName('')
            }, 'No se ha podido crear el evento')
          }}
        >
          <label className="field">
            <span>Nuevo viaje o evento</span>
            <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Por ejemplo, Lisboa" />
          </label>
          <Button type="submit" icon="add" disabled={busy || !name.trim()}>
            Crear evento
          </Button>
        </form>
      )}
    </section>
  )
}

function EventSummaryView({ id, nameOf }: { id: string; nameOf: (id: string) => string }) {
  const { data, error, reload } = useLoad(`event-${id}`, (signal) => api.eventSummary(id, signal), 'No se ha podido cargar el resumen')
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data) return <Loading />
  return (
    <div className="event-summary" role="region" aria-label={`Resumen de ${data.event.name}`}>
      <p>
        <strong className="num">{formatMoney(data.total)}</strong> en {data.count} {data.count === 1 ? 'gasto' : 'gastos'}.
      </p>
      <h4>Por persona</h4>
      <ul className="plain" aria-label="Por persona">
        {data.balances.map((b) => (
          <li key={b.participant.id}>
            {b.participant.name} · pagó {formatMoney(b.paid)} · le tocaba {formatMoney(b.share)} ·{' '}
            <strong className={netTone(b.net.amount)}>{formatMoney(b.net, { signed: true })}</strong>
          </li>
        ))}
      </ul>
      {data.by_category.length > 0 && (
        <>
          <h4>Por categoría</h4>
          <ul className="plain" aria-label="Por categoría">
            {data.by_category.map((c) => (
              <li key={c.category_id ?? 'none'}>
                {c.name} · <strong className="num">{formatMoney(c.amount)}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
      {data.suggestions.length > 0 && (
        <>
          <h4>Para saldarlo</h4>
          <ul className="plain" aria-label="Para saldarlo">
            {data.suggestions.map((t) => (
              <li key={`${t.from_id}-${t.to_id}`}>
                {nameOf(t.from_id)} paga {formatMoney(t.amount)} a {nameOf(t.to_id)}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
