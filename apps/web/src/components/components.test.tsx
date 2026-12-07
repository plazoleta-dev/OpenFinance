import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { axeViolations } from '../test/axe'
import { BulkActionBar } from './BulkActionBar'
import { Button, IconButton } from './Button'
import { buttonClass } from './buttonClass'
import { Card } from './Card'
import { CategoryPill } from './category/CategoryPill'
import { CategoryTile } from './category/CategoryTile'
import { EmptyState } from './EmptyState'
import { KpiCard } from './KpiCard'
import { ErrorState, Loading } from './LoadState'
import { Menu } from './Menu'
import { MonthStepper } from './MonthStepper'
import { PageHeader } from './PageHeader'
import { ProgressBar } from './ProgressBar'
import { ScopeSwitch, type Scope } from './ScopeSwitch'
import { SegmentedControl } from './SegmentedControl'
import { Tabs } from './Tabs'

describe('Button (OF-1804)', () => {
  it('tiene sus cuatro variantes, es type="button" y un icono no le cambia el nombre', async () => {
    const onClick = vi.fn()
    render(
      <main>
        <Button variant="primary" icon="add" onClick={onClick}>
          Aportar
        </Button>
        <Button>Cancelar</Button>
        <Button variant="ghost">Más tarde</Button>
        <Button variant="danger" size="sm">
          Borrar
        </Button>
        <IconButton icon="close" label="Cerrar" />
        <a className={buttonClass('primary')} href="#importar">
          Importar
        </a>
      </main>,
    )
    const primary = screen.getByRole('button', { name: 'Aportar' })
    expect(primary).toHaveClass('btn', 'primary')
    expect(primary).toHaveAttribute('type', 'button')
    expect(screen.getByRole('button', { name: 'Borrar' })).toHaveClass('btn', 'danger', 'small')
    expect(screen.getByRole('button', { name: 'Más tarde' })).toHaveClass('ghost')
    expect(screen.getByRole('button', { name: 'Cerrar' })).toHaveAttribute('title', 'Cerrar')
    expect(screen.getByRole('link', { name: 'Importar' })).toHaveClass('btn', 'primary')
    await userEvent.tab()
    expect(primary).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(await axeViolations()).toEqual([])
  })
})

describe('Card y KpiCard (OF-1804)', () => {
  it('una tarjeta con título es una sección con nombre', async () => {
    render(
      <main>
        <Card title="Próximos cargos" icon="receipt_long" subtitle="Hasta fin de mes" actions={<a href="#ahorrar">Cuotas fijas</a>}>
          <p>Netflix</p>
        </Card>
        <Card>
          <p>Sin título</p>
        </Card>
      </main>,
    )
    const region = screen.getByRole('region', { name: 'Próximos cargos' })
    expect(within(region).getByRole('heading', { level: 2, name: 'Próximos cargos' })).toBeInTheDocument()
    expect(within(region).getByRole('link', { name: 'Cuotas fijas' })).toBeInTheDocument()
    expect(screen.getAllByRole('region')).toHaveLength(1)
    expect(await axeViolations()).toEqual([])
  })

  it('la tarjeta de indicador lleva etiqueta, cifra, contexto y barra', async () => {
    render(
      <main>
        <KpiCard
          label="Gastado"
          icon="payments"
          value="1.133,00 €"
          detail="15 % más que a estas alturas de noviembre"
          bar={<ProgressBar value={48} label="Gastado frente a la media" size="sm" tone="ink" />}
          footer="48 % de vuestra media mensual (2.377 €)"
        />
        <KpiCard label="Ahorro del mes" icon="savings" tone="teal" value="1.867,00 €" valueTone="pos" />
      </main>,
    )
    const kpi = screen.getByRole('article', { name: 'Gastado' })
    expect(kpi).toHaveTextContent('Gastado1.133,00 €15 % más')
    expect(within(kpi).getByRole('progressbar', { name: 'Gastado frente a la media' })).toBeInTheDocument()
    expect(screen.getByText('1.867,00 €')).toHaveClass('kpi-value', 'pos')
    expect(await axeViolations()).toEqual([])
  })
})

describe('SegmentedControl y ScopeSwitch (OF-1804)', () => {
  function Period() {
    const [v, setV] = useState<'3' | '6' | '12'>('6')
    return (
      <SegmentedControl
        label="Periodo"
        value={v}
        onChange={setV}
        options={[
          { value: '3', label: '3 meses' },
          { value: '6', label: '6 meses' },
          { value: '12', label: '12 meses' },
        ]}
      />
    )
  }

  it('es un grupo de radio: solo la opción elegida es tabulable y las flechas eligen', async () => {
    render(
      <main>
        <button type="button">Antes</button>
        <Period />
      </main>,
    )
    const group = screen.getByRole('radiogroup', { name: 'Periodo' })
    const [three, six, twelve] = within(group).getAllByRole('radio')
    expect(six).toBeChecked()
    expect(three).toHaveAttribute('tabindex', '-1')
    await userEvent.tab()
    await userEvent.tab()
    expect(six).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}')
    expect(twelve).toBeChecked()
    expect(twelve).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}')
    expect(three).toBeChecked()
    await userEvent.keyboard('{End}')
    expect(twelve).toHaveFocus()
    await userEvent.keyboard('{Home}{ArrowLeft}')
    expect(twelve).toBeChecked()
    await userEvent.click(six)
    expect(six).toBeChecked()
    expect(await axeViolations()).toEqual([])
  })

  it('el ámbito es Hogar o Solo mío', async () => {
    const onChange = vi.fn<(s: Scope) => void>()
    render(
      <main>
        <ScopeSwitch value="household" onChange={onChange} />
      </main>,
    )
    expect(screen.getByRole('radio', { name: 'Hogar' })).toBeChecked()
    await userEvent.click(screen.getByRole('radio', { name: 'Solo mío' }))
    expect(onChange).toHaveBeenCalledWith('mine')
    expect(await axeViolations()).toEqual([])
  })
})

describe('ProgressBar (OF-1804)', () => {
  it('lee su valor y la marca del objetivo; lo que se pasa llena la barra', async () => {
    const { container } = render(
      <main>
        <ProgressBar value={35} label="Vacaciones de verano" target={52} targetLabel="Donde deberíais ir hoy" tone="warn" />
        <ProgressBar value={600} max={550} label="Supermercado" valueText="109 % del presupuesto" color="var(--cat-mint-chart)" />
      </main>,
    )
    const goal = screen.getByRole('progressbar', { name: 'Vacaciones de verano' })
    expect(goal).toHaveAttribute('aria-valuenow', '35')
    expect(goal).toHaveAttribute('aria-valuetext', '35 % · donde deberíais ir hoy: 52 %')
    expect(goal.querySelector<HTMLElement>('.progress-target')!.style.left).toBe('52%')
    const over = screen.getByRole('progressbar', { name: 'Supermercado' })
    expect(over).toHaveAttribute('aria-valuenow', '550')
    expect(over).toHaveAttribute('aria-valuetext', '109 % del presupuesto')
    expect(over.querySelector<HTMLElement>('.progress-fill')!.style.width).toBe('100%')
    expect(container.querySelectorAll('.progress-target')).toHaveLength(1)
    expect(await axeViolations()).toEqual([])
  })
})

describe('Fichas y pastillas de categoría (OF-1804)', () => {
  it('la ficha es decorativa y mide 32 o 40 px', () => {
    const { container } = render(
      <>
        <CategoryTile icon="restaurant" tone="amber" />
        <CategoryTile icon="help" tone="uncategorized" size={40} />
      </>,
    )
    const [small, large] = container.querySelectorAll('.cat-tile')
    expect(small).not.toHaveClass('lg')
    expect(large).toHaveClass('lg')
    expect((small as HTMLElement).style.background).toBe('var(--cat-amber-bg)')
    expect(small.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('la pastilla asignada o sin categoría se cambia; la fija no', async () => {
    const onClick = vi.fn()
    render(
      <main>
        <CategoryPill name="Restaurantes" onClick={onClick} expanded={false} />
        <CategoryPill name="Sin categoría" state="uncategorized" onClick={onClick} />
        <CategoryPill name="Vivienda" state="fixed" />
      </main>,
    )
    const assigned = screen.getByRole('button', { name: 'Restaurantes: cambiar categoría' })
    expect(assigned).toHaveAttribute('aria-expanded', 'false')
    const none = screen.getByRole('button', { name: 'Sin categoría: cambiar categoría' })
    expect(none).toHaveClass('uncategorized')
    expect(screen.queryByRole('button', { name: /Vivienda/ })).toBeNull()
    expect(screen.getByText('Vivienda').closest('.cat-pill')).toHaveClass('fixed')
    none.focus()
    await userEvent.keyboard(' ')
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(await axeViolations()).toEqual([])
  })
})

describe('BulkActionBar (OF-1804)', () => {
  function List() {
    const [sel, setSel] = useState<string[]>([])
    const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
    return (
      <main>
        <BulkActionBar count={sel.length} onClear={() => setSel([])}>
          <Button variant="primary" size="sm" icon="sell">
            Asignar categoría
          </Button>
          <Button size="sm">Marcar como revisado</Button>
        </BulkActionBar>
        {['Mercadona', 'Glovo'].map((n) => (
          <label key={n}>
            <input type="checkbox" checked={sel.includes(n)} onChange={() => toggle(n)} /> {n}
          </label>
        ))}
      </main>
    )
  }

  it('aparece al marcar, cuenta y Cancelar desmarca todo', async () => {
    render(<List />)
    const region = () => screen.queryByRole('region', { name: 'Acciones sobre la selección' })
    expect(region()).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('')
    await userEvent.click(screen.getByLabelText('Mercadona'))
    expect(screen.getByRole('status')).toHaveTextContent('1 seleccionado')
    expect(region()).toHaveTextContent('1 seleccionado')
    await userEvent.click(screen.getByLabelText('Glovo'))
    expect(screen.getByRole('status')).toHaveTextContent('2 seleccionados')
    expect(within(region()!).getByRole('button', { name: /Asignar categoría/ })).toBeInTheDocument()
    expect(await axeViolations()).toEqual([])
    await userEvent.click(within(region()!).getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByLabelText('Mercadona')).not.toBeChecked()
    expect(region()).toBeNull()
  })
})

describe('PageHeader, MonthStepper y Tabs (OF-1804)', () => {
  function Header() {
    const [month, setMonth] = useState('2026-11')
    return (
      <main>
        <PageHeader eyebrow="Hogar · Cuenta conjunta" title="Movimientos">
          <MonthStepper month={month} onChange={setMonth} max="2026-12" />
        </PageHeader>
        <Tabs
          label="Vistas"
          current="todos"
          items={[
            { id: 'todos', label: 'Todos', href: '#movimientos', icon: 'receipt_long', count: 14 },
            { id: 'revisar', label: 'Por revisar', href: '#movimientos?vista=revisar', count: 3, countTone: 'warn' },
          ]}
        />
      </main>
    )
  }

  it('el paso de mes no pasa del máximo y anuncia el mes', async () => {
    render(<Header />)
    expect(screen.getByRole('heading', { level: 1, name: 'Movimientos' })).toBeInTheDocument()
    const group = screen.getByRole('group', { name: 'Mes' })
    expect(group).toHaveTextContent('nov 2026')
    expect(group).toHaveTextContent('noviembre de 2026')
    const next = within(group).getByRole('button', { name: 'Mes siguiente' })
    await userEvent.click(next)
    expect(group).toHaveTextContent('diciembre de 2026')
    expect(next).toBeDisabled()
    await userEvent.click(within(group).getByRole('button', { name: 'Mes anterior' }))
    await userEvent.click(within(group).getByRole('button', { name: 'Mes anterior' }))
    expect(group).toHaveTextContent('octubre de 2026')
    expect(await axeViolations()).toEqual([])
  })

  it('las pestañas son enlaces y la actual lo dice', () => {
    render(<Header />)
    const nav = screen.getByRole('navigation', { name: 'Vistas' })
    expect(within(nav).getByRole('link', { name: 'Todos 14' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Por revisar 3' })).not.toHaveAttribute('aria-current')
  })
})

describe('Menu (OF-1804)', () => {
  it('abre con el teclado, recorre con flechas, salta lo deshabilitado y Escape devuelve el foco', async () => {
    const edit = vi.fn()
    const remove = vi.fn()
    render(
      <main>
        <Menu
          label="Más acciones del objetivo"
          items={[
            { label: 'Editar', icon: 'settings', onSelect: edit },
            { label: 'Retirar', onSelect: vi.fn(), disabled: true },
            { label: 'Borrar', onSelect: remove, danger: true },
          ]}
        />
        <button type="button">Fuera</button>
      </main>,
    )
    const trigger = screen.getByRole('button', { name: 'Más acciones del objetivo' })
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    trigger.focus()
    await userEvent.keyboard('{ArrowDown}')
    await act(() => new Promise((r) => requestAnimationFrame(() => r(null))))
    const menu = screen.getByRole('menu', { name: 'Más acciones del objetivo' })
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(within(menu).getByRole('menuitem', { name: 'Editar' })).toHaveFocus()
    expect(await axeViolations()).toEqual([])
    await userEvent.keyboard('{ArrowDown}')
    expect(within(menu).getByRole('menuitem', { name: 'Borrar' })).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}')
    expect(within(menu).getByRole('menuitem', { name: 'Editar' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger).toHaveFocus()

    await userEvent.click(trigger)
    await act(() => new Promise((r) => requestAnimationFrame(() => r(null))))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Borrar' }))
    expect(remove).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).toBeNull()

    await userEvent.click(trigger)
    await userEvent.click(screen.getByRole('button', { name: 'Fuera' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(edit).not.toHaveBeenCalled()
  })
})

describe('EmptyState y LoadState (OF-1804)', () => {
  it('el vacío dice qué pasa y ofrece la acción', async () => {
    render(
      <main>
        <EmptyState title="No hay movimientos este mes" action={<a href="#importar">Importar un extracto</a>}>
          Importa el extracto del banco para empezar.
        </EmptyState>
        <Loading />
        <ErrorState message="No se han podido cargar los datos" onRetry={() => {}} />
      </main>,
    )
    expect(screen.getByText('No hay movimientos este mes')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Importar un extracto' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Cargando…')
    expect(screen.getByRole('alert')).toHaveTextContent('No se han podido cargar los datos')
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    expect(await axeViolations()).toEqual([])
  })
})
