import type { BankSync } from '../../api/client'

/** Qué decir tras sincronizar con el banco, en Ajustes y en Importar (OF-1401, OF-1815). */
export function syncMessage(result: BankSync): string {
  const error = result.links.find((l) => l.error)?.error
  if (result.skipped_reason) return result.skipped_reason
  if (error) return `El banco no respondió: ${error}`
  const reconciled = result.links.reduce((total, l) => total + l.reconciled, 0)
  const news = result.created === 1 ? '1 movimiento nuevo' : `${result.created} movimientos nuevos`
  return reconciled > 0 ? `${news} · ${reconciled} conciliados con lo que ya tenías` : news
}
