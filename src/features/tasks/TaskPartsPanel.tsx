import { useId, useState } from 'react'
import { LineIcon } from '../../components/LineIcon'
import { capitalize, formatShortDate } from '../../domain/dates'
import type { RoundProgress } from '../../domain/progress'
import { partDisplayName } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { CheckCircle } from './CheckCircle'

/**
 * US-39 · Las partes de una tarea en su tarjeta: la barra con lo que se lleva de la vuelta y,
 * al pulsarla, cada parte con su peso y, a la derecha, su círculo (US-65): vacío, para marcarla,
 * o verde con «✓», para deshacerla (US-44), con el nombre atenuado y debajo el día en que se hizo
 * (US-59); y «Marcar todo como hecho», un texto verde con un doble «✓». Salen plegadas.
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
  /** Marca esas partes. `target` es lo que se ha pulsado, para su «Marcando…» o «Guardando…». */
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
          {progress.parts.map(({ part, done, doneOn }) => {
            const partName = partDisplayName(part, language)
            return (
              <li key={part.id} className={done ? 'part-done' : undefined} data-part={part.id}>
                {/* El nombre, el peso a la derecha y, debajo del nombre, el día en que se hizo. */}
                <span className="part-name">{partName}</span>{' '}
                <span className="part-weight">{part.weight} %</span>
                {done && doneOn && (
                  <span className="part-done-on">
                    <span className="visually-hidden">{t.tasks.partDoneOn} </span>
                    {capitalize(formatShortDate(doneOn, language))}
                  </span>
                )}
                {done ? (
                  <CheckCircle
                    done
                    label={t.tasks.undoPartLabel(partName)}
                    busy={savingTarget === `undo-${part.id}`}
                    disabled={saving}
                    onClick={() => onUndo(part.id)}
                  />
                ) : (
                  canMark && (
                    <CheckCircle
                      done={false}
                      label={t.tasks.markPartLabel(partName)}
                      busy={savingTarget === part.id}
                      disabled={saving}
                      onClick={() => onMark(part.id, [part.id])}
                    />
                  )
                )}
              </li>
            )
          })}
        </ul>
        {/* Con una sola parte por hacer, su botón ya lo marca todo. */}
        {canMark && progress.remaining.length > 1 && (
          <button
            type="button"
            className="mark-all"
            onClick={() => onMark('all', progress.remaining.map((part) => part.id))}
            disabled={saving}
          >
            <LineIcon name="checks" />
            {savingTarget === 'all' ? t.tasks.saving : t.tasks.markAll}
          </button>
        )}
      </div>
    </>
  )
}
