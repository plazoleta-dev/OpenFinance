import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { IconName } from '../components/icons/Icon'

/**
 * Navegación principal (OF-1805): Resumen · Movimientos · Análisis · Objetivos y ahorro. Van en la
 * barra lateral y, en el móvil, en la barra inferior (`short` cuando el nombre no cabe).
 */
export const ROUTES = [
  { id: 'resumen', label: 'Resumen', short: 'Resumen', icon: 'space_dashboard' },
  { id: 'movimientos', label: 'Movimientos', short: 'Movim.', icon: 'receipt_long' },
  { id: 'analisis', label: 'Análisis', short: 'Análisis', icon: 'query_stats' },
  { id: 'objetivos', label: 'Objetivos y ahorro', short: 'Objetivos', icon: 'savings' },
] as const satisfies ReadonlyArray<{ id: string; label: string; short: string; icon: IconName }>

const OTHER_ROUTES = [
  'importar',
  'flujo',
  'patrimonio',
  'informes',
  'semana',
  'pagos',
  'categorias',
  'reglas',
  'condiciones',
  'comercios',
  'exportar',
  'presupuestos',
  'ajustes',
  'cambios',
  'reparto',
  'asistente',
] as const

export type RouteId = (typeof ROUTES)[number]['id'] | (typeof OTHER_ROUTES)[number]

/**
 * Direcciones de antes del rediseño (OF-1805): un enlace guardado o compartido sigue llevando a su
 * sitio, con sus parámetros (`#gastos?cat=…` → `#analisis?cat=…`).
 */
export const REDIRECTS: Readonly<Record<string, RouteId>> = {
  mes: 'resumen',
  gastos: 'analisis',
  // Evolución se fundió con ¿En qué gastamos? en Análisis (OF-1811).
  evolucion: 'analisis',
  ahorrar: 'objetivos',
}

/**
 * Qué elemento de la barra lateral representa cada pantalla: el suyo o el de la sección en la que
 * vive (Flujo de caja está en Análisis; Reglas, en Categorías y reglas).
 */
export const NAV_OWNER: Record<RouteId, RouteId> = {
  resumen: 'resumen',
  semana: 'resumen',
  movimientos: 'movimientos',
  analisis: 'analisis',
  flujo: 'analisis',
  patrimonio: 'analisis',
  informes: 'analisis',
  objetivos: 'objetivos',
  pagos: 'objetivos',
  importar: 'importar',
  categorias: 'categorias',
  reglas: 'categorias',
  condiciones: 'categorias',
  comercios: 'categorias',
  exportar: 'exportar',
  presupuestos: 'presupuestos',
  ajustes: 'ajustes',
  cambios: 'ajustes',
  reparto: 'reparto',
  asistente: 'asistente',
}

/** Pestañas de las secciones con varias pantallas, mientras cada una tiene su propia dirección. */
export const SECTION_TABS: Partial<Record<RouteId, ReadonlyArray<{ id: RouteId; label: string }>>> = {
  analisis: [
    { id: 'analisis', label: 'Gasto y ahorro' },
    { id: 'flujo', label: 'Flujo de caja' },
    { id: 'patrimonio', label: 'Patrimonio' },
    { id: 'informes', label: 'Informes' },
  ],
  objetivos: [
    { id: 'objetivos', label: 'Objetivos' },
    { id: 'pagos', label: 'Pagos programados' },
  ],
  categorias: [
    { id: 'categorias', label: 'Categorías' },
    { id: 'reglas', label: 'Reglas aprendidas' },
    { id: 'condiciones', label: 'Reglas con condiciones' },
    { id: 'comercios', label: 'Comercios' },
  ],
}

/** Título de la pestaña del navegador y de lectores de pantalla para cada pantalla (OF-804). */
export const TITLES: Record<RouteId, string> = {
  resumen: 'Resumen',
  analisis: 'Análisis',
  objetivos: 'Objetivos y ahorro',
  movimientos: 'Movimientos',
  importar: 'Importar extracto',
  categorias: 'Categorías',
  presupuestos: 'Presupuestos',
  reglas: 'Reglas aprendidas',
  condiciones: 'Reglas con condiciones',
  exportar: 'Exportar datos',
  ajustes: 'Ajustes',
  cambios: 'Mis cambios',
  comercios: 'Comercios',
  pagos: 'Pagos programados',
  semana: 'Resumen de la semana',
  patrimonio: 'Patrimonio neto',
  flujo: 'Flujo de caja',
  informes: 'Informes a medida',
  reparto: 'Reparto de gastos',
  asistente: 'Asistente',
}

const PARAMS_EVENT = 'of-hash-params'

/** `#movimientos?mes=2026-09&q=luz` → la pantalla y sus parámetros. */
function split(hash: string): { id: string; params: URLSearchParams } {
  const raw = hash.replace(/^#\/?/, '')
  const i = raw.indexOf('?')
  return { id: i < 0 ? raw : raw.slice(0, i), params: new URLSearchParams(i < 0 ? '' : raw.slice(i + 1)) }
}

function parse(hash: string): RouteId {
  const { id } = split(hash)
  return OTHER_ROUTES.find((r) => r === id) ?? ROUTES.find((r) => r.id === id)?.id ?? 'resumen'
}

/** Cambia una dirección antigua por la nueva sin añadir una entrada al historial. */
function redirectOld(): void {
  const { id, params } = split(window.location.hash)
  const to = REDIRECTS[id]
  if (!to) return
  const qs = params.toString()
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${to}${qs ? `?${qs}` : ''}`)
}

export function useRoute(): RouteId {
  const [route, setRoute] = useState<RouteId>(() => {
    redirectOld()
    return parse(window.location.hash)
  })
  useEffect(() => {
    const onChange = () => {
      redirectOld()
      setRoute(parse(window.location.hash))
    }
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  window.addEventListener(PARAMS_EVENT, onChange)
  return () => {
    window.removeEventListener('hashchange', onChange)
    window.removeEventListener(PARAMS_EVENT, onChange)
  }
}

/** Cambia parámetros de la URL sin añadir entradas al historial (`null` quita el parámetro). */
export function setHashParams(updates: Record<string, string | null>) {
  const { id, params } = split(window.location.hash)
  for (const [key, value] of Object.entries(updates)) {
    if (value === null || value === '') params.delete(key)
    else params.set(key, value)
  }
  const qs = params.toString()
  const hash = `#${id}${qs ? `?${qs}` : ''}`
  if (hash === window.location.hash) return
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`)
  window.dispatchEvent(new Event(PARAMS_EVENT))
}

/** Un parámetro del hash como estado: se comparte con un enlace y sobrevive a recargar. */
export function useHashParam(key: string): [string | null, (value: string | null) => void] {
  const value = useSyncExternalStore(subscribe, () => split(window.location.hash).params.get(key))
  const set = useCallback((v: string | null) => setHashParams({ [key]: v }), [key])
  return [value, set]
}

/** Parámetros que se mantienen al cambiar de pantalla desde el menú: el mes y «Hogar/Mío». */
const SHARED_PARAMS = ['mes', 'vista'] as const

export function routeHref(id: RouteId, extra: Record<string, string> = {}): string {
  const { params } = split(window.location.hash)
  const shared = new URLSearchParams(extra)
  for (const key of SHARED_PARAMS) {
    const v = params.get(key)
    if (v && !shared.has(key)) shared.set(key, v)
  }
  const qs = shared.toString()
  return `#${id}${qs ? `?${qs}` : ''}`
}

/** Para que el menú se vuelva a pintar cuando cambia el mes o la vista. */
export function useSharedParamsKey(): string {
  return useSyncExternalStore(subscribe, () => SHARED_PARAMS.map((k) => split(window.location.hash).params.get(k) ?? '').join('|'))
}
