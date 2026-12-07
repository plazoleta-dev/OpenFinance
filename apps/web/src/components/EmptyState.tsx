import type { ReactNode } from 'react'
import { Icon, type IconName } from './icons/Icon'

/** Estado vacío (OF-1804): icono, una frase de qué pasa y, si la hay, la acción que lo resuelve. */
export function EmptyState({
  icon = 'inbox',
  title,
  children,
  action,
}: {
  icon?: IconName
  title: string
  children?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon name={icon} size={24} />
      </span>
      <p className="empty-title">{title}</p>
      {children && <div className="empty-text">{children}</div>}
      {action}
    </div>
  )
}
