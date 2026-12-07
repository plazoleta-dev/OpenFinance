import { api, type NetWorth } from '../../api/client'
import { LineChart } from '../../components/charts'
import { ErrorState, Loading } from '../../components/LoadState'
import { KpiCard } from '../../components/KpiCard'
import { PageHeader } from '../../components/PageHeader'
import { formatDate, formatMoney, formatMoneyRounded } from '../../lib/format'
import { useLoad } from '../../lib/useLoad'

const TYPE_LABEL: Record<NetWorth['by_type'][number]['type'], string> = {
  bank: 'Cuentas bancarias',
  cash: 'Efectivo',
  card: 'Tarjetas',
  loan: 'Préstamos',
  investment: 'Inversiones',
}

/**
 * Patrimonio neto de quien mira: activos menos deudas, hoy y a fin de cada mes (ADR-0025, OF-1501),
 * con la cabecera, los indicadores y las tarjetas de Análisis (OF-1811).
 */
export function NetWorthPage() {
  const { data, error, reload } = useLoad('net-worth', (signal) => api.netWorth(signal), 'No se ha podido cargar el patrimonio')
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data) return <Loading />

  const values = data.history.map((p) => Number(p.net.amount))
  // El gráfico no dibuja por debajo de cero: si alguna vez fue negativo, queda la tabla.
  const canChart = values.every((v) => v >= 0)

  return (
    <section className="analysis">
      <PageHeader eyebrow="Análisis · solo cuentas que ves tú" title="Patrimonio neto" />
      {data.missing_rates.length > 0 && (
        <p className="small warn">No entran las cuentas en {data.missing_rates.join(', ')}: falta su tipo de cambio en Ajustes.</p>
      )}
      <section className="kpi-grid" aria-label="Indicadores del patrimonio">
        <KpiCard
          label="Patrimonio neto"
          icon="account_balance"
          tone="teal"
          value={formatMoney(data.today.net)}
          valueTone={data.today.net.amount.startsWith('-') ? 'neg' : undefined}
          detail={`${formatMoney(data.today.assets)} de activos menos ${formatMoney(data.today.debts)} de deudas, a ${formatDate(data.today.on)}`}
        />
        <KpiCard label="Activos" icon="savings" tone="green" value={formatMoneyRounded(data.today.assets)} detail="Cuentas, efectivo e inversiones" />
        <KpiCard label="Deudas" icon="credit_card" tone="red" value={formatMoneyRounded(data.today.debts)} detail="Tarjetas y préstamos" />
      </section>

      <section className="card" aria-labelledby="patrimonio-evolucion">
        <h2 id="patrimonio-evolucion">Evolución</h2>
        {canChart && (
          <LineChart
            label="Patrimonio neto a fin de cada mes"
            series={[
              {
                id: 'net',
                label: 'Patrimonio neto',
                points: values,
                color: 'var(--chart-accent)',
                area: true,
                summary: `${formatMoney(data.history[0].net)} → ${formatMoney(data.today.net)}`,
              },
            ]}
          />
        )}
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">Patrimonio a fin de cada mes</caption>
            <thead>
              <tr>
                <th scope="col">Fecha</th>
                <th scope="col">Activos</th>
                <th scope="col">Deudas</th>
                <th scope="col">Neto</th>
              </tr>
            </thead>
            <tbody>
              {[...data.history].reverse().map((p) => (
                <tr key={p.on}>
                  <th scope="row">{formatDate(p.on)}</th>
                  <td className="num">{formatMoney(p.assets)}</td>
                  <td className="num">{formatMoney(p.debts)}</td>
                  <td className="num">{formatMoney(p.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="analysis-pair">
      <section className="card" aria-label="Por tipo de cuenta">
        <h2>Por tipo</h2>
        <ul className="plain">
          {data.by_type.map((t) => (
            <li key={t.type}>
              {TYPE_LABEL[t.type]} · <strong className="num">{formatMoney(t.net)}</strong>
            </li>
          ))}
        </ul>
      </section>

      <section className="card" aria-label="Cuentas del patrimonio">
        <h2>Cuentas</h2>
        <ul className="plain">
          {data.accounts.map((a) => (
            <li key={a.account_id}>
              {a.name} · <strong className="num">{formatMoney(a.balance)}</strong>
              {a.value === null && <span className="small warn"> · sin tipo de cambio, no entra</span>}
            </li>
          ))}
        </ul>
      </section>
      </div>
    </section>
  )
}
