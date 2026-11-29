import { useId, useState } from 'react'
import { LineIcon } from '../../components/LineIcon'
import type { RoundProgress } from '../../domain/progress'
import { partDisplayName } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'

/**
 * US-39 · Las partes de una tarea en su tarjeta: la barra con lo que se lleva de la vuelta y,
 * al pulsarla, cada parte con su peso y su botón: «Marcar» o, si ya está hecha, «✓ Hecha» y
 * «Deshacer» (US-44); y «Marcar todo como hecho». Salen plegadas.
 */
export function TaskPartsPanel({
  progress,
  canMark,
  saving,
  savingTarget,
  onMark,
  onUndo,
}: {
  progress: RoundProgress
  /** Si se puede marcar la vuelta que se muestra (las de fin de semana, solo durante su finde). */
  canMark: boolean
  /** Si se está guardando algo en la tarjeta: mientras, no se puede pulsar nada más. */
  saving: boolean
  /** Qué se está guardando: una parte (su id), «all» (todas las que faltan) u otra cosa. */
  savingTarget: string | null
  /** Marca esas partes. `target` es lo que se ha pulsado, para su «Guardando…». */
  onMark: (target: string, partIds: string[]) => void
  /** Deshace esa parte hecha (US-44). */
  onUndo: (partId: string) => void
}) {
  const { language, t } = useLanguage()
  const [open, setOpen] = useState(false)
  const panelId = useId()

  return (
    <>
      <button
        type="button"
        className="progress-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        // El nombre lleva el % que se ve, para que también se pueda pulsar por voz («50 %»). Al
        // cambiar, lo dice el aviso de abajo («Llevas 75 %»), sin repetirlo en el botón.
        aria-label={`${t.tasks.parts} · ${progress.percent} %`}
        onClick={() => setOpen(!open)}
      >
        <progress aria-hidden="true" max={100} value={progress.percent} />
        <span className="progress" aria-hidden="true">
          {progress.percent} %
        </span>
        <LineIcon name="chevron" />
      </button>
      <span id={`${panelId}-progress`} className="visually-hidden" aria-live="polite">
        {canMark && t.tasks.progress(progress.percent)}
      </span>
      <div id={panelId} className="task-parts-panel" hidden={!open}>
        {/* `role="list"`: sin viñetas, VoiceOver deja de tratarla como una lista. */}
        <ul role="list" className="parts" aria-label={t.tasks.parts}>
          {progress.parts.map(({ part, done }) => {
            const partName = partDisplayName(part, language)
            return (
              <li key={part.id} className={done ? 'part-done' : undefined} data-part={part.id}>
                <span>
                  {partName} {part.weight} %
                </span>
                {done && (
                  <>
                    <span className="part-status">
                      <LineIcon name="check" /> {t.tasks.partDone}
                    </span>
                    <button
                      type="button"
                      className="button-secondary part-undo"
                      aria-label={t.tasks.undoPartLabel(partName)}
                      onClick={() => onUndo(part.id)}
                      disabled={saving}
                    >
                      {savingTarget === `undo-${part.id}` ? t.tasks.saving : t.tasks.undoPart}
                    </button>
                  </>
                )}
                {canMark && !done && (
                  <button
                    type="button"
                    className="button-secondary"
                    aria-label={t.tasks.markPartLabel(partName)}
                    onClick={() => onMark(part.id, [part.id])}
                    disabled={saving}
                  >
                    {savingTarget === part.id ? t.tasks.saving : t.tasks.markPart}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
        {/* Con una sola parte por hacer, su botón ya lo marca todo. */}
        {canMark && progress.remaining.length > 1 && (
          <button
            type="button"
            onClick={() => onMark('all', progress.remaining.map((part) => part.id))}
            disabled={saving}
          >
            {savingTarget === 'all' ? t.tasks.saving : t.tasks.markAll}
          </button>
        )}
      </div>
    </>
  )
}
