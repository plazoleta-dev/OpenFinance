import { useId, type ReactNode } from 'react'
import { Icon, type IconName } from './icons/Icon'

/**
 * Tarjeta (OF-1804): superficie con borde y radio de 14 px. Con `title` es una sección con nombre
 * (su `h2`), un icono de acento opcional y acciones a la derecha (un enlace, un menú).
 */
export function Card({
  title,
  icon,
  subtitle,
  actions,
  className,
  children,
}: {
  title?: string
  icon?: IconName
  subtitle?: ReactNode
  actions?: ReactNode
  className?: string
  children?: ReactNode
}) {
  const id = useId()
  const cls = className ? `card ${className}` : 'card'
  if (!title) return <div className={cls}>{children}</div>
  return (
    <section className={cls} aria-labelledby={id}>
      <div className="card-head">
        <div>
          <h2 id={id}>
            {icon && <Icon name={icon} className="accent" />}
            {title}
          </h2>
          {subtitle && <p className="card-sub">{subtitle}</p>}
        </div>
        {actions && <div className="card-actions">{actions}</div>}
      </div>
      {children}
    </section>
  )
}
