import type { AgendaSummary } from '../../domain/agenda'
import { useLanguage } from '../../i18n/language-context'

/**
 * US-70 · Entre la cabecera y las pestañas: cuántas tareas van con retraso, tocan hoy y tocan
 * más adelante («2 retrasadas · 1 hoy · 5 futuras»), con cada número en el color de su
 * etiqueta (US-64). Sale en las dos pestañas.
 */
export function DueSummary({ summary }: { summary: AgendaSummary }) {
  const { t } = useLanguage()
  return (
    <p className="due-summary">
      <span className="due-summary-overdue">{summary.overdue}</span> {t.home.summaryOverdue(summary.overdue)}
      {' · '}
      <span className="due-summary-today">{summary.today}</span> {t.home.summaryToday()}
      {' · '}
      <span className="due-summary-later">{summary.later}</span> {t.home.summaryLater(summary.later)}
    </p>
  )
}
