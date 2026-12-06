import type { Category } from '../../api/client'

/** Icono del catálogo cerrado de la API (OF-1803): el mismo para categorías, objetivos y eventos. */
export type CatalogIcon = Category['icon']

/** Clave de la paleta de categorías. */
export type PaletteKey = Category['color']

/** Tono de una ficha: una clave de la paleta o el naranja de «Sin categoría». */
export type Tone = PaletteKey | 'uncategorized'

/**
 * Nombre en español de cada icono, para elegirlo en un desplegable. `Record` sobre el tipo de la
 * API: si el contrato añade un icono, esto deja de compilar hasta darle nombre.
 */
export const ICON_LABELS: Record<CatalogIcon, string> = {
  home: 'Casa',
  shopping_cart: 'Carro de la compra',
  bolt: 'Rayo',
  restaurant: 'Cubiertos',
  directions_car: 'Coche',
  subscriptions: 'Suscripciones',
  fitness_center: 'Pesa',
  local_activity: 'Entrada',
  checkroom: 'Percha',
  chair: 'Sillón',
  flight: 'Avión',
  redeem: 'Regalo',
  category: 'Formas',
  sell: 'Etiqueta',
  pets: 'Huella',
  school: 'Birrete',
  child_care: 'Bebé',
  medical_services: 'Maletín médico',
  local_pharmacy: 'Farmacia',
  local_cafe: 'Café',
  local_bar: 'Copa',
  local_gas_station: 'Gasolinera',
  train: 'Tren',
  local_taxi: 'Taxi',
  local_parking: 'Aparcamiento',
  sports_esports: 'Mando',
  music_note: 'Música',
  menu_book: 'Libro',
  mobile: 'Móvil',
  wifi: 'Wifi',
  water_drop: 'Gota',
  spa: 'Flor',
  content_cut: 'Tijeras',
  volunteer_activism: 'Corazón en la mano',
  celebration: 'Fiesta',
  work: 'Maletín',
  computer: 'Ordenador',
  build: 'Llave inglesa',
  favorite: 'Corazón',
  receipt_long: 'Recibo',
  account_balance: 'Banco',
  payments: 'Billetes',
  savings: 'Hucha',
  shield: 'Escudo',
  beach_access: 'Sombrilla',
  luggage: 'Maleta',
  hiking: 'Senderismo',
  trending_up: 'Tendencia al alza',
  price_change: 'Cambio de precio',
}

/** Nombre en español de cada color, en el orden de la paleta. */
export const PALETTE_LABELS: Record<PaletteKey, string> = {
  teal: 'Verde azulado',
  mint: 'Menta',
  amber: 'Ámbar',
  blue: 'Azul',
  yellow: 'Amarillo',
  orange: 'Naranja',
  violet: 'Violeta',
  slate: 'Pizarra',
  gray: 'Gris',
  sky: 'Celeste',
  pink: 'Rosa',
  purple: 'Morado',
  red: 'Rojo',
  green: 'Verde',
}

export const CATALOG_ICONS = Object.keys(ICON_LABELS) as CatalogIcon[]
export const PALETTE_KEYS = Object.keys(PALETTE_LABELS) as PaletteKey[]

/** Color de gráfico del tono, como variable CSS: cambia con el tema. */
export function chartColor(tone: Tone): string {
  return `var(--cat-${tone}-chart)`
}
