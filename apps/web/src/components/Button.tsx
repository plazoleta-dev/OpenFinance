import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { buttonClass, type ButtonSize, type ButtonVariant } from './buttonClass'
import { Icon, type IconName } from './icons/Icon'

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Icono delante del texto. */
  icon?: IconName
  children?: ReactNode
}

/**
 * Botón (OF-1804): principal, secundario, discreto o de borrar. Siempre `type="button"` salvo que
 * se pida `submit`. Un botón de solo icono es `IconButton`, que exige `label`.
 */
export function Button({ variant = 'secondary', size = 'md', icon, className, type = 'button', children, ...rest }: Props) {
  return (
    <button type={type} className={buttonClass(variant, size, className)} {...rest}>
      {icon && <Icon name={icon} size={size === 'sm' ? 16 : 18} />}
      {children}
    </button>
  )
}

/** Botón de solo icono: `label` es su nombre accesible y su `title`. */
export function IconButton({
  icon,
  label,
  className,
  type = 'button',
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> & { icon: IconName; label: string }) {
  return (
    <button type={type} className={className ? `icon-btn ${className}` : 'icon-btn'} aria-label={label} title={label} {...rest}>
      <Icon name={icon} />
    </button>
  )
}
