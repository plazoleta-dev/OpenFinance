import { useId } from 'react'
import { CategoryTile } from './CategoryTile'
import { CATALOG_ICONS, ICON_LABELS, PALETTE_KEYS, PALETTE_LABELS, type CatalogIcon, type PaletteKey } from './catalog'

/**
 * Selector visual de icono y color (OF-1816) con el catálogo cerrado de la API (OF-1803). Son dos
 * grupos de botones de radio nativos: Tab entra en cada grupo y las flechas eligen, como siempre.
 */
export function AppearancePicker({
  name,
  icon,
  color,
  onIcon,
  onColor,
}: {
  /** De qué es el icono, para los nombres de los grupos: «Icono de Supermercado». */
  name: string
  icon: CatalogIcon
  color: PaletteKey
  onIcon: (icon: CatalogIcon) => void
  onColor: (color: PaletteKey) => void
}) {
  const id = useId()
  return (
    <div className="appearance-picker">
      <fieldset>
        <legend>Icono de {name}</legend>
        <div className="icon-grid">
          {CATALOG_ICONS.map((i) => (
            <label key={i} className="choice" title={ICON_LABELS[i]}>
              <input type="radio" name={`${id}-icon`} value={i} checked={icon === i} onChange={() => onIcon(i)} />
              <CategoryTile icon={i} tone={color} size={32} />
              <span className="sr-only">{ICON_LABELS[i]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Color de {name}</legend>
        <div className="swatch-grid">
          {PALETTE_KEYS.map((k) => (
            <label key={k} className="choice" title={PALETTE_LABELS[k]}>
              <input type="radio" name={`${id}-color`} value={k} checked={color === k} onChange={() => onColor(k)} />
              <span className="swatch" style={{ background: `var(--cat-${k}-fg)` }} aria-hidden="true" />
              <span className="sr-only">{PALETTE_LABELS[k]}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  )
}
