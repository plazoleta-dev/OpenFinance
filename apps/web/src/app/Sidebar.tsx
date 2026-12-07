import { forwardRef, type Ref } from 'react'
import type { Account } from '../api/client'
import { IconButton } from '../components/Button'
import { Menu } from '../components/Menu'
import { CategoryTile } from '../components/category/CategoryTile'
import type { Tone } from '../components/category/catalog'
import { Icon, type IconName } from '../components/icons/Icon'
import { useHousehold } from './household-context'
import { NAV_OWNER, ROUTES, type RouteId, routeHref } from './router'
import { SearchBox } from './SearchBox'

const PERSON_COLORS = ['var(--person-1)', 'var(--person-2)', 'var(--person-3)']

const INSTITUTIONS: Record<Account['institution'], string> = { revolut: 'Revolut', bankinter: 'Bankinter', other: '' }
const TYPE_ICONS: Record<Account['type'], IconName> = {
  bank: 'account_balance',
  cash: 'payments',
  card: 'credit_card',
  loan: 'request_quote',
  investment: 'trending_up',
}
const KIND_TONES: Record<Account['kind'], Tone> = { joint: 'teal', personal: 'violet', savings: 'blue' }

/** Ficha de una cuenta: la hucha con su cerdito; el resto, según para qué sirve (OF-1005). */
function accountTile(a: Account): { icon: IconName; tone: Tone } {
  return { icon: a.kind === 'savings' ? 'savings' : TYPE_ICONS[a.type], tone: KIND_TONES[a.kind] }
}

const CONFIG: ReadonlyArray<{ id: RouteId; label: string; icon: IconName }> = [
  { id: 'categorias', label: 'Categorías y reglas', icon: 'sell' },
  { id: 'presupuestos', label: 'Presupuestos', icon: 'request_quote' },
  { id: 'exportar', label: 'Exportar datos', icon: 'download' },
]

function current(route: RouteId, id: RouteId): 'page' | 'true' | undefined {
  if (route === id) return 'page'
  return NAV_OWNER[route] === id ? 'true' : undefined
}

/** Iniciales con el color de cada persona; `first` es la posición en el hogar de la primera. */
export function Initials({ names, size, first = 0 }: { names: ReadonlyArray<string>; size?: 'lg'; first?: number }) {
  return (
    <span className={size === 'lg' ? 'avatars lg' : 'avatars'} aria-hidden="true">
      {names.map((n, i) => (
        <span key={`${n}-${i}`} style={{ background: PERSON_COLORS[(first + i) % PERSON_COLORS.length] }}>
          {n.charAt(0).toUpperCase()}
        </span>
      ))}
    </span>
  )
}

/**
 * Barra lateral (OF-1805): marca, bloque del hogar, «Importar extracto», búsqueda, navegación
 * principal, *Cuentas*, *Configuración* y, abajo, quien ha entrado y «Cerrar sesión». En el móvil
 * es el contenido del cajón; `onClose` pone el botón para cerrarlo.
 */
export const Sidebar = forwardRef(function Sidebar(
  {
    route,
    accounts,
    assistant,
    onLogout,
    onClose,
    searchRef,
  }: {
    route: RouteId
    accounts: ReadonlyArray<Account>
    assistant: boolean
    onLogout: () => void
    onClose?: () => void
    searchRef?: Ref<HTMLInputElement>
  },
  ref: Ref<HTMLElement>,
) {
  const { me, uncategorized, hiddenRoutes } = useHousehold()
  const people = me.members.length
  const myIndex = Math.max(0, me.members.findIndex((m) => m.id === me.user.id))
  const go = (hash: string) => () => {
    window.location.hash = hash
  }

  return (
    <nav className="sidebar-nav" aria-label="Principal" ref={ref}>
      <div className="sidebar-brand">
        <span className="brand-mark" aria-hidden="true">
          <Icon name="account_balance_wallet" filled />
        </span>
        <span className="brand-name">OpenFinance</span>
        {onClose && <IconButton icon="close" label="Cerrar menú" className="sidebar-close" onClick={onClose} />}
      </div>

      <Menu
        label="Hogar"
        triggerClassName="household"
        trigger={
          <>
            <Initials names={me.members.map((m) => m.display_name)} />
            <span className="household-text">
              <span className="household-name">{me.household.name}</span>{' '}
              <span className="household-meta">Hogar · {people === 1 ? '1 persona' : `${people} personas`}</span>
            </span>
            <Icon name="unfold_more" size={18} />
          </>
        }
        items={[
          { label: 'Personas', icon: 'group', onSelect: go('#ajustes?seccion=hogar') },
          { label: 'Reparto y viajes', icon: 'call_split', onSelect: go(routeHref('reparto')) },
        ]}
      />

      <a className="import-cta" href="#importar" aria-current={current(route, 'importar')}>
        <Icon name="upload_file" />
        Importar extracto
      </a>

      <SearchBox inputRef={searchRef} />

      <ul className="side-list">
        {ROUTES.map((r) => {
          const state = current(route, r.id)
          return (
            <li key={r.id}>
              <a className="side-item primary" href={routeHref(r.id)} aria-current={state}>
                <Icon name={r.icon} filled={state !== undefined} />
                <span className="side-label">{r.label}</span>
                {r.id === 'movimientos' && uncategorized > 0 && ' '}
                {r.id === 'movimientos' && uncategorized > 0 && (
                  <span className="side-badge">
                    {uncategorized}{' '}
                    <span className="sr-only">por revisar</span>
                  </span>
                )}
              </a>
            </li>
          )
        })}
      </ul>

      {accounts.length > 0 && (
        <section className="side-group" aria-labelledby="side-cuentas">
          <h2 id="side-cuentas" className="side-heading">
            Cuentas
          </h2>
          <ul className="side-list">
            {accounts.map((a) => {
              const tile = accountTile(a)
              return (
                <li key={a.id}>
                  <a className="side-item account" href={routeHref('movimientos', { cuenta: a.id })}>
                    <CategoryTile icon={tile.icon} tone={tile.tone} size={26} />
                    <span className="side-label">{a.name}</span>{' '}
                    {INSTITUTIONS[a.institution] && <span className="side-meta">{INSTITUTIONS[a.institution]}</span>}
                  </a>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section className="side-group" aria-labelledby="side-config">
        <h2 id="side-config" className="side-heading">
          Configuración
        </h2>
        <ul className="side-list">
          {CONFIG.filter((c) => !hiddenRoutes.has(c.id)).map((c) => (
            <li key={c.id}>
              <a className="side-item small" href={routeHref(c.id)} aria-current={current(route, c.id)}>
                <Icon name={c.icon} size={18} />
                <span className="side-label">{c.label}</span>
              </a>
            </li>
          ))}
          <li>
            <a className="side-item small" href="#ajustes" aria-current={current(route, 'ajustes')}>
              <Icon name="settings" size={18} />
              <span className="side-label">Ajustes</span>
            </a>
          </li>
        </ul>
      </section>

      <div className="side-footer">
        {assistant && (
          <a className="side-item small" href="#asistente" aria-current={current(route, 'asistente')}>
            <Icon name="auto_awesome" size={18} />
            <span className="side-label">Asistente</span>
          </a>
        )}
        <div className="side-user">
          <a className="side-user-link" href="#ajustes">
            <Initials names={[me.user.display_name]} size="lg" first={myIndex} />
            <span className="household-text">
              <span className="household-name">{me.user.display_name}</span>{' '}
              <span className="household-meta">Mi cuenta</span>
            </span>
          </a>
          <IconButton icon="logout" label="Cerrar sesión" onClick={onLogout} />
        </div>
      </div>
    </nav>
  )
})
