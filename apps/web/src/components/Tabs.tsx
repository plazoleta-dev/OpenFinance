import { Icon, type IconName } from './icons/Icon'

export type TabItem = {
  id: string
  label: string
  href: string
  icon?: IconName
  count?: number
  /** `warn`: el contador en naranja, como «Por revisar». */
  countTone?: 'muted' | 'warn'
}

/**
 * Pestañas de vistas de una pantalla (OF-1804). Cada vista tiene su dirección (cambia los
 * parámetros del hash), así que son enlaces y la actual lleva `aria-current="page"`.
 */
export function Tabs({ label, items, current }: { label: string; items: ReadonlyArray<TabItem>; current: string }) {
  return (
    <nav className="tabs" aria-label={label}>
      {items.map((t) => (
        <a key={t.id} href={t.href} aria-current={t.id === current ? 'page' : undefined}>
          {t.icon && <Icon name={t.icon} size={18} />}
          {t.label}
          {t.count !== undefined && ' '}
          {t.count !== undefined && <span className={`tab-count ${t.countTone ?? 'muted'}`}>{t.count}</span>}
        </a>
      ))}
    </nav>
  )
}
