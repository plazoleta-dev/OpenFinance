import type { ReactNode } from 'react'
import { CategoryTile } from './category/CategoryTile'
import type { CatalogIcon, Tone } from './category/catalog'
import type { IconName } from './icons/Icon'

/**
 * Tarjeta de indicador (OF-1804): etiqueta con ficha, cifra grande en cifras tabulares, una línea
 * de contexto y, opcionalmente, una barra y su pie. La cifra llega ya formateada.
 */
export function KpiCard({
  label,
  icon,
  tone = 'slate',
  value,
  valueTone,
  detail,
  bar,
  footer,
}: {
  label: string
  icon: CatalogIcon | Extract<IconName, 'help'>
  tone?: Tone
  value: string
  valueTone?: 'pos' | 'neg'
  detail?: ReactNode
  bar?: ReactNode
  footer?: ReactNode
}) {
  return (
    <article className="card kpi-card" aria-label={label}>
      <span className="kpi-label">
        <CategoryTile icon={icon} tone={tone} />
        {label}
      </span>
      <span className={valueTone ? `kpi-value ${valueTone}` : 'kpi-value'}>{value}</span>
      {detail && <span className="kpi-detail">{detail}</span>}
      {bar}
      {footer && <span className="kpi-detail">{footer}</span>}
    </article>
  )
}
