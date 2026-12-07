import { CATALOG_ICONS, ICON_LABELS, type CatalogIcon } from './catalog'

/** Desplegable con el catálogo cerrado de iconos (OF-1803), donde no cabe `AppearancePicker`. */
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
