import { Icon, type IconSize } from '../icons/Icon'
import type { CatalogIcon, Tone } from './catalog'

/**
 * Icono de una categoría (o de un objetivo o evento) con los tonos de su color de la paleta
 * (OF-1803). `tile` lo pone dentro de una ficha cuadrada con el fondo del tono; sin `tile`, solo
 * el glifo, para ir junto al nombre. Siempre decorativo: el nombre va al lado en texto.
 */
export function CategoryIcon({
  icon,
  tone = 'slate',
  tile = false,
  size = tile ? 18 : 16,
}: {
  icon: CatalogIcon | 'help'
  tone?: Tone
  tile?: boolean
  size?: IconSize
}) {
  return (
    <span
      className={tile ? 'cat-icon tile' : 'cat-icon'}
      style={{ color: `var(--cat-${tone}-fg)`, ...(tile ? { background: `var(--cat-${tone}-bg)` } : {}) }}
    >
      <Icon name={icon} filled size={size} />
    </span>
  )
}
