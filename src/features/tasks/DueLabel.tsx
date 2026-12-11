import type { DueBadge } from '../../domain/frequency'

/**
 * US-64 · La etiqueta de color de cuándo toca una tarea («42 días de retraso», «Toca hoy»…) y,
 * con `withNote`, lo que va a su lado («Tocaba el …»). La usan la tarjeta de «Qué toca» y la
 * compacta del modo de selección (US-71), para que no se desfasen.
 */
export function DueLabel({ badge, withNote = false }: { badge: DueBadge; withNote?: boolean }) {
  return (
    <>
      <span className={`due-badge due-${badge.tone}`}>{badge.label}</span>
      {withNote && badge.note && (
        <>
          {' '}
          <span className="due-note">{badge.note}</span>
        </>
      )}
    </>
  )
}
