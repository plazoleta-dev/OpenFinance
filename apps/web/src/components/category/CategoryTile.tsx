import { Icon } from '../icons/Icon'
import type { CatalogIcon, Tone } from './catalog'

/**
 * Ficha de categoría (OF-1804): icono relleno sobre el fondo del tono, de 32 px (filas, tarjetas)
 * o 40 px (detalle). Decorativa: el nombre va al lado en texto.
 */
export function CategoryTile({
  icon,
  tone = 'slate',
  size = 32,
}: {
  icon: CatalogIcon | 'help'
  tone?: Tone
  size?: 32 | 40
}) {
  return (
    <span
      className={size === 40 ? 'cat-tile lg' : 'cat-tile'}
      style={{ background: `var(--cat-${tone}-bg)`, color: `var(--cat-${tone}-fg)` }}
    >
      <Icon name={icon} filled size={size === 40 ? 22 : 18} />
    </span>
  )
}
