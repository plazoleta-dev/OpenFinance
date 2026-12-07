import { describe, expect, it } from 'vitest'
import { centsToAmount, formatMoney, formatMoneyRounded, monthLabel, shiftMonth, toCents } from './format'

describe('format', () => {
  it('formatea importes exactos en euros', () => {
    expect(formatMoney({ amount: '-87.34', currency: 'EUR' })).toBe('\u221287,34\u00a0€')
    expect(formatMoney({ amount: '23.99', currency: 'EUR' }, { signed: true })).toBe('+23,99\u00a0€')
    expect(formatMoney({ amount: '0.00', currency: 'EUR' }, { signed: true })).toBe('0,00\u00a0€')
  })

  it('separa los miles también con cuatro cifras y usa el signo menos (OF-1804)', () => {
    expect(formatMoney({ amount: '1133.00', currency: 'EUR' })).toBe('1.133,00\u00a0€')
    expect(formatMoney({ amount: '-18.5', currency: 'EUR' })).toBe('\u221218,50\u00a0€')
    expect(formatMoney({ amount: '-1432.79', currency: 'EUR' })).toBe('\u22121.432,79\u00a0€')
    expect(formatMoney({ amount: '1234567.8', currency: 'EUR' })).toBe('1.234.567,80\u00a0€')
    expect(formatMoneyRounded({ amount: '2377.4', currency: 'EUR' })).toBe('2.377\u00a0€')
    expect(formatMoneyRounded({ amount: '-91.2', currency: 'EUR' })).toBe('\u221291\u00a0€')
    expect(formatMoney({ amount: '999.99', currency: 'EUR' })).toBe('999,99\u00a0€')
  })

  it('convierte a céntimos sin float', () => {
    expect(toCents('-87.3')).toBe(-8730n)
    expect(toCents('0.1')).toBe(10n)
    expect(toCents('2619.69') - toCents('3746.95')).toBe(-112726n)
    expect(centsToAmount(-112726n)).toBe('-1127.26')
    expect(() => toCents('1e3')).toThrow()
  })

  it('navega entre meses', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(monthLabel('2026-10')).toBe('octubre de 2026')
  })
})
