import { Icon, type IconSize } from '../icons/Icon'
import type { CatalogIcon, Tone } from './catalog'

/**
 * Glifo de una categoría (o de un objetivo o evento) en el color de su tono, para ir junto al
 * nombre en una línea de texto (OF-1803). Dentro de una ficha, `CategoryTile`.
 */
export function CategoryIcon({ icon, tone = 'slate', size = 16 }: { icon: CatalogIcon | 'help'; tone?: Tone; size?: IconSize }) {
  return (
    <span className="cat-icon" style={{ color: `var(--cat-${tone}-fg)` }}>
      <Icon name={icon} filled size={size} />
    </span>
  )
}
