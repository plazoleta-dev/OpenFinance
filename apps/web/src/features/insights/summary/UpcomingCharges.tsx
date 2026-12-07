import { useEffect, useState } from 'react'
import { api, type Allowance, type MonthOverview } from '../../../api/client'
import { Card } from '../../../components/Card'
import { CategoryTile } from '../../../components/category/CategoryTile'
import { Icon } from '../../../components/icons/Icon'
import { formatDate, formatMoney, monthLabel, shortMonth, toCents } from '../../../lib/format'
import { useCategoryMeta } from '../meta'

type Pending = MonthOverview['pending_charges'][number]

/** «Subió de 13,99 € en sept.»: el cambio de precio de la cuota (OF-1806). */
function priceNote(p: Pending): string | null {
  if (!p.previous_amount || !p.changed_on) return null
  const up = toCents(p.amount.amount) > toCents(p.previous_amount.amount)
  return `${up ? 'Subió' : 'Bajó'} de ${formatMoney(p.previous_amount)} en ${shortMonth(p.changed_on)}.`
}

/**
 * Próximos cargos del mes en curso (OF-1807): las cuotas habituales que aún no han llegado, con
 * el día en que suelen llegar y si cambiaron de precio, y debajo cuánto se puede gastar al día.
 */
export function UpcomingCharges({ o }: { o: MonthOverview }) {
  const meta = useCategoryMeta()
  const month = shortMonth(o.month).toUpperCase()
  return (
    <Card title="Próximos cargos" icon="event_upcoming" actions={<a href="#objetivos">Cuotas fijas</a>} className="upcoming">
      {o.pending_charges.length === 0 ? (
        <p className="muted small">No falta ningún cargo habitual en {monthLabel(o.month).replace(/ de \d{4}$/, '')}.</p>
      ) : (
        <>
          <ul className="plain charges" aria-label="Cargos pendientes">
            {o.pending_charges.map((p) => {
              const m = meta(p.category_id)
              const note = priceNote(p)
              return (
                <li key={p.merchant} className={p.late ? 'late' : undefined}>
                  <span className="charge-day" aria-label={`Día ${p.expected_day}`}>
                    <strong aria-hidden="true">{p.expected_day}</strong>
                    <span aria-hidden="true">{month}</span>
                  </span>
                  <CategoryTile icon={m.icon} tone={m.tone} />
                  <span className="charge-text">
                    <span className="charge-name">{p.merchant}</span>
                    {p.late ? (
                      <span className="charge-sub warn">Solía llegar el día {p.expected_day} y aún no ha llegado</span>
                    ) : note ? (
                      <span className="charge-sub warn">{note}</span>
                    ) : (
                      <span className="charge-sub">{m.id ? m.name : 'Cuota habitual'}</span>
                    )}
                  </span>
                  <strong className="num">{formatMoney(p.amount)}</strong>
                </li>
              )
            })}
          </ul>
          <p className="small muted">Las cuotas que aún no han llegado cuentan en la previsión; las que se retrasan, no.</p>
        </>
      )}
      <AllowanceBlock />
    </Card>
  )
}

/**
 * «¿Cuánto podéis gastar al día?» (ADR-0021, OF-1205): un reparto honesto, con su cuenta a la
 * vista; sin pagos programados, el enlace para configurarlos. Sin cuenta conjunta, nada.
 */
function AllowanceBlock() {
  const meta = useCategoryMeta()
  const [data, setData] = useState<Allowance | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    // Es un complemento: si falla, Resumen sigue funcionando sin él.
    api.allowance(controller.signal).then(setData, () => undefined)
    return () => controller.abort()
  }, [])

  if (!data || data.status === 'no_balance') return null
  const title = (
    <h3>
      <Icon name="calculate" className="accent" size={18} />
      ¿Cuánto podéis gastar al día?
    </h3>
  )
  if (data.status === 'no_schedule' || !data.balance || !data.committed || !data.per_day || !data.until) {
    return (
      <section className="allowance" aria-label="¿Cuánto podéis gastar al día?">
        {title}
        <p className="small muted">Sin vuestros pagos fijos no se puede calcular una cifra que signifique algo.</p>
        <a href="#pagos">Programad el alquiler, los seguros o la nómina →</a>
      </section>
    )
  }
  const until = formatDate(data.until)
  return (
    <section className="allowance" aria-label="¿Cuánto podéis gastar al día?">
      {title}
      {data.short ? (
        <p className="error" role="alert">
          Los pagos que quedan ({formatMoney(data.committed)}) son más que el saldo ({formatMoney(data.balance)}): no llega hasta el {until}.
        </p>
      ) : (
        <p>
          <strong className="num big">{formatMoney(data.per_day)}</strong> al día
        </p>
      )}
      <p className="small muted">
        {data.horizon === 'income'
          ? `Hasta el ${until}, cuando llega ${data.next_income?.name ?? 'vuestra próxima entrada'} (${data.days} ${data.days === 1 ? 'día' : 'días'}).`
          : `Hasta fin de mes, el ${until} (${data.days} ${data.days === 1 ? 'día' : 'días'}).`}{' '}
        Saldo de la conjunta {formatMoney(data.balance)} menos {formatMoney(data.committed)} de pagos pendientes.
      </p>
      {data.pending.length > 0 && (
        <ul className="plain small" aria-label="Pagos que se descuentan">
          {data.pending.slice(0, 5).map((p) => (
            <li key={`${p.name}-${p.due}`}>
              {formatDate(p.due)} · {p.name} · {formatMoney(p.amount)}
            </li>
          ))}
          {data.pending.length > 5 && <li className="muted">y {data.pending.length - 5} más</li>}
        </ul>
      )}
      {data.envelopes.length > 0 && (
        <ul className="plain small" aria-label="Sobres">
          {data.envelopes.map((e) => (
            <li key={e.category_id} className={e.status === 'over' ? 'error' : undefined}>
              {meta(e.category_id).name}: quedan {formatMoney(e.available)} en el sobre
            </li>
          ))}
        </ul>
      )}
      <a className="small" href="#pagos">
        Ver pagos programados
      </a>
    </section>
  )
}
