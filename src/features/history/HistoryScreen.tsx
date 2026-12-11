import { useEffect, useRef, useState } from 'react'
import { LineIcon } from '../../components/LineIcon'
import { ErrorMessage } from '../../components/ErrorMessage'
import { SignInAgainButton } from '../../components/SignInAgainButton'
import {
  withinUndoDays,
  type RoundOutcome,
} from '../../domain/history'
import { describeHistoryDay, describeOutcome, describeWeekendDays } from '../../domain/history-text'
import { errorCode, type ErrorCode } from '../../domain/errors'
import { taskDisplayName } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { restoreTask, StaleTaskError, undoRound } from '../../storage/tasks'
import { useToday } from '../../hooks/use-today'
import { RoundDetailPanel } from './RoundDetailPanel'
import { UndoConfirmation } from './UndoConfirmation'
import { useHistory } from './use-history'

/**
 * US-63 · Un fallo al deshacer: de qué tarea, si era «No la hice» (`undo`) o «Reactivar»
 * (`restore`), por qué y si aún hay que llevar el foco.
 */
type UndoError = { taskId: string; kind: 'undo' | 'restore'; code: ErrorCode; focus: boolean }

/** El icono de cada estado. US-49 · La saltada, una flecha curvada hacia delante. */
const STATUS_ICONS: Record<RoundOutcome['status'], 'check' | 'partial' | 'cross' | 'skip'> = {
  completed: 'check',
  partial: 'partial',
  skipped: 'skip',
  notCompleted: 'cross',
  cancelled: 'cross',
}

// US-31 · «Histórico»: cómo acabó cada vuelta de las tareas, agrupado por día, de lo más
// reciente a lo más antiguo, de 4 en 4 semanas («Ver más»). US-43 · La última vuelta
// completada de cada tarea se puede deshacer. US-32 · El día en que se cancela una tarea sale
// «Cancelada», y se puede deshacer. US-63 · Las dos cosas: «No la hice» (hasta 7 días después
// de hacerla) y «Reactivar». US-73 · Con un icono en la tarjeta, donde estaba el menú de tres
// puntos; «No la hice» (y «No la salté») pide confirmación en la tarjeta. Al deshacer, el
// histórico y «Qué toca» se ponen al día (`onTasksChanged`). US-58 · Cada vuelta tiene su
// detalle, plegado.
export function HistoryScreen({ onTasksChanged }: { onTasksChanged: () => void }) {
  const { language, t } = useLanguage()
  const today = useToday()
  const { state, openedOn, loadMore, reload } = useHistory(today)
  // Qué tarea se está deshaciendo (una vuelta, US-43, o su cancelación, US-32) y, si ha
  // fallado, por qué y qué se deshacía. US-63 · Si la entrada sigue en el histórico, el aviso
  // sale en su tarjeta y el foco va a su icono (US-73); si ha desaparecido al volver a cargar
  // (ya se había deshecho en otro dispositivo, o pasó el plazo), bajo el título, con el foco.
  const [undoing, setUndoing] = useState<string | null>(null)
  const [undoError, setUndoError] = useState<UndoError | null>(null)
  // US-73 · La tarjeta con la confirmación de «No la hice» (o «No la salté») abierta.
  const [confirming, setConfirming] = useState<string | null>(null)
  // Si «Ver más» falla porque la sesión ha caducado, «Volver a entrar» sale en su lugar, con el
  // foco (#148).
  const moreError = state.status === 'loaded' ? state.moreError : undefined
  const signInAgainRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (moreError === 'sessionExpiredLoad') signInAgainRef.current?.focus()
  }, [moreError])

  async function handleUndo(taskId: string, kind: UndoError['kind'], action: () => Promise<void>) {
    setUndoing(taskId)
    setUndoError(null)
    try {
      await action()
      onTasksChanged()
      // Los botones siguen desactivados hasta que llega el histórico nuevo, para no pulsar dos
      // veces lo que ya se ha deshecho.
      await reload(true)
      // El foco, al título: lo deshecho sale del histórico.
      headingRef.current?.focus({ preventScroll: true })
    } catch (error) {
      setUndoError({ taskId, kind, code: errorCode(error, 'saveFailed'), focus: true })
      if (error instanceof StaleTaskError) {
        onTasksChanged()
        await reload(false)
      }
    } finally {
      setUndoing(null)
    }
  }

  // US-63 · Si el aviso va en una tarjeta, la que sigue pudiendo deshacer eso (`kind`).
  const errorInCard =
    undoError !== null &&
    state.status === 'loaded' &&
    state.days.some(({ day, entries }) =>
      entries.some(
        (entry) =>
          entry.task.id === undoError.taskId &&
          (undoError.kind === 'restore' ? entry.restore : entry.undo && withinUndoDays(day, today)),
      ),
    )

  // US-73 · Si la tarjeta con la confirmación abierta ya no se puede deshacer al ponerse al día
  // el histórico (deshecha en otro dispositivo, o ha pasado el plazo), la confirmación se cierra,
  // para que no vuelva a abrirse sola si la entrada vuelve; si el foco estaba en ella, al título.
  const confirmingUndoable =
    confirming !== null &&
    state.status === 'loaded' &&
    state.days.some(({ day, entries }) =>
      entries.some((entry) => entry.task.id === confirming && entry.undo && withinUndoDays(day, today)),
    )
  useEffect(() => {
    if (confirming === null || confirmingUndoable) return
    setConfirming(null)
    if (document.activeElement === document.body) headingRef.current?.focus({ preventScroll: true })
  }, [confirming, confirmingUndoable])

  // Después de un fallo, con el histórico ya al día, el foco va al icono de su tarjeta o, si ya
  // no está, al título (con el aviso debajo). Una vez.
  useEffect(() => {
    if (!undoError?.focus || undoing !== null) return
    const action = errorInCard ? actionButton(undoError.taskId) : null
    ;(action ?? headingRef.current)?.focus({ preventScroll: true })
    setUndoError({ ...undoError, focus: false })
  }, [undoError, undoing, errorInCard])

  /** US-73 · El icono de la tarjeta de esa tarea. */
  function actionButton(taskId: string) {
    return document.querySelector<HTMLButtonElement>(`[data-undo-task="${taskId}"] .history-action`)
  }

  /** US-73 · Cierra la confirmación sin deshacer: el foco vuelve al icono. */
  function keepRound(taskId: string) {
    setConfirming(null)
    actionButton(taskId)?.focus()
  }

  /** El texto del aviso: si el nombre está ocupado al reactivar, con el nombre y qué hacer. */
  function undoErrorText(error: UndoError, name: string): string {
    return error.code === 'duplicateTaskName' && error.kind === 'restore'
      ? t.history.reactivateNameTaken(name)
      : t.errors[error.code]
  }

  // Al abrirla, el foco va al título, para que los lectores de pantalla sepan dónde están.
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [])

  // Después de «Ver más», el foco va al primer día que ha llegado; si no ha llegado nada y ya
  // no hay «Ver más», al título, para que no se pierda con el botón.
  const loadedMore = state.status === 'loaded' ? state.loadedMore : undefined
  const hasMore = state.status === 'loaded' && state.hasMore
  useEffect(() => {
    if (!loadedMore) return
    if (loadedMore.firstDay !== null) document.getElementById(`history-${loadedMore.firstDay}`)?.focus()
    else if (!hasMore) headingRef.current?.focus()
  }, [loadedMore, hasMore])

  // Si lo que se ve no está al día (se ha deshecho algo, pero no se ha podido volver a cargar),
  // los iconos se desactivan: deshacer otra vez lo ya deshecho diría que cambió en otro dispositivo.
  const actionsDisabled = undoing !== null || (state.status === 'loaded' && state.outdated === true)

  return (
    <section className="stack history" aria-labelledby="history-heading">
      <h2 id="history-heading" ref={headingRef} tabIndex={-1}>
        {t.history.title}
      </h2>
      <p className="muted history-range">{t.history.range(state.status === 'loaded' ? state.weeks : 4)}</p>
      {undoError && !errorInCard && <ErrorMessage>{t.errors[undoError.code]}</ErrorMessage>}
      {state.status === 'loaded' && state.outdated && <ErrorMessage>{t.history.savedButNotReloaded}</ErrorMessage>}

      {state.status === 'loading' && <p className="muted">{t.history.loading}</p>}
      {state.status === 'error' && <ErrorMessage>{t.errors[state.error]}</ErrorMessage>}
      {state.status === 'error' && state.error === 'sessionExpiredLoad' && <SignInAgainButton />}
      {state.status === 'loaded' && (
        <>
          {state.days.length === 0 && (
            <p className="muted">{state.hasMore ? t.history.emptyPage : t.history.empty}</p>
          )}
          {state.days.map(({ day, entries }) => (
            <section key={day} className="history-day" aria-labelledby={`history-${day}`}>
              <h3 id={`history-${day}`} tabIndex={-1}>
                {describeHistoryDay(day, openedOn, language)}
              </h3>
              <ul role="list" className="history-list">
                {entries.map(({ task, outcome, detail, undo: undoable, restore }) => {
                  const name = taskDisplayName(task, language)
                  // US-63 · Con el día de hoy al día: si pasa el plazo con el histórico abierto,
                  // «No la hice» desaparece.
                  const undo = undoable && withinUndoDays(day, today) ? undoable : undefined
                  return (
                    <li
                      key={`${task.id}-${outcome.status}`}
                      className="card history-entry"
                      data-undo-task={undo || restore ? task.id : undefined}
                    >
                      <div className="history-entry-head">
                        <span className="history-task">{name}</span>
                        {/* US-73 · Lo que se puede deshacer (US-63), con un icono. */}
                        {undo && (
                          <button
                            type="button"
                            className="icon-button history-action"
                            // US-49 · En una vuelta saltada, «No la salté».
                            aria-label={
                              outcome.status === 'skipped' ? t.history.notSkippedLabel(name) : t.history.notDoneLabel(name)
                            }
                            title={outcome.status === 'skipped' ? t.history.notSkipped : t.history.notDone}
                            aria-expanded={confirming === task.id}
                            disabled={actionsDisabled}
                            onClick={() => setConfirming(confirming === task.id ? null : task.id)}
                          >
                            <LineIcon name="undo" />
                          </button>
                        )}
                        {restore && (
                          <button
                            type="button"
                            className="icon-button history-action"
                            aria-label={t.history.reactivateLabel(name)}
                            title={t.history.reactivate}
                            disabled={actionsDisabled}
                            onClick={() => {
                              setConfirming(null)
                              void handleUndo(task.id, 'restore', () => restoreTask(task.id))
                            }}
                          >
                            <LineIcon name="reactivate" />
                          </button>
                        )}
                      </div>
                      <span className={`history-status history-${outcome.status}`}>
                        <LineIcon name={STATUS_ICONS[outcome.status]} />
                        {describeOutcome(outcome, language)}
                      </span>
                      {(outcome.status === 'partial' || outcome.status === 'notCompleted' || outcome.status === 'skipped') &&
                        outcome.weekend !== null && (
                          <span className="muted history-weekend">{describeWeekendDays(outcome.weekend, language)}</span>
                        )}
                      {undoing === task.id && (
                        <span className="muted history-undoing" role="status">
                          {t.history.undoing}
                        </span>
                      )}
                      {errorInCard && undoError?.taskId === task.id && (undo || restore) && (
                        <div className="history-entry-error">
                          <ErrorMessage>{undoErrorText(undoError, name)}</ErrorMessage>
                        </div>
                      )}
                      {detail && <RoundDetailPanel detail={detail} taskName={name} />}
                      {/* US-73 · Al final de la tarjeta, para que no mueva la flecha del detalle. */}
                      {undo && confirming === task.id && (
                        <UndoConfirmation
                          question={outcome.status === 'skipped' ? t.history.notSkippedQuestion : t.history.notDoneQuestion}
                          onKeep={() => keepRound(task.id)}
                          onConfirm={() => {
                            setConfirming(null)
                            void handleUndo(task.id, 'undo', () => undoRound(task.id, undo.startsOn))
                          }}
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
          {/* Siempre en la página: los lectores de pantalla solo leen lo que cambia dentro. */}
          <p role="status" className="muted">
            {state.days.length > 0 && state.loadedMore?.firstDay === null && t.history.emptyMore}
          </p>
          {state.moreError && <ErrorMessage>{t.errors[state.moreError]}</ErrorMessage>}
          {state.moreError === 'sessionExpiredLoad' ? (
            <SignInAgainButton buttonRef={signInAgainRef} />
          ) : state.hasMore && (
            <button
              type="button"
              className="button-secondary"
              onClick={loadMore}
              // Mientras se deshace algo, el histórico se va a volver a cargar: «Ver más» esperaría
              // las semanas de antes y las pondría detrás de las nuevas.
              disabled={state.loadingMore || undoing !== null}
            >
              {state.loadingMore ? t.history.loadingMore : t.history.more}
            </button>
          )}
        </>
      )}
    </section>
  )
}
