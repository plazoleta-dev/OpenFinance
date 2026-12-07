import { Icon, type IconName } from '../icons/Icon'
import type { Tone } from './catalog'

const CLASS = { 26: 'cat-tile sm', 32: 'cat-tile', 40: 'cat-tile lg' } as const
const GLYPH = { 26: 16, 32: 18, 40: 22 } as const

/**
 * Ficha de categoría (OF-1804): icono relleno sobre el fondo del tono, de 26 px (cuentas de la
 * barra lateral, OF-1805), 32 px (filas, tarjetas) o 40 px (detalle). Decorativa: el nombre va al
 * lado en texto.
 */
export function CategoryTile({ icon, tone = 'slate', size = 32 }: { icon: IconName; tone?: Tone; size?: 26 | 32 | 40 }) {
  return (
    <span className={CLASS[size]} style={{ background: `var(--cat-${tone}-bg)`, color: `var(--cat-${tone}-fg)` }}>
      <Icon name={icon} filled size={GLYPH[size]} />
    </span>
  )
}
