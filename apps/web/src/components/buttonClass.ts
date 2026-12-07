export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'md' | 'sm'

/** Clases de un botón, para usarlas también en un enlace que hace de botón (`<a className=…>`). */
export function buttonClass(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md', extra?: string): string {
  return ['btn', variant, size === 'sm' ? 'small' : '', extra ?? ''].filter(Boolean).join(' ')
}
