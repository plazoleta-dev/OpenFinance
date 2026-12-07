import type { SavingsOverview } from '../../../api/client'
import { CategoryTile } from '../../../components/category/CategoryTile'
import { Icon } from '../../../components/icons/Icon'
import { centsToAmount, formatMoney, shortMonth, toCents } from '../../../lib/format'
import { useCategoryMeta } from '../../insights/meta'

type Charge = SavingsOverview['recurring'][number]

/** El enlace a «Pagos programados» con este cargo ya rellenado: el mes que viene, el mismo día. */
function scheduleHref(r: Charge): string {
  const [y, m, d] = r.last_date.split('-').map(Number)
  const next = new Date(Date.UTC(y, m, 1))
  const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate()
  next.setUTCDate(Math.min(d, last))
  const params = new URLSearchParams({ nombre: r.merchant, importe: `-${r.amount.amount.replace(/^-/, '')}`, fecha: next.toISOString().slice(0, 10) })
  if (r.category_id) params.set('categoria', r.category_id)
  return `#pagos?${params.toString()}`
}

/**
 * Cuotas fijas (OF-1813): cada cargo que se repite con su categoría, el día en que suele llegar,
 * el aviso si cambió de precio, la cuota y el enlace para programarlo.
 */
export function FixedCharges({ charges, total }: { charges: Charge[]; total: SavingsOverview['recurring_total'] }) {
  const meta = useCategoryMeta()
  return (
    <section className="card" aria-labelledby="fixed-title">
      <div className="card-head">
        <h2 id="fixed-title">
          <Icon name="autorenew" className="accent" /> Cuotas fijas
        </h2>
        <strong className="num">{formatMoney(total)}/mes</strong>
      </div>
      {charges.length === 0 ? (
        <p className="muted">No se han detectado cargos que se repitan cada mes.</p>
      ) : (
        <div className="table-wrap">
          <table className="table fixed-table">
            <caption className="sr-only">Cargos que se repiten cada mes</caption>
            <thead>
              <tr>
                <th scope="col">Comercio</th>
                <th scope="col">Categoría</th>
                <th scope="col">Día</th>
                <th scope="col">Aviso</th>
                <th scope="col" className="num">
                  Cuota
                </th>
                <th scope="col">
                  <span className="sr-only">Programar</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {charges.map((r) => {
                const m = meta(r.category_id)
                const last = r.changes[r.changes.length - 1]
                const diff = last ? toCents(last.after.amount) - toCents(last.before.amount) : 0n
                return (
                  <tr key={`${r.merchant}-${r.last_date}-${r.amount.amount}`}>
                    <th scope="row">
                      <span className="fixed-name">
                        <CategoryTile icon={m.icon} tone={m.tone} size={26} />
                        {r.merchant}
                      </span>
                    </th>
                    <td className="muted">{m.name}</td>
                    <td className="num nowrap">día {Number(r.last_date.slice(8, 10))}</td>
                    <td>
                      {last && (
                        <span
                          className={`pill ${diff > 0n ? 'up' : 'down'}`}
                          title={`${formatMoney(last.before)} → ${formatMoney(last.after)}`}
                        >
                          {formatMoney({ amount: centsToAmount(diff), currency: last.after.currency }, { signed: true })} desde{' '}
                          {shortMonth(last.month)}
                          <span className="sr-only">
                            {' '}
                            ({formatMoney(last.before)} → {formatMoney(last.after)})
                          </span>
                        </span>
                      )}
                    </td>
                    <td className="num nowrap">{formatMoney(r.amount)}</td>
                    <td>
                      <a href={scheduleHref(r)} aria-label={`Programar el pago de ${r.merchant}`}>
                        Programar
                      </a>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
