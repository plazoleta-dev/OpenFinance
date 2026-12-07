import { useState } from 'react'
import type { Account, ImportPreview } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { Button } from '../../components/Button'
import { CategoryTile } from '../../components/category/CategoryTile'
import { Icon, type IconName } from '../../components/icons/Icon'
import { SegmentedControl } from '../../components/SegmentedControl'
import { centsToAmount, formatDate, formatMoney, toCents } from '../../lib/format'
import { kindLabel, transactionTile } from '../transactions/labels'
import { CategorySelect } from '../transactions/TransactionRows'
import { INSTITUTIONS, needsCategory, periodText, plural, reviewCounts, type PreviewRow } from './review'

type Filter = 'all' | 'uncategorized' | 'skipped'

/** Filas que se ven antes de «Ver todas»: un extracto de un mes cabe entero. */
const PAGE = 50

function Counter({ icon, value, label, tone }: { icon: IconName; value: number; label: string; tone: 'pos' | 'accent' | 'warn' | 'muted' }) {
  return (
    <div className={`import-counter ${tone}${tone === 'warn' && value > 0 ? ' alert' : ''}`}>
      <Icon name={icon} filled size={22} />
      <span className="import-counter-value num">{value}</span>
      <span className="import-counter-label">{label}</span>
    </div>
  )
}

function Status({ row, chosen }: { row: PreviewRow; chosen: boolean }) {
  if (row.duplicate)
    return (
      <span className="status-chip neutral">
        <Icon name="content_copy" size={14} /> Ya importado
      </span>
    )
  return (
    <span className="status-chip pos">
      <Icon name={row.rule_applied ? 'wand_stars' : 'fiber_new'} size={14} />
      {row.rule_applied ? 'Nuevo · regla aplicada' : chosen ? 'Nuevo · a mano' : 'Nuevo'}
    </span>
  )
}

/**
 * Paso «Revisar» de la importación (OF-1815): qué archivo, qué se ha detectado, cuántas filas
 * entran y cómo, y la vista previa, donde se elige la categoría de los gastos que ninguna regla
 * categoriza. Los avisos (saldo, tarjetas de recarga) van en tono tranquilo encima de la lista.
 */
export function ImportReview({
  preview: p,
  accounts,
  busy,
  error,
  onRestart,
  onCommit,
}: {
  preview: ImportPreview
  accounts: Account[]
  busy: boolean
  error: string | null
  onRestart: () => void
  onCommit: (categories: { line: number; category_id: string }[]) => void
}) {
  const { me, categoryById } = useHousehold()
  const [filter, setFilter] = useState<Filter>('all')
  const [chosen, setChosen] = useState<Map<number, string>>(new Map())
  const [all, setAll] = useState(false)
  const [acceptMissing, setAcceptMissing] = useState(false)

  const account = accounts.find((a) => a.id === p.account_id)
  const counts = reviewCounts(p, chosen.size)
  const period = periodText(p.period_start, p.period_end)
  const detected = [
    INSTITUTIONS[p.institution],
    account?.name,
    period,
    plural(p.rows.length, 'movimiento', 'movimientos'),
  ].filter(Boolean)

  const missing = p.members_without_recharge
  const others = missing.filter((id) => id !== me.user.id).map((id) => me.members.find((m) => m.id === id)?.display_name ?? 'Alguien')
  const who = missing.includes(me.user.id)
    ? others.length
      ? `Ni tú ni ${others.join(' ni ')} tenéis`
      : 'No tienes'
    : `${others.join(' y ')} no ${others.length === 1 ? 'tiene' : 'tienen'}`
  const diff = p.bank_balance ? toCents(p.balance_after_import.amount) - toCents(p.bank_balance.amount) : 0n

  const uncategorizedRows = p.rows.filter(needsCategory)
  const rows =
    filter === 'uncategorized' ? uncategorizedRows : filter === 'skipped' ? p.rows.filter((r) => r.duplicate) : p.rows
  const shown = all ? rows : rows.slice(0, PAGE)

  function choose(line: number, categoryId: string | null) {
    const next = new Map(chosen)
    if (categoryId) next.set(line, categoryId)
    else next.delete(line)
    setChosen(next)
  }

  function categoryCell(r: PreviewRow) {
    if (needsCategory(r)) {
      const picked = chosen.get(r.line) ?? null
      return (
        <CategorySelect
          t={{ category_id: picked, description: r.description }}
          disabled={busy}
          emptyLabel="Elegir categoría"
          onChange={(id) => choose(r.line, id)}
        />
      )
    }
    const tile = transactionTile(r, categoryById)
    return (
      <span className="import-category">
        <CategoryTile icon={tile.icon} tone={tile.tone} size={26} />
        {kindLabel(r, me, categoryById).text}
      </span>
    )
  }

  const blocked = missing.length > 0 && !acceptMissing

  return (
    <>
      <section className="card import-file" aria-label="Archivo">
        <CategoryTile icon="table_view" tone="slate" size={40} />
        <div className="import-file-text">
          <strong>{p.filename}</strong>
          <span className="muted small">Detectado: {detected.join(' · ')}</span>
        </div>
        <Button variant="ghost" size="sm" onClick={onRestart} disabled={busy}>
          Cambiar archivo
        </Button>
      </section>

      <section className="import-counters" aria-label="Resumen de la importación">
        <Counter icon="add_circle" tone="pos" value={counts.news} label={counts.news === 1 ? 'movimiento nuevo' : 'movimientos nuevos'} />
        <Counter icon="wand_stars" tone="accent" value={counts.categorized} label={counts.categorized === 1 ? 'categorizado' : 'categorizados'} />
        <Counter icon="help" tone="warn" value={counts.uncategorized} label="sin categoría" />
        <Counter icon="content_copy" tone="muted" value={counts.duplicates} label="ya importados, se omiten" />
      </section>

      {(p.bank_balance || missing.length > 0 || p.balance_mismatches.length > 0) && (
        <div className="import-notes">
          {p.bank_balance &&
            (diff === 0n ? (
              <p className="import-note ok">
                <Icon name="check_circle" size={18} />
                <span>
                  Tras importar, el saldo de {account?.name ?? 'la cuenta'} coincidirá con el del banco:{' '}
                  <strong className="num">{formatMoney(p.bank_balance)}</strong>
                </span>
              </p>
            ) : (
              <p className="import-note warn">
                <Icon name="warning" size={18} />
                <span>
                  El saldo no cuadrará con el del banco: OpenFinance tendrá {formatMoney(p.balance_after_import)} y el banco dice{' '}
                  {formatMoney(p.bank_balance)} (diferencia{' '}
                  {formatMoney({ amount: centsToAmount(diff), currency: p.bank_balance.currency }, { signed: true })}). Puede faltar
                  un extracto anterior o el saldo inicial no ser correcto.
                </span>
              </p>
            ))}
          {p.balance_mismatches.length > 0 && (
            <p className="import-note warn">
              <Icon name="warning" size={18} />
              <span>
                El propio extracto no cuadra en {plural(p.balance_mismatches.length, 'punto', 'puntos')} (
                {p.balance_mismatches.length === 1 ? 'línea' : 'líneas'} {p.balance_mismatches.map((m) => m.line).join(', ')}):
                puede que falten movimientos.
              </span>
            </p>
          )}
          {missing.length > 0 && (
            <div className="import-note warn">
              <Icon name="credit_card" size={18} />
              <div>
                <p>
                  <strong>{who} guardada la tarjeta con la que se recarga la conjunta.</strong> Sus «Recarga de *NNNN» entrarán
                  como ingreso y no como su aportación. Guardadla en <a href="#ajustes?seccion=cuenta">Ajustes</a> antes de importar, o
                  corregidlas después una a una.
                </p>
                <label className="check">
                  <input type="checkbox" checked={acceptMissing} onChange={(e) => setAcceptMissing(e.target.checked)} /> Importar
                  igualmente
                </label>
              </div>
            </div>
          )}
        </div>
      )}

      <section className="card import-preview" aria-labelledby="import-preview-title">
        <div className="import-preview-head">
          <h2 id="import-preview-title">
            <Icon name="preview" className="accent" /> Vista previa
          </h2>
          <SegmentedControl<Filter>
            label="Qué filas ver"
            size="sm"
            value={filter}
            onChange={(f) => {
              setFilter(f)
              setAll(false)
            }}
            options={[
              { value: 'all', label: 'Todos' },
              { value: 'uncategorized', label: `Sin categoría (${uncategorizedRows.length})` },
              { value: 'skipped', label: `Omitidos (${p.duplicate_count})` },
            ]}
          />
        </div>
        {rows.length === 0 ? (
          <p className="muted import-preview-empty">
            {filter === 'uncategorized'
              ? 'Todos los gastos nuevos tienen categoría.'
              : filter === 'skipped'
                ? 'Nada de este extracto estaba ya importado.'
                : 'El extracto no tiene movimientos que importar.'}
          </p>
        ) : (
          <div className="table-wrap">
            <table className="table import-table">
              <caption className="sr-only">Movimientos del extracto</caption>
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Concepto</th>
                  <th scope="col">Categoría</th>
                  <th scope="col">Estado</th>
                  <th scope="col" className="num">
                    Importe
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.line} className={r.duplicate ? 'dup' : undefined}>
                    <td className="muted nowrap">{formatDate(r.booked_at)}</td>
                    <th scope="row">{r.description}</th>
                    <td>{categoryCell(r)}</td>
                    <td>
                      <Status row={r} chosen={chosen.has(r.line)} />
                    </td>
                    <td className={`num nowrap import-amount${toCents(r.amount.amount) > 0n ? ' pos' : ''}`}>
                      {formatMoney(r.amount, { signed: true })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > PAGE && (
          <p className="import-preview-foot muted small">
            Mostrando {shown.length} de {rows.length}
            {!all && (
              <>
                {' · '}
                <button type="button" className="linkish" onClick={() => setAll(true)}>
                  Ver todos
                </button>
              </>
            )}
          </p>
        )}
        {p.skipped.length > 0 && (
          <details className="import-preview-foot">
            <summary className="small">Filas que no se importan ({p.skipped.length})</summary>
            <ul className="small muted">
              {p.skipped.map((s) => (
                <li key={s.line}>
                  Línea {s.line}: {s.description || '—'} · {s.reason}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="card import-confirm">
        <p className="muted small">
          <Icon name="lock" size={18} /> Se procesa en vuestro servidor. Nada se guarda hasta que confirméis, y podréis deshacerlo.
        </p>
        <Button onClick={onRestart} disabled={busy}>
          Cancelar
        </Button>
        <Button
          variant="primary"
          icon="download_done"
          disabled={busy || p.new_count === 0 || blocked}
          onClick={() => onCommit([...chosen].map(([line, category_id]) => ({ line, category_id })))}
        >
          {p.new_count === 0
            ? 'Nada nuevo que importar'
            : busy
              ? 'Importando…'
              : `Importar ${plural(p.new_count, 'movimiento', 'movimientos')}`}
        </Button>
      </div>
    </>
  )
}
