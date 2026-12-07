import { SegmentedControl } from './SegmentedControl'

export type Scope = 'household' | 'mine'

const OPTIONS = [
  { value: 'household', label: 'Hogar' },
  { value: 'mine', label: 'Solo mío' },
] as const

/** «Hogar» o «Solo mío» en la cabecera de cada pantalla (OF-1804): lo tuyo solo lo ves tú (ADR-0013). */
export function ScopeSwitch({ value, onChange }: { value: Scope; onChange: (scope: Scope) => void }) {
  return <SegmentedControl label="Qué cuentas" options={OPTIONS} value={value} onChange={onChange} />
}
