import { buttonClass } from '../../components/buttonClass'
import { EmptyState } from '../../components/EmptyState'
import { useEffect, useRef, useState } from 'react'
import { ApiError, api, type Account, type Money, type TagCount, type Transaction, type TransactionGroup, type TransactionPage } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { useHashParam } from '../../app/router'
import { BulkActionBar } from '../../components/BulkActionBar'
import { Icon } from '../../components/icons/Icon'
import { ErrorState, Loading } from '../../components/LoadState'
import { PageHeader } from '../../components/PageHeader'
import { Tabs, type TabItem } from '../../components/Tabs'
import { formatMoney } from '../../lib/format'
import { notifyUndoable } from '../../lib/undo'
import { useMediaQuery } from '../../lib/useMediaQuery'
import { MonthPicker } from '../insights/common'
import { ManualForm } from './ManualForm'
import { Reconcile } from './Reconcile'
import { TransactionDetail } from './TransactionDetail'
import { TransactionRows } from './TransactionRows'

type TabId = 'todos' | 'revisar' | 'gastos' | 'ingresos' | 'traspasos'

const TABS: ReadonlyArray<Omit<TabItem, 'href'> & { id: TabId }> = [
  { id: 'todos', label: 'Todos', icon: 'format_list_bulleted' },
  { id: 'revisar', label: 'Por revisar', icon: 'pending_actions' },
  { id: 'gastos', label: 'Gastos', icon: 'north_east' },
  { id: 'ingresos', label: 'Ingresos', icon: 'south_west' },
  { id: 'traspasos', label: 'Traspasos y hucha', icon: 'swap_horiz' },
]

const KIND_OF: Partial<Record<TabId, TransactionGroup>> = { gastos: 'expense', ingresos: 'income', traspasos: 'transfer' }

/** La dirección de una pestaña: los demás filtros se conservan. */
function tabHref(tab: TabId): string {
  const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  params.delete('tipo')
  params.delete('sin')
  if (tab === 'revisar') params.set('sin', '1')
  else if (tab !== 'todos') params.set('tipo', tab)
  const qs = params.toString()
  return `#movimientos${qs ? `?${qs}` : ''}`
}

type Result = { key: string; page?: TransactionPage; rows?: Transaction[]; days?: Map<string, Money>; error?: string }

const dayMap = (page: TransactionPage, into = new Map<string, Money>()) => {
  for (const d of page.days) into.set(d.date, d.total)
  return into
}

/**
 * Movimientos (OF-1809): pestañas por tipo y «Por revisar», filtros en la URL, lo que entra y
 * sale, la lista agrupada por día con su total, selección de varios con su barra de acciones y el
 * panel de detalle a la derecha (encima de la lista en el móvil).
 */
export function TransactionsPage() {
  const { me, categories, categoryById, uncategorized, refreshUncategorized, notify, month } = useHousehold()
  // Los filtros viven en la URL (OF-801): una búsqueda se comparte y sobrevive a recargar.
  const [tipoParam] = useHashParam('tipo')
  const [allParam, setAllParam] = useHashParam('todos')
  const [qParam, setQParam] = useHashParam('q')
  const [sinParam] = useHashParam('sin')
  const [accountParam, setAccountParam] = useHashParam('cuenta')
  const [categoryParam, setCategoryParam] = useHashParam('categoria')
  const [tagParam, setTagParam] = useHashParam('etiqueta')
  const [pendingParam, setPendingParam] = useHashParam('sinrevisar')
  const onlyUncategorized = sinParam === '1'
  const tab: TabId = onlyUncategorized ? 'revisar' : tipoParam && tipoParam in KIND_OF ? (tipoParam as TabId) : 'todos'
  const onlyUnreviewed = pendingParam === '1'
  const tag = tagParam ?? ''
  const allMonths = allParam === '1'
  const accountId = accountParam ?? ''
  const categoryId = categoryParam ?? ''
  const extras = [tag, onlyUnreviewed, allMonths].filter(Boolean).length
  const [showExtras, setShowExtras] = useState(extras > 0)
  // El cuadro de texto es local para escribir sin saltos; la URL se actualiza tras una pausa.
  const [q, setQ] = useState(qParam ?? '')
  const debouncedQ = (qParam ?? '').trim()
  const [accounts, setAccounts] = useState<Account[]>([])
  const [tagList, setTagList] = useState<TagCount[]>([])
  const selectedAccount = accounts.find((a) => a.id === accountId)
  const [version, setVersion] = useState(0)
  const [pending, setPending] = useState<string | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [showManual, setShowManual] = useState(false)
  const narrow = useMediaQuery('(max-width: 1099px)')

  // Lo último que este cuadro escribió en la URL: si `q` cambia desde fuera (la búsqueda de la
  // barra lateral, OF-1805), el cuadro lo recoge; si es su propio eco, no pisa lo que se escribe.
  const sentQ = useRef(qParam ?? '')
  useEffect(() => {
    const t = setTimeout(() => {
      sentQ.current = q.trim()
      setQParam(q.trim() || null)
    }, 250)
    return () => clearTimeout(t)
  }, [q, setQParam])
  useEffect(() => {
    const external = qParam ?? ''
    if (external !== sentQ.current) {
      sentQ.current = external
      setQ(external)
    }
  }, [qParam])

  useEffect(() => {
    const controller = new AbortController()
    api.accounts(controller.signal).then(setAccounts, () => undefined) // los nombres de cuenta son opcionales
    api.tags(controller.signal).then(setTagList, () => undefined) // el filtro por etiqueta es opcional
    return () => controller.abort()
  }, [version])

  const query = {
    month: allMonths || onlyUncategorized ? undefined : month,
    q: debouncedQ || undefined,
    uncategorized: onlyUncategorized,
    account_id: accountId || undefined,
    category_id: onlyUncategorized ? undefined : categoryId || undefined,
    tag: tag || undefined,
    reviewed: onlyUnreviewed ? ('false' as const) : undefined,
    kind: KIND_OF[tab],
  }
  // La clave lleva la consulta tal cual: la búsqueda puede contener cualquier carácter.
  const filterKey = JSON.stringify(query)
  const key = JSON.stringify([query, version])

  useEffect(() => {
    const controller = new AbortController()
    api
      .transactionsPage((JSON.parse(key) as [typeof query, number])[0], controller.signal)
      .then((page) => setResult({ key, page, rows: page.items, days: dayMap(page) }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        const error = err instanceof ApiError ? err.message : 'No se han podido cargar los movimientos'
        setResult({ key, error })
      })
    return () => controller.abort()
  }, [key])

  const current = result?.key === key ? result : null
  // Mientras llega la consulta nueva se siguen viendo las filas anteriores, atenuadas y sin
  // poder editarse, para evitar parpadeos sin permitir cambios sobre datos desactualizados.
  const stale = !current
  const shown = current ?? (!result?.error ? result : null)
  const rows = shown?.rows ?? null
  const error = current?.error ?? null
  const page = current?.page ?? null
  const nextCursor = page?.next_cursor ?? null

  // La selección es de un filtro: al cambiarlo, se vacía.
  const [selection, setSelection] = useState<{ key: string; ids: Set<string> }>({ key: filterKey, ids: new Set() })
  const selected = selection.key === filterKey ? selection.ids : new Set<string>()
  const chosen = (rows ?? []).filter((t) => selected.has(t.id))
  const chosenExpenses = chosen.filter((t) => t.kind === 'expense')
  const [bulkCategory, setBulkCategory] = useState('')
  const setSelected = (ids: Set<string>) => setSelection({ key: filterKey, ids })

  function toggle(id: string) {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelected(next)
  }

  // El detalle: al cerrarlo, el foco vuelve a la fila que lo abrió.
  const [openId, setOpenId] = useState<string | null>(null)
  const opener = useRef<string | null>(null)
  const openT = openId ? (rows?.find((t) => t.id === openId) ?? null) : null
  function openDetail(id: string) {
    opener.current = id
    setOpenId((cur) => (cur === id ? null : id))
  }
  useEffect(() => {
    if (openId !== null || !opener.current) return
    document.getElementById(`tx-open-${opener.current}`)?.focus()
    opener.current = null
  }, [openId])

  async function loadMore() {
    if (!current || !nextCursor) return
    setLoadingMore(true)
    try {
      const more = await api.transactionsPage({ ...query, cursor: nextCursor })
      setResult((r) => {
        if (!r || r.key !== key || !r.rows) return r
        const seen = new Set(r.rows.map((t) => t.id))
        return { ...r, page: more, rows: [...r.rows, ...more.items.filter((t) => !seen.has(t.id))], days: dayMap(more, new Map(r.days)) }
      })
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se han podido cargar más movimientos')
    } finally {
      setLoadingMore(false)
    }
  }

  function refresh() {
    setVersion((v) => v + 1)
    refreshUncategorized()
  }
  const undoable = (message: string, op: string | null) => {
    notifyUndoable(notify, me, message, op, refresh)
    refresh()
  }

  /** Sustituye una fila con lo que devuelve la API, sin volver a pedir la lista (OF-803). */
  function replaceRow(updated: Transaction) {
    setResult((r) => (r?.rows ? { ...r, rows: r.rows.map((t) => (t.id === updated.id ? updated : t)) } : r))
  }

  async function changeCategory(t: Transaction, category: string | null, learn = true) {
    setPending(t.id)
    try {
      const r = await api.categorize(t.id, category, learn)
      const c = category ? categoryById.get(category) : undefined
      const message =
        r.rule && c
          ? `Regla guardada: «${r.rule.merchant}» → ${c.name}${r.also_categorized ? ` · ${r.also_categorized} más clasificados` : ''}`
          : c
            ? `Categoría: ${c.name}`
            : 'Categoría quitada'
      notifyUndoable(notify, me, message, r.operation_id, refresh)
      // Si la regla ha clasificado más movimientos, o la fila ya no cumple el filtro, hay que
      // volver a pedir; si no, basta con cambiar esta fila.
      if (r.also_categorized > 0 || onlyUncategorized || categoryId) refresh()
      else {
        replaceRow(r.transaction)
        refreshUncategorized()
      }
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido cambiar la categoría')
    } finally {
      setPending(null)
    }
  }

  async function categorizeChosen() {
    if (chosenExpenses.length === 0 || !bulkCategory) return
    try {
      const r = await api.categorizeMany(
        chosenExpenses.map((t) => t.id),
        bulkCategory,
      )
      const name = categoryById.get(bulkCategory)?.name ?? 'categoría'
      notifyUndoable(notify, me, `${r.updated} ${r.updated === 1 ? 'gasto' : 'gastos'} → ${name}`, r.operation_id, refresh)
      setSelected(new Set())
      refresh()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido clasificar')
    }
  }

  async function reviewChosen() {
    if (chosen.length === 0) return
    try {
      const r = await api.reviewTransactions(
        chosen.map((t) => t.id),
        true,
      )
      setSelected(new Set())
      undoable(chosen.length === 1 ? '1 movimiento marcado como revisado' : `${chosen.length} movimientos marcados como revisados`, r.operation_id)
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido marcar')
    }
  }

  async function deleteManual(t: Transaction) {
    try {
      const r = await api.deleteManual(t.id)
      setOpenId(null)
      undoable(`Borrado: ${t.description}`, r.operation_id)
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido borrar')
    }
  }

  const tabs: TabItem[] = TABS.map((t) => ({
    ...t,
    href: tabHref(t.id),
    ...(t.id === 'revisar'
      ? { count: uncategorized, countTone: 'warn' as const }
      : t.id === tab && page
        ? { count: page.count }
        : {}),
  }))
  const allChecked = rows !== null && rows.length > 0 && chosen.length === rows.length
  const modal = narrow && openT !== null

  return (
    <section className="transactions">
      <PageHeader
        eyebrow={
          <>
            {selectedAccount ? selectedAccount.name : 'Todas tus cuentas'}
            {allMonths && !onlyUncategorized && ' · todos los meses'}
            {onlyUncategorized && ' · todos los meses'}
          </>
        }
        title="Movimientos"
      >
        <button className="btn" type="button" onClick={() => setShowManual((v) => !v)} aria-expanded={showManual}>
          <Icon name="add" size={18} /> Añadir a mano
        </button>
        <MonthPicker disabled={allMonths || onlyUncategorized} />
      </PageHeader>

      {showManual && (
        <ManualForm
          accounts={accounts}
          onClose={() => setShowManual(false)}
          onSaved={(r) => {
            setShowManual(false)
            undoable(`Añadido: ${r.transaction.description}`, r.operation_id)
          }}
        />
      )}

      <Tabs label="Vistas" items={tabs} current={tab} />

      <div className="tx-filters">
        <label className="search-field">
          <Icon name="search" size={18} />
          <span className="sr-only">Buscar</span>
          <input type="search" placeholder="Buscar concepto" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label className="filter-select">
          <Icon name="account_balance" size={18} />
          <span className="sr-only">Cuenta</span>
          <select value={accountId} onChange={(e) => setAccountParam(e.target.value || null)}>
            <option value="">Todas las cuentas</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        {!onlyUncategorized && (
          <label className="filter-select">
            <Icon name="sell" size={18} />
            <span className="sr-only">Categoría</span>
            <select value={categoryId} onChange={(e) => setCategoryParam(e.target.value || null)}>
              <option value="">Todas las categorías</option>
              {categories
                .filter((c) => !c.hidden || c.id === categoryId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        <button type="button" className="filter-more" aria-expanded={showExtras} aria-controls="tx-extra-filters" onClick={() => setShowExtras((v) => !v)}>
          <Icon name="filter_list" size={18} /> Filtro{extras > 0 && ` (${extras})`}
        </button>
        {page && (
          <p className="tx-totals num" aria-label="Totales del filtro">
            <span>
              <Icon name="south_west" size={16} className="pos" /> Entradas <strong className="pos">{formatMoney(page.inflow, { signed: true })}</strong>
            </span>{' '}
            <span>
              <Icon name="north_east" size={16} /> Salidas <strong>{formatMoney(page.outflow, { signed: true })}</strong>
            </span>{' '}
            <span>
              Neto <strong>{formatMoney(page.total, { signed: true })}</strong>
            </span>
          </p>
        )}
      </div>
      {showExtras && (
        <div className="tx-filters extra" id="tx-extra-filters">
          {(tagList.length > 0 || tag) && (
            <select className="field" aria-label="Etiqueta" value={tag} onChange={(e) => setTagParam(e.target.value || null)}>
              <option value="">Todas las etiquetas</option>
              {tagList.map((x) => (
                <option key={x.tag} value={x.tag}>
                  #{x.tag} ({x.count})
                </option>
              ))}
            </select>
          )}
          <label className="small">
            <input type="checkbox" checked={onlyUnreviewed} onChange={(e) => setPendingParam(e.target.checked ? '1' : null)} /> Solo sin revisar con el banco
          </label>
          {!onlyUncategorized && (
            <label className="small">
              <input type="checkbox" checked={allMonths} onChange={(e) => setAllParam(e.target.checked ? '1' : null)} /> Todos los meses
            </label>
          )}
        </div>
      )}

      {selectedAccount && (
        <div className="card account-strip">
          <span>
            <strong>{selectedAccount.name}</strong>{' '}
            <span className="muted">
              · saldo <strong className="num">{formatMoney(selectedAccount.balance)}</strong>
            </span>
          </span>
          <Reconcile key={selectedAccount.id} account={selectedAccount} />
        </div>
      )}

      <div className={openT ? 'tx-layout with-panel' : 'tx-layout'}>
        <div className={`card tx-card${stale ? ' stale' : ''}`} aria-busy={stale} inert={modal || undefined}>
          <BulkActionBar count={chosen.length} onClear={() => setSelected(new Set())}>
            <select className="field" aria-label="Categoría para los seleccionados" value={bulkCategory} onChange={(e) => setBulkCategory(e.target.value)}>
              <option value="">Elige categoría…</option>
              {categories
                .filter((c) => !c.hidden)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
            <button
              className="btn primary"
              type="button"
              disabled={!bulkCategory || chosenExpenses.length === 0}
              title={chosenExpenses.length === 0 ? 'Solo los gastos llevan categoría' : undefined}
              onClick={() => void categorizeChosen()}
            >
              <Icon name="sell" size={18} /> Asignar categoría
            </button>
            <button className="btn" type="button" onClick={() => void reviewChosen()}>
              <Icon name="done_all" size={18} /> Marcar como revisado
            </button>
          </BulkActionBar>
          {chosen.length > 0 && chosenExpenses.length < chosen.length && (
            <p className="small muted bulk-note">La categoría solo se pone a los gastos; no aprende reglas.</p>
          )}
          {error && <ErrorState message={error} onRetry={() => setVersion((v) => v + 1)} />}
          {!error && rows === null && <Loading />}
          {rows && rows.length === 0 && (
            onlyUncategorized ? (
              <EmptyState icon="check_circle" title="Todos los gastos tienen categoría." />
            ) : (
              <EmptyState
                icon="search"
                title="No hay movimientos con estos filtros."
                action={
                  <a className={buttonClass('secondary')} href="#importar">
                    Importar un extracto
                  </a>
                }
              />
            )
          )}
          {rows && rows.length > 0 && (
            <>
              <label className="tx-select-all small">
                <input type="checkbox" checked={allChecked} onChange={(e) => setSelected(new Set(e.target.checked ? rows.map((t) => t.id) : []))} />{' '}
                Seleccionar todos los que se ven
              </label>
              <TransactionRows
                rows={rows}
                days={shown?.days ?? new Map()}
                me={me}
                accounts={accounts}
                selected={selected}
                onToggle={toggle}
                openId={openT ? openT.id : null}
                onOpen={openDetail}
                locked={stale || pending !== null}
                onCategory={(t, id) => void changeCategory(t, id)}
              />
            </>
          )}
          {page && rows && rows.length > 0 && (
            <div className="tx-foot">
              <p className="small muted">
                {nextCursor ? `Mostrando ${rows.length} de ${page.count} movimientos` : `${page.count} movimientos`}
                {page.other_currencies.length > 0 && ` · los totales no cuentan ${page.other_currencies.join(', ')}`}
              </p>
              {nextCursor && (
                <button className="btn" type="button" disabled={loadingMore} onClick={() => void loadMore()}>
                  {loadingMore ? 'Cargando…' : 'Cargar más'}
                </button>
              )}
            </div>
          )}
        </div>

        {openT && (
          <TransactionDetail
            key={`${openT.id}|${openT.kind}|${openT.member_id}|${openT.note}|${openT.tags.join()}|${openT.parts.length}|${openT.transfer_peer_id}|${openT.reviewed}|${openT.attachment_count}`}
            t={openT}
            version={version}
            accounts={accounts}
            modal={modal}
            locked={stale || pending !== null}
            onCategory={(t, id, learn) => void changeCategory(t, id, learn)}
            onClose={() => setOpenId(null)}
            onDelete={openT.source === 'manual' ? () => void deleteManual(openT) : undefined}
            onChanged={undoable}
            onTagsSaved={(op) => undoable('Etiquetas guardadas', op)}
            onSaved={(r) => undoable('Movimiento corregido', r.operation_id)}
          />
        )}
      </div>
    </section>
  )
}
