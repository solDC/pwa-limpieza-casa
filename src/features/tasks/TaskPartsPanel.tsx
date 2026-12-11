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
 *
 * US-61 · Cada botón dice de qué tarea es («Partes de Superficies · 50 %», «Marcar Cocina de
 * Superficies como hecha»), para que no haya dos iguales en «Qué toca». Lo que cambia al marcar
 * lo dice el aviso de la tarjeta (`TaskItem`), no este panel.
 */
export function TaskPartsPanel({
  taskName,
  progress,
  canMark,
  saving,
  savingTarget,
  onMark,
  onUndo,
}: {
  /** El nombre de la tarea, como se ve, para los nombres de los botones. */
  taskName: string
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
        // El nombre lleva la tarea y el % que se ve, para que también se pueda pulsar por voz
        // («50 %»). Al marcar, lo nuevo lo dice el aviso de la tarjeta («Llevas 75 %»).
        aria-label={t.tasks.partsToggleLabel(taskName, progress.percent)}
        onClick={() => setOpen(!open)}
      >
        <progress aria-hidden="true" max={100} value={progress.percent} />
        <span className="progress" aria-hidden="true">
          {progress.percent} %
        </span>
        <LineIcon name="chevron" />
      </button>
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
                    label={t.tasks.undoPartLabel(partName, taskName)}
                    busy={savingTarget === `undo-${part.id}`}
                    disabled={saving}
                    onClick={() => onUndo(part.id)}
                  />
                ) : (
                  canMark && (
                    <CheckCircle
                      done={false}
                      label={t.tasks.markPartLabel(partName, taskName)}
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
            // Mientras se guarda, se lee lo que se ve («Guardando…»).
            aria-label={savingTarget === 'all' ? undefined : t.tasks.markAllLabel(taskName)}
          >
            <LineIcon name="checks" />
            {savingTarget === 'all' ? t.tasks.saving : t.tasks.markAll}
          </button>
        )}
      </div>
    </>
  )
}
