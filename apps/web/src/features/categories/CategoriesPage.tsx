import { type FormEvent, useState } from 'react'
import { ApiError, api, type Category } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { Button } from '../../components/Button'
import { AppearancePicker } from '../../components/category/AppearancePicker'
import { CategoryTile } from '../../components/category/CategoryTile'
import type { CatalogIcon, PaletteKey } from '../../components/category/catalog'
import { Icon } from '../../components/icons/Icon'
import { PageHeader } from '../../components/PageHeader'

/** Una categoría: ficha que abre el selector de icono y color, nombre editable y «Oculta». */
function CategoryRow({ c }: { c: Category }) {
  const { reloadCategories, notify } = useHousehold()
  const [name, setName] = useState(c.name)
  const [open, setOpen] = useState(false)
  async function save(patch: Parameters<typeof api.updateCategory>[1]) {
    try {
      await api.updateCategory(c.id, patch)
      reloadCategories()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido guardar')
      setName(c.name)
    }
  }

  const panel = `cat-look-${c.id}`
  return (
    <li className={`category-row${c.hidden ? ' hidden-cat' : ''}`}>
      <div className="category-line">
        <button
          type="button"
          className="tile-button"
          aria-label={`Icono y color de ${c.name}`}
          aria-expanded={open}
          aria-controls={open ? panel : undefined}
          onClick={() => setOpen(!open)}
        >
          <CategoryTile icon={c.icon} tone={c.color} size={32} />
        </button>
        <input
          className="field"
          aria-label={`Nombre de ${c.name}`}
          value={name}
          maxLength={50}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name.trim() !== c.name && void save({ name: name.trim() })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        {c.slug && <span className="status-chip neutral">De serie</span>}
        <label className="check small">
          <input type="checkbox" checked={c.hidden} onChange={(e) => void save({ hidden: e.target.checked })} /> Oculta
        </label>
      </div>
      {open && (
        <div id={panel}>
          <AppearancePicker
            name={c.name}
            icon={c.icon}
            color={c.color}
            onIcon={(icon) => void save({ icon })}
            onColor={(color) => void save({ color })}
          />
        </div>
      )}
    </li>
  )
}

/** Categorías y reglas › Categorías (OF-1803, rediseño OF-1816). */
export function CategoriesPage() {
  const { categories, reloadCategories, notify } = useHousehold()
  const [name, setName] = useState('')
  const [icon, setIcon] = useState<CatalogIcon>('sell')
  const [color, setColor] = useState<PaletteKey>('slate')
  const [look, setLook] = useState(false)

  async function create(e: FormEvent) {
    e.preventDefault()
    try {
      await api.createCategory({ name: name.trim(), icon, color })
      setName('')
      setIcon('sell')
      setColor('slate')
      setLook(false)
      reloadCategories()
      notify(`Categoría «${name.trim()}» creada`)
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido crear')
    }
  }

  const visible = categories.filter((c) => !c.hidden).length
  return (
    <div className="config-page">
      <PageHeader eyebrow="Categorías y reglas" title="Categorías" />
      <p className="lead">
        Renombra, cambia el icono o el color, u oculta las que no uséis. Ocultar no borra nada: los movimientos conservan su categoría.
      </p>
      <section className="card" aria-labelledby="cats-title">
        <div className="card-head">
          <h2 id="cats-title">
            <Icon name="sell" className="accent" /> Vuestras categorías
          </h2>
          <span className="muted small">
            {visible} en uso{categories.length > visible ? ` · ${categories.length - visible} ocultas` : ''}
          </span>
        </div>
        <ul className="plain category-list" aria-label="Categorías">
          {categories.map((c) => (
            <CategoryRow key={`${c.id}-${c.name}-${c.icon}-${c.color}-${c.hidden}`} c={c} />
          ))}
        </ul>
      </section>
      <form className="card new-category" onSubmit={create} aria-labelledby="new-cat-title">
        <div className="card-head">
          <h2 id="new-cat-title">
            <Icon name="add" className="accent" /> Nueva categoría
          </h2>
        </div>
        <div className="category-line">
          <button
            type="button"
            className="tile-button"
            aria-label="Icono y color de la nueva categoría"
            aria-expanded={look}
            aria-controls={look ? 'new-cat-look' : undefined}
            onClick={() => setLook(!look)}
          >
            <CategoryTile icon={icon} tone={color} size={32} />
          </button>
          <input
            className="field"
            aria-label="Nombre de la nueva categoría"
            placeholder="Por ejemplo, Mascotas"
            value={name}
            maxLength={50}
            onChange={(e) => setName(e.target.value)}
          />
          <Button variant="primary" type="submit" disabled={!name.trim()}>
            Añadir
          </Button>
        </div>
        {look && (
          <div id="new-cat-look">
            <AppearancePicker name="la nueva categoría" icon={icon} color={color} onIcon={setIcon} onColor={setColor} />
          </div>
        )}
      </form>
    </div>
  )
}
