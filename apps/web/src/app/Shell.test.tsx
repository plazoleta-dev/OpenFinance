import { StrictMode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACCOUNTS, CATEGORIES, ME, TRANSACTIONS, mockApi, page } from '../test/api'
import { axeViolations } from '../test/axe'
import { App } from './App'

/** Armazón del rediseño (OF-1805): barra lateral, cajón del móvil, búsqueda y rutas antiguas. */

beforeEach(() => {
  window.location.hash = '#movimientos'
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 9, 15, 12))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const loggedIn = (extra: Parameters<typeof mockApi>[0] = {}) =>
  mockApi({
    'GET /api/v1/me': { body: ME },
    'GET /api/v1/accounts': { body: ACCOUNTS },
    'GET /api/v1/transactions/page': { body: page(TRANSACTIONS) },
    'GET /api/v1/categories': { body: CATEGORIES },
    'GET /api/v1/transactions/uncategorized-count': { body: { count: 2 } },
    'GET /api/v1/assistant': { body: { enabled: false, model: null, provider: null, sends_data_out: false } },
    ...extra,
  })

const sidebar = () => screen.findByRole('navigation', { name: 'Principal' })

describe('Rutas antiguas (OF-1805)', () => {
  it.each([
    ['#mes?mes=2026-09&vista=mine', '#resumen?mes=2026-09&vista=mine'],
    ['#gastos?cat=c-super&mes=2026-09', '#analisis?cat=c-super&mes=2026-09'],
    ['#ahorrar', '#objetivos'],
    ['#evolucion?mes=2026-09', '#analisis?mes=2026-09'],
  ])('%s lleva a %s con sus parámetros', async (from, to) => {
    window.location.hash = from
    loggedIn()
    render(<App />)
    await sidebar()
    expect(window.location.hash).toBe(to)
  })

  it('un enlace antiguo pulsado dentro de la aplicación también se cambia', async () => {
    loggedIn()
    render(<App />)
    await sidebar()
    window.location.hash = '#ahorrar?x=1'
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    await waitFor(() => expect(window.location.hash).toBe('#objetivos?x=1'))
  })
})

describe('Barra lateral (OF-1805)', () => {
  it('marca la pantalla actual con aria-current y la sección de una subpantalla', async () => {
    window.location.hash = '#flujo'
    loggedIn({ 'GET /api/v1/cash-flow': { status: 500 } })
    render(<App />)
    const nav = await sidebar()
    expect(within(nav).getByRole('link', { name: 'Análisis' })).toHaveAttribute('aria-current', 'true')
    expect(within(nav).getByRole('link', { name: 'Resumen' })).not.toHaveAttribute('aria-current')
    const tabs = screen.getByRole('navigation', { name: 'Análisis' })
    expect(within(tabs).getByRole('link', { name: 'Flujo de caja' })).toHaveAttribute('aria-current', 'page')
    expect(within(tabs).getByRole('link', { name: 'Gasto y ahorro' })).toHaveAttribute('href', '#analisis')
    expect(within(tabs).getAllByRole('link').map((a) => a.textContent)).toEqual(['Gasto y ahorro', 'Flujo de caja', 'Patrimonio', 'Informes'])
  })

  it('la pantalla actual lleva aria-current="page" y el icono relleno', async () => {
    loggedIn()
    render(<App />)
    const nav = await sidebar()
    const link = await within(nav).findByRole('link', { name: /^Movimientos/ })
    expect(link).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getAllByRole('link', { current: 'page' })).toEqual([link])
  })

  it('lista las cuentas con su banco y llevan a Movimientos filtrado', async () => {
    loggedIn()
    render(<App />)
    const nav = await sidebar()
    const accounts = await within(nav).findByRole('region', { name: 'Cuentas' })
    const joint = within(accounts).getByRole('link', { name: 'Cuenta conjunta Revolut' })
    expect(joint).toHaveAttribute('href', '#movimientos?cuenta=a-joint')
    expect(within(accounts).getByRole('link', { name: 'Bankinter Raúl Bankinter' })).toHaveAttribute('href', '#movimientos?cuenta=a-raul')
  })

  it('el bloque del hogar dice quién lo forma y abre Personas y Reparto y viajes', async () => {
    loggedIn()
    render(<App />)
    const nav = await sidebar()
    const button = within(nav).getByRole('button', { name: 'Nuestra casa Hogar · 2 personas' })
    await userEvent.click(button)
    const menu = screen.getByRole('menu', { name: 'Hogar' })
    expect(within(menu).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Personas', 'Reparto y viajes'])
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Reparto y viajes' }))
    expect(window.location.hash).toBe('#reparto')
  })

  it('el Asistente solo aparece si está activado', async () => {
    loggedIn({ 'GET /api/v1/assistant': { body: { enabled: true, model: 'm', provider: 'local', sends_data_out: false } } })
    render(<App />)
    const nav = await sidebar()
    expect(await within(nav).findByRole('link', { name: 'Asistente' })).toHaveAttribute('href', '#asistente')
  })

  it('sin Asistente activado no hay enlace', async () => {
    loggedIn()
    render(<App />)
    const nav = await sidebar()
    await within(nav).findByRole('region', { name: 'Cuentas' })
    expect(within(nav).queryByRole('link', { name: 'Asistente' })).toBeNull()
  })

  it('quien solo mira sigue viendo el aviso', async () => {
    loggedIn({ 'GET /api/v1/me': { body: { ...ME, role: 'viewer' } } })
    render(<App />)
    expect(await screen.findByText(/solo permite leer/)).toBeInTheDocument()
  })

  it('no tiene violaciones de axe', async () => {
    loggedIn()
    render(<App />)
    const nav = await sidebar()
    await within(nav).findByRole('region', { name: 'Cuentas' })
    expect(await axeViolations()).toEqual([])
  })
})

describe('Búsqueda (OF-1805)', () => {
  it('abre Movimientos con la búsqueda en todos los meses', async () => {
    window.location.hash = '#resumen?mes=2026-09'
    const calls = loggedIn({ 'GET /api/v1/insights/month': { status: 500 } })
    render(<App />)
    const search = within(await screen.findByRole('search')).getByRole('searchbox', { name: 'Buscar movimientos' })
    await userEvent.type(search, 'luz{Enter}')
    expect(window.location.hash).toBe('#movimientos?q=luz&todos=1&mes=2026-09')
    await waitFor(() => {
      const last = calls.filter((c) => c.url.pathname === '/api/v1/transactions/page').at(-1)
      expect(last?.url.searchParams.get('q')).toBe('luz')
      expect(last?.url.searchParams.has('month')).toBe(false)
    })
    expect(within(screen.getByRole('main')).getByRole('searchbox')).toHaveValue('luz')
  })

  it('una búsqueda nueva estando en Movimientos cambia el cuadro de la pantalla', async () => {
    window.location.hash = '#movimientos?q=agua'
    loggedIn()
    render(<App />)
    await screen.findByRole('region', { name: 'Lista de movimientos' })
    const own = within(screen.getByRole('main')).getByRole('searchbox')
    expect(own).toHaveValue('agua')
    await userEvent.type(within(screen.getByRole('search')).getByRole('searchbox'), 'luz{Enter}')
    await waitFor(() => expect(own).toHaveValue('luz'))
  })

  it('Ctrl K lleva el foco a la búsqueda', async () => {
    loggedIn()
    render(<App />)
    await sidebar()
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(within(screen.getByRole('search')).getByRole('searchbox')).toHaveFocus()
  })
})

describe('Cajón del móvil (OF-1805)', () => {
  it('atrapa el foco, se cierra con Escape y devuelve el foco al botón', async () => {
    loggedIn()
    render(<App />)
    await sidebar()
    const button = screen.getByRole('button', { name: 'Abrir menú' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(button)

    const dialog = screen.getByRole('dialog', { name: 'Menú' })
    expect(button).toHaveAttribute('aria-expanded', 'true')
    const close = within(dialog).getByRole('button', { name: 'Cerrar menú' })
    expect(close).toHaveFocus()
    expect(screen.getByRole('main', { hidden: true })).toHaveAttribute('inert')

    // Shift+Tab desde el primero va al último; Tab desde el último vuelve al primero.
    await userEvent.tab({ shift: true })
    const last = within(dialog).getByRole('button', { name: 'Cerrar sesión' })
    expect(last).toHaveFocus()
    await userEvent.tab()
    expect(close).toHaveFocus()

    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(button).toHaveFocus()
    expect(screen.getByRole('main')).not.toHaveAttribute('inert')
  })

  it('Escape en el menú del hogar cierra el menú, no el cajón', async () => {
    loggedIn()
    render(<App />)
    await sidebar()
    await userEvent.click(screen.getByRole('button', { name: 'Abrir menú' }))
    const dialog = screen.getByRole('dialog', { name: 'Menú' })
    await userEvent.click(within(dialog).getByRole('button', { name: /Nuestra casa/ }))
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Personas' })).toHaveFocus())
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Menú' })).toBeInTheDocument()
  })

  it('se cierra al elegir una pantalla y el foco pasa al contenido', async () => {
    loggedIn({ 'GET /api/v1/insights/month': { status: 500 } })
    render(<App />)
    await sidebar()
    await userEvent.click(screen.getByRole('button', { name: 'Abrir menú' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Resumen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('main')).toHaveFocus()
  })

  it('en el móvil Ctrl K abre el cajón con el foco en la búsqueda', async () => {
    const mq = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }
    vi.stubGlobal('matchMedia', vi.fn(() => mq))
    loggedIn({ 'GET /api/v1/insights/month': { status: 500 } })
    render(<App />)
    await sidebar()
    // En otra pantalla que la del primer render: el atajo abre el cajón sobre la actual.
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Secciones' })).getByRole('link', { name: 'Resumen' }))
    await userEvent.keyboard('{Control>}k{/Control}')
    const dialog = await screen.findByRole('dialog', { name: 'Menú' })
    expect(within(dialog).getByRole('searchbox', { name: 'Buscar movimientos' })).toHaveFocus()
    vi.unstubAllGlobals()
  })

  it('la barra inferior tiene las cuatro secciones principales', async () => {
    loggedIn()
    render(<App />)
    const bottom = await screen.findByRole('navigation', { name: 'Secciones' })
    expect(within(bottom).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
      '#resumen',
      '#movimientos',
      '#analisis',
      '#objetivos',
    ])
    expect(within(bottom).getByRole('link', { name: 'Objetivos y ahorro' })).toBeInTheDocument()
  })

  it('con el cajón abierto no tiene violaciones de axe', async () => {
    loggedIn()
    render(<App />)
    const nav = await sidebar()
    await within(nav).findByRole('region', { name: 'Cuentas' })
    await userEvent.click(screen.getByRole('button', { name: 'Abrir menú' }))
    expect(await axeViolations()).toEqual([])
  })
})

describe('foco al cargar (OF-1819)', () => {
  it('al abrir la app el foco no salta al contenido, ni con StrictMode; al navegar sí', async () => {
    loggedIn({ 'GET /api/v1/insights/month': { status: 500 } })
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
    await screen.findByRole('heading', { level: 1, name: 'Movimientos' })
    expect(screen.getByRole('main')).not.toHaveFocus()
    window.location.hash = '#resumen'
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
  })
})
