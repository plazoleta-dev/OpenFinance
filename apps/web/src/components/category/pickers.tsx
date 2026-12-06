import { CATALOG_ICONS, ICON_LABELS, PALETTE_KEYS, PALETTE_LABELS, type CatalogIcon, type PaletteKey } from './catalog'

/** Desplegable con el catálogo cerrado de iconos (OF-1803). El selector visual llega en OF-1816. */
export function IconSelect({
  value,
  label,
  onChange,
}: {
  value: CatalogIcon
  label: string
  onChange: (icon: CatalogIcon) => void
}) {
  return (
    <select className="field" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as CatalogIcon)}>
      {CATALOG_ICONS.map((i) => (
        <option key={i} value={i}>
          {ICON_LABELS[i]}
        </option>
      ))}
    </select>
  )
}

/** Desplegable con los colores de la paleta (OF-1803). */
export function PaletteSelect({
  value,
  label,
  onChange,
}: {
  value: PaletteKey
  label: string
  onChange: (color: PaletteKey) => void
}) {
  return (
    <select className="field" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as PaletteKey)}>
      {PALETTE_KEYS.map((k) => (
        <option key={k} value={k}>
          {PALETTE_LABELS[k]}
        </option>
      ))}
    </select>
  )
}
