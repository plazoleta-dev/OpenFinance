import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { api, type Account } from '../api/client'
import { Tabs } from '../components/Tabs'
import { Icon } from '../components/icons/Icon'
import { UpdateNotice } from '../features/updates/UpdateNotice'
import { useHousehold } from './household-context'
import { NAV_OWNER, ROUTES, type RouteId, SECTION_TABS, TITLES, routeHref, useSharedParamsKey } from './router'
import { Sidebar } from './Sidebar'

/** A partir de este ancho la barra lateral está siempre a la vista; por debajo es un cajón. */
const DESKTOP = '(min-width: 1024px)'
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, summary, [tabindex]:not([tabindex="-1"])'

function isDesktop(): boolean {
  return typeof window.matchMedia !== 'function' || window.matchMedia(DESKTOP).matches
}

const SECTION_LABELS: Partial<Record<RouteId, string>> = {
  analisis: 'Análisis',
  objetivos: 'Objetivos y ahorro',
  categorias: 'Categorías y reglas',
}

/** Una pantalla de un módulo desactivado en el hogar (OF-1906): sus datos siguen ahí. */
function ModuleOff({ route }: { route: RouteId }) {
  const { modules, me } = useHousehold()
  const module = modules.find((m) => m.web_routes.includes(route))
  return (
    <section className="card stack" aria-labelledby="modulo-desactivado">
      <h1 id="modulo-desactivado">{TITLES[route]}</h1>
      <p>
        El módulo <strong>{module?.name ?? route}</strong> está desactivado en este hogar. No se ha borrado nada: al activarlo vuelve
        todo como estaba.
      </p>
      {me.role === 'owner' ? (
        <p>
          <a href="#ajustes?seccion=modulos">Ir a Ajustes › Módulos</a>
        </p>
      ) : (
        <p className="small muted">Solo quien administra el hogar puede activarlo, en Ajustes › Módulos.</p>
      )}
    </section>
  )
}

/**
 * Armazón de la aplicación (OF-1805): barra lateral en el escritorio; en el móvil y la tableta
 * (< 1024 px), barra superior con el botón de menú, la barra lateral como cajón y una barra
 * inferior con las cuatro secciones principales.
 */
export function Shell({ route, onLogout, children }: { route: RouteId; onLogout: () => void; children: ReactNode }) {
  const { me, uncategorized, notify, hiddenRoutes } = useHousehold()
  useSharedParamsKey() // los enlaces conservan el mes y la vista elegidos
  const main = useRef<HTMLElement>(null)
  // La pantalla en la que ya está el foco: al cargar no se mueve (OF-1819; en desarrollo React
  // ejecuta el efecto dos veces y un simple «primera vez» lo movía igualmente).
  const shown = useRef(route)
  const menuButton = useRef<HTMLButtonElement>(null)
  const drawer = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const focusOnOpen = useRef<'close' | 'search'>('close')
  const returnFocus = useRef(false)
  // El cajón se abre sobre una pantalla: al navegar a otra queda cerrado sin hacer nada más.
  const [openOn, setOpenOn] = useState<RouteId | null>(null)
  const open = openOn === route
  const [accounts, setAccounts] = useState<Account[]>([])
  const [assistant, setAssistant] = useState(false)
  const inSettings = route === 'ajustes'

  // Cada pantalla pone su título a la pestaña y, al navegar, el foco pasa a su contenido para que
  // un lector de pantalla anuncie el cambio y el teclado no se quede en el menú (OF-804).
  useEffect(() => {
    document.title = `${TITLES[route]} · OpenFinance`
    if (shown.current === route) return
    shown.current = route
    main.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [route])

  // Las cuentas se crean y renombran en Ajustes: se vuelven a leer al entrar y al salir.
  useEffect(() => {
    const controller = new AbortController()
    api.accounts(controller.signal).then(setAccounts, () => undefined) // la lista es orientativa
    return () => controller.abort()
  }, [inSettings])

  useEffect(() => {
    const controller = new AbortController()
    api.assistant(controller.signal).then((a) => setAssistant(a.enabled), () => undefined)
    return () => controller.abort()
  }, [])

  const close = useCallback((toButton: boolean) => {
    returnFocus.current = toButton
    setOpenOn(null)
  }, [])

  // Al abrir, el foco entra en el cajón; si la pantalla se ensancha, el cajón deja de serlo. Al
  // cerrar vuelve al botón ya pintado sin `inert`: antes el navegador no lo deja enfocar.
  useEffect(() => {
    if (!open) {
      if (returnFocus.current) menuButton.current?.focus()
      returnFocus.current = false
      return
    }
    const target = focusOnOpen.current === 'search' ? search.current : drawer.current?.querySelector<HTMLElement>('.sidebar-close')
    target?.focus()
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(DESKTOP)
    const onChange = () => mq.matches && setOpenOn(null)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [open])

  // ⌘K / Ctrl K: a la búsqueda de movimientos desde cualquier pantalla.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== 'k') return
      e.preventDefault()
      if (isDesktop()) {
        search.current?.focus()
        search.current?.select()
      } else {
        focusOnOpen.current = 'search'
        setOpenOn(route)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [route])

  // El cajón es modal: Escape lo cierra y el Tab da la vuelta dentro de él.
  function onDrawerKey(e: KeyboardEvent<HTMLDivElement>) {
    if (!open || e.defaultPrevented) return
    if (e.key === 'Escape') {
      e.preventDefault()
      close(true)
      return
    }
    if (e.key !== 'Tab' || !drawer.current) return
    const items = [...drawer.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest('[inert]'))
    if (items.length === 0) return
    const firstItem = items[0]
    const lastItem = items[items.length - 1]
    if (e.shiftKey && document.activeElement === firstItem) {
      e.preventDefault()
      lastItem.focus()
    } else if (!e.shiftKey && document.activeElement === lastItem) {
      e.preventDefault()
      firstItem.focus()
    }
  }

  async function logout() {
    try {
      await api.logout()
      onLogout()
    } catch {
      notify('No se ha podido cerrar la sesión. Inténtalo de nuevo.')
    }
  }

  const owner = NAV_OWNER[route]
  const tabs = SECTION_TABS[owner]

  return (
    <div className={open ? 'app drawer-open' : 'app'}>
      <a
        className="skip-link"
        href="#contenido"
        onClick={(e) => {
          e.preventDefault()
          main.current?.focus()
        }}
      >
        Saltar al contenido
      </a>
      <header className="mobile-top" inert={open}>
        <button
          ref={menuButton}
          type="button"
          className="icon-btn"
          aria-label="Abrir menú"
          title="Abrir menú"
          aria-expanded={open}
          aria-controls="barra-lateral"
          onClick={() => {
            focusOnOpen.current = 'close'
            setOpenOn(route)
          }}
        >
          <Icon name="menu" />
        </button>
        <span className="brand-mark" aria-hidden="true">
          <Icon name="account_balance_wallet" filled size={18} />
        </span>
        <span className="brand-name">OpenFinance</span>
        <span className="mobile-top-household">{me.household.name}</span>
      </header>

      <div
        id="barra-lateral"
        className="sidebar"
        ref={drawer}
        onKeyDown={onDrawerKey}
        {...(open ? { role: 'dialog', 'aria-modal': true, 'aria-label': 'Menú' } : {})}
      >
        <Sidebar
          route={route}
          accounts={accounts}
          assistant={assistant}
          onLogout={() => void logout()}
          onClose={open ? () => close(true) : undefined}
          searchRef={search}
        />
      </div>
      {open && <div className="scrim" aria-hidden="true" onClick={() => close(true)} />}

      <main id="contenido" tabIndex={-1} ref={main} inert={open}>
        {me.role === 'viewer' && (
          <p className="notice" role="status">
            <Icon name="info" size={18} className="accent" />
            Tu rol en este hogar solo permite leer: puedes mirar todo, pero no cambiar datos.
          </p>
        )}
        <UpdateNotice />
        {tabs && (
          <Tabs
            label={SECTION_LABELS[owner] ?? TITLES[owner]}
            items={tabs.filter((t) => !hiddenRoutes.has(t.id)).map((t) => ({ id: t.id, label: t.label, href: routeHref(t.id) }))}
            current={route}
          />
        )}
        {hiddenRoutes.has(route) ? <ModuleOff route={route} /> : children}
      </main>

      <nav className="bottom-nav" aria-label="Secciones" inert={open}>
        {ROUTES.map((r) => {
          const here = owner === r.id
          return (
            <a key={r.id} href={routeHref(r.id)} aria-current={route === r.id ? 'page' : here ? 'true' : undefined}>
              <Icon name={r.icon} filled={here} />
              {r.short === r.label ? (
                <span className="bottom-label">{r.label}</span>
              ) : (
                <>
                  <span className="bottom-label" aria-hidden="true">
                    {r.short}
                  </span>
                  <span className="sr-only">{r.label}</span>
                </>
              )}
              {r.id === 'movimientos' && uncategorized > 0 && ' '}
              {r.id === 'movimientos' && uncategorized > 0 && (
                <span className="side-badge">
                  {uncategorized}{' '}
                  <span className="sr-only">por revisar</span>
                </span>
              )}
            </a>
          )
        })}
      </nav>
    </div>
  )
}
