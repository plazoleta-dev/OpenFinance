// Genera src/components/icons/paths.generated.ts con los iconos de Material Symbols Rounded
// (peso 400, Apache-2.0) que usa la web, y solo esos (OF-1802). Sin CDN ni fuente de iconos:
// cada icono es un `<path>` en línea.
//
//   npm run gen:icons
//
// Para usar un icono nuevo, añade su nombre a ICONS y vuelve a generar. Un test comprueba que el
// fichero generado está al día.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE = join(WEB, 'node_modules/@material-symbols/svg-400/rounded')
export const OUTPUT = join(WEB, 'src/components/icons/paths.generated.ts')

/**
 * Nombre en la web → fichero del paquete. El paquete usa los nombres canónicos y no trae los
 * alias de Google Fonts que aparecen en el prototipo; para esos se elige el glifo equivalente.
 */
export const ICONS = {
  // Navegación
  space_dashboard: 'space_dashboard',
  donut_large: 'donut_large',
  show_chart: 'show_chart',
  savings: 'savings',
  receipt_long: 'receipt_long',
  upload_file: 'upload_file',
  settings: 'settings',
  auto_awesome: 'star_shine', // «auto_awesome» en Google Fonts
  // Estados y marcas
  check: 'check',
  check_circle: 'check_circle',
  trending_up: 'trending_up',
  trending_down: 'trending_down',
  sell: 'sell',
  link: 'link',
  notes: 'notes',
  attach_file: 'attach_file',
  description: 'description',
  // Componentes base (OF-1804)
  add: 'add',
  chevron_left: 'chevron_left',
  chevron_right: 'chevron_right',
  expand_more: 'keyboard_arrow_down', // «expand_more» en Google Fonts
  more_horiz: 'more_horiz',
  close: 'close',
  inbox: 'inbox',
  error: 'error',
  // Armazón: barra lateral, cajón y búsqueda (OF-1805)
  account_balance_wallet: 'account_balance_wallet',
  unfold_more: 'unfold_more',
  query_stats: 'query_stats',
  request_quote: 'request_quote',
  download: 'download',
  logout: 'logout',
  menu: 'menu',
  search: 'search',
  credit_card: 'credit_card',
  group: 'group',
  call_split: 'call_split',
  // Resumen (OF-1807)
  shopping_bag: 'shopping_bag',
  event_repeat: 'event_repeat',
  event_upcoming: 'event_upcoming',
  calculate: 'calculate',
  pending_actions: 'pending_actions',
  notifications: 'notifications',
  // Movimientos (OF-1809)
  format_list_bulleted: 'format_list_bulleted',
  north_east: 'north_east',
  south_west: 'south_west',
  swap_horiz: 'swap_horiz',
  filter_list: 'filter_list',
  done_all: 'done_all',
  history: 'history',
  warning: 'warning',
  undo: 'undo',
  // Configuración (OF-1816)
  block: 'block',
  storefront: 'storefront',
  person: 'person',
  key: 'key',
  contrast: 'contrast',
  info: 'info',
  light_mode: 'light_mode',
  dark_mode: 'dark_mode',
  // Análisis (OF-1811)
  arrow_back: 'arrow_back',
  leaderboard: 'leaderboard',
  calendar_month: 'calendar_month',
  // Objetivos y ahorro (OF-1813)
  schedule: 'schedule',
  remove: 'remove',
  lightbulb: 'lightbulb',
  tune: 'tune',
  rocket_launch: 'rocket_launch',
  autorenew: 'autorenew',
  edit: 'edit',
  delete: 'delete',
  event: 'event',
  // Importar (OF-1815)
  table_view: 'table_view',
  add_circle: 'add_circle',
  wand_stars: 'wand_stars', // «auto_fix_high» del prototipo, renombrado en Material Symbols
  content_copy: 'content_copy',
  preview: 'preview',
  lock: 'lock',
  download_done: 'download_done', // «file_download_done» del prototipo
  fiber_new: 'fiber_new',
  sync: 'sync',
  // Catálogo cerrado de la API (IconName en openfinance/domain/shared/appearance.py, OF-1803).
  // Un test comprueba que cada icono del contrato OpenAPI está aquí.
  home: 'home',
  shopping_cart: 'shopping_cart',
  bolt: 'bolt',
  restaurant: 'restaurant',
  directions_car: 'directions_car',
  subscriptions: 'subscriptions',
  fitness_center: 'fitness_center',
  local_activity: 'local_activity',
  checkroom: 'checkroom',
  chair: 'chair',
  flight: 'flight',
  redeem: 'redeem',
  category: 'category',
  pets: 'pets',
  school: 'school',
  child_care: 'child_care',
  medical_services: 'medical_services',
  local_pharmacy: 'local_pharmacy',
  local_cafe: 'local_cafe',
  local_bar: 'local_bar',
  local_gas_station: 'local_gas_station',
  train: 'train',
  local_taxi: 'local_taxi',
  local_parking: 'local_parking',
  sports_esports: 'sports_esports',
  music_note: 'music_note',
  menu_book: 'menu_book',
  mobile: 'mobile',
  wifi: 'wifi',
  water_drop: 'water_drop',
  spa: 'spa',
  content_cut: 'content_cut',
  volunteer_activism: 'volunteer_activism',
  celebration: 'celebration',
  work: 'work',
  computer: 'computer',
  build: 'build',
  favorite: 'favorite',
  account_balance: 'account_balance',
  payments: 'payments',
  shield: 'shield',
  beach_access: 'beach_access',
  luggage: 'luggage',
  hiking: 'hiking',
  price_change: 'price_change',
  help: 'help', // «Sin categoría»
}

const PATH = /<path d="([^"]+)"\/>/

function read(file) {
  const svg = readFileSync(join(SOURCE, `${file}.svg`), 'utf8')
  if (!svg.includes('viewBox="0 -960 960 960"')) throw new Error(`${file}: viewBox inesperado`)
  const paths = svg.match(new RegExp(PATH.source, 'g')) ?? []
  if (paths.length !== 1) throw new Error(`${file}: se esperaba un único <path>`)
  return PATH.exec(paths[0])[1]
}

/** El contenido del fichero generado. */
export function render() {
  const lines = Object.entries(ICONS)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, file]) => {
      const outline = read(file)
      const fill = existsSync(join(SOURCE, `${file}-fill.svg`)) ? read(`${file}-fill`) : outline
      return `  ${name}: [${JSON.stringify(outline)}, ${JSON.stringify(fill)}],`
    })
  return [
    '// Generado por scripts/icons.mjs (npm run gen:icons). No editar a mano.',
    '// Material Symbols Rounded, peso 400 · Copyright Google LLC · Apache License 2.0.',
    '// [contorno, relleno], en el viewBox 0 -960 960 960.',
    'export const PATHS = {',
    ...lines,
    '} as const',
    '',
    'export type IconName = keyof typeof PATHS',
    '',
  ].join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(OUTPUT, render())
  console.log(`${Object.keys(ICONS).length} iconos → ${OUTPUT}`)
}
