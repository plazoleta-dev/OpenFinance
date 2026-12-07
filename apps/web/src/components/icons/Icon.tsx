import { PATHS, type IconName } from './paths.generated'

export type { IconName }

export type IconSize = 14 | 16 | 18 | 20 | 22 | 24

/**
 * Icono de Material Symbols Rounded en línea (OF-1802). Contorno por defecto; `filled` para el
 * elemento activo y dentro de las fichas. Es decorativo (`aria-hidden`) salvo que lleve `label`:
 * un botón de solo icono pone su `aria-label` en el botón, no aquí.
 */
export function Icon({
  name,
  filled = false,
  size = 20,
  label,
  className,
}: {
  name: IconName
  filled?: boolean
  size?: IconSize
  label?: string
  className?: string
}) {
  const [outline, fill] = PATHS[name]
  return (
    <svg
      className={className ? `icon ${className}` : 'icon'}
      viewBox="0 -960 960 960"
      width={size}
      height={size}
      focusable="false"
      data-icon={name}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <path d={filled ? fill : outline} />
    </svg>
  )
}
