import type { Category } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { chartColor, type CatalogIcon, type Tone } from '../../components/category/catalog'

export type CategoryMeta = Pick<Category, 'name'> & {
  id: string | null
  icon: CatalogIcon | 'help'
  /** Clave de la paleta (o «Sin categoría»), para la ficha del icono. */
  tone: Tone
  /** Color de gráfico del tono, como variable CSS. */
  color: string
}

export const UNCATEGORIZED: CategoryMeta = {
  id: null,
  name: 'Sin categoría',
  icon: 'help',
  tone: 'uncategorized',
  color: chartColor('uncategorized'),
}

export function categoryMeta(c: Category): CategoryMeta {
  return { id: c.id, name: c.name, icon: c.icon, tone: c.color, color: chartColor(c.color) }
}

export function useCategoryMeta(): (id: string | null | undefined) => CategoryMeta {
  const { categoryById } = useHousehold()
  return (id) => {
    const c = id ? categoryById.get(id) : undefined
    return c ? categoryMeta(c) : UNCATEGORIZED
  }
}

/** Porcentaje entero de `amount` sobre `base` (céntimos), redondeado. Solo para mostrar. */
export function sharePercent(amount: bigint, base: bigint): number {
  if (base <= 0n || amount <= 0n) return 0
  return Math.round((Number(amount) * 100) / Number(base))
}
