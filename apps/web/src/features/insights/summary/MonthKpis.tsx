import type { Me, Money, MonthOverview, SavingsOverview } from '../../../api/client'
import { KpiCard } from '../../../components/KpiCard'
import { ProgressBar } from '../../../components/ProgressBar'
import { Icon } from '../../../components/icons/Icon'
import { centsToAmount, formatMoney, formatMoneyRounded, monthLabel, percentChange, shiftMonth, toCents } from '../../../lib/format'

const PERSON = ['var(--person-1)', 'var(--person-2)', 'var(--person-3)']

const monthName = (month: string) => monthLabel(month).replace(/ de \d{4}$/, '')

/** «▲ 15 % más que …»: más gasto es peor, menos es mejor. */
function SpentDelta({ now, before, against }: { now: Money; before: Money | null; against: string }) {
  const p = before ? percentChange(now, before) : null
  if (p === null) return <>Sin un mes anterior con el que comparar</>
  if (p === 0) return <>Igual que {against}</>
  const up = p > 0
  return (
    <>
      <span className={up ? 'neg' : 'pos'}>
        <Icon name={up ? 'trending_up' : 'trending_down'} size={16} /> {Math.abs(p)} % {up ? 'más' : 'menos'}
      </span>{' '}
      que {against}
    </>
  )
}

/**
 * Los cuatro indicadores de Resumen (OF-1807): gastado, lo que entra (por persona), el ahorro del
 * mes y los cargos fijos que faltan. En «Solo mío», lo aportado a la conjunta en lugar de lo que
 * entra, y sin ahorro del hogar.
 */
export function MonthKpis({ o, me, mine, savings }: { o: MonthOverview; me: Me; mine: boolean; savings: SavingsOverview | null }) {
  const money = (cents: bigint) => ({ amount: centsToAmount(cents), currency: o.currency })
  const prev = shiftMonth(o.month, -1)
  const spent = toCents(o.spent.amount)
  const average = o.average_spent ? toCents(o.average_spent.amount) : 0n
  const share = average > 0n ? Math.round((Number(spent) * 100) / Number(average)) : null

  return (
    <section className="kpi-grid" aria-label="Indicadores del mes">
      <KpiCard
        label="Gastado"
        icon="shopping_bag"
        value={formatMoney(o.spent)}
        detail={
          o.is_partial ? (
            <SpentDelta now={o.spent} before={o.previous_spent_to_date} against={`a estas alturas de ${monthName(prev)}`} />
          ) : (
            <SpentDelta now={o.spent} before={o.previous_spent} against={`en ${monthName(prev)}`} />
          )
        }
        bar={
          share !== null && (
            <ProgressBar
              value={share}
              label={mine ? 'Gastado frente a tu media mensual' : 'Gastado frente a vuestra media mensual'}
              valueText={`${share} % de la media`}
              tone="ink"
              size="sm"
            />
          )
        }
        footer={
          o.average_spent &&
          `${share} % de ${mine ? 'tu' : 'vuestra'} media mensual (${formatMoneyRounded(o.average_spent)})${o.is_partial ? ', meses completos' : ''}`
        }
      />

      {mine ? (
        <KpiCard
          label="Has aportado a la conjunta"
          icon="payments"
          tone="green"
          value={formatMoney(o.contributed)}
          detail={`No cuenta como gasto tuyo · ingresos ${formatMoneyRounded(o.income)}`}
        />
      ) : (
        <IncomeKpi o={o} me={me} />
      )}

      {!mine && (
        <KpiCard
          label="Ahorro del mes"
          icon="savings"
          tone="teal"
          value={formatMoney(o.saved)}
          valueTone={toCents(o.saved.amount) < 0n ? 'neg' : 'pos'}
          detail={
            o.saving_rate === null
              ? 'Este mes no ha entrado nada'
              : `${o.saving_rate} % de lo que entró${o.is_partial ? ' · provisional' : ''}`
          }
          bar={
            o.saving_rate !== null && (
              <ProgressBar value={Math.max(0, o.saving_rate)} label="Ahorro sobre lo que entró" tone="pos" size="sm" />
            )
          }
          footer={
            savings?.average_saved &&
            savings.months.length > 0 &&
            `Media de ${savings.months.length === 1 ? 'el último mes' : `los últimos ${savings.months.length} meses`}: ${formatMoneyRounded(savings.average_saved)}`
          }
        />
      )}

      <FixedKpi o={o} money={money} />
    </section>
  )
}

function IncomeKpi({ o, me }: { o: MonthOverview; me: Me }) {
  const inflow = toCents(o.inflow.amount)
  const income = toCents(o.income.amount)
  const parts = [
    ...o.contributions.map((c) => {
      const i = Math.max(0, me.members.findIndex((m) => m.id === c.member_id))
      return {
        key: c.member_id,
        name: me.members[i]?.display_name ?? 'Otra persona',
        amount: c.amount,
        color: PERSON[i % PERSON.length],
      }
    }),
    ...(income > 0n ? [{ key: 'income', name: 'Otros ingresos', amount: o.income, color: 'var(--chart-rest)' }] : []),
  ].filter((p) => toCents(p.amount.amount) > 0n)
  return (
    <KpiCard
      label="Ingresos"
      icon="payments"
      tone="green"
      value={formatMoney(o.inflow)}
      detail={income > 0n ? 'Aportaciones a la conjunta y otros ingresos' : 'Aportaciones a la cuenta conjunta'}
      bar={
        inflow > 0n &&
        parts.length > 0 && (
          <span className="split-bar" aria-hidden="true">
            {parts.map((p) => (
              <i key={p.key} style={{ flexGrow: Number(toCents(p.amount.amount)), background: p.color }} />
            ))}
          </span>
        )
      }
      footer={
        parts.length > 0 && (
          <span className="split-legend">
            {parts.map((p) => (
              <span key={p.key}>
                <i style={{ background: p.color }} aria-hidden="true" />
                {p.name} {formatMoneyRounded(p.amount)}
              </span>
            ))}
          </span>
        )
      }
    />
  )
}

function FixedKpi({ o, money }: { o: MonthOverview; money: (cents: bigint) => Money }) {
  const charged = toCents(o.fixed_charged.amount)
  const total = toCents(o.fixed_total.amount)
  if (!o.is_partial) {
    return (
      <KpiCard
        label="Cargos fijos"
        icon="event_repeat"
        tone="blue"
        value={formatMoney(o.fixed_charged)}
        detail={total > 0n ? `Cuotas habituales cobradas en ${monthLabel(o.month).replace(/ de \d{4}$/, '')}` : 'Sin cuotas habituales este mes'}
      />
    )
  }
  const pending = o.pending_charges
  const last = pending.reduce((d, p) => Math.max(d, p.expected_day), 0)
  const day = (n: number) => `${n} de ${monthLabel(o.month).replace(/ de \d{4}$/, '')}`
  return (
    <KpiCard
      label="Cargos fijos pendientes"
      icon="event_repeat"
      tone="blue"
      value={formatMoney(money(total - charged))}
      detail={
        pending.length === 0
          ? total > 0n
            ? 'Ya han llegado todos los de este mes'
            : 'Aún no hay cuotas habituales'
          : `${pending.length === 1 ? '1 cargo' : `${pending.length} cargos`} hasta el ${day(last)}`
      }
      bar={
        total > 0n && (
          <ProgressBar
            value={Number(charged)}
            max={Number(total)}
            label="Cargos fijos ya cobrados"
            valueText={`${formatMoney(o.fixed_charged)} de ${formatMoney(o.fixed_total)}`}
            tone="neutral"
            size="sm"
          />
        )
      }
      footer={total > 0n && `${formatMoney(o.fixed_charged)} de ${formatMoney(o.fixed_total)} ya cargados`}
    />
  )
}
