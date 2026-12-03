import { useEffect, useRef, useState } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import type { FrequencyChangeSaved } from '../../domain/change-frequency'
import type { PartsChange } from '../../domain/edit-parts'
import { errorCode, type ErrorCode } from '../../domain/errors'
import { canMarkEarlier } from '../../domain/done-on'
import { canMarkDone, describeDue, type Round } from '../../domain/frequency'
import { roundProgress } from '../../domain/progress'
import { canSkip } from '../../domain/skip'
import type { TaskRename } from '../../domain/rename-task'
import { describeFrequency, taskDisplayName, type Frequency, type LocalDate, type Task } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { AlreadyDoneError, completeParts, completeTask, StalePartsError, StaleTaskError, undoPartCompletion } from '../../storage/tasks'
import { TaskFormSlot } from './TaskFormSlot'
import { TaskMenu, type TaskForm } from './TaskMenu'
import { TaskPartsPanel } from './TaskPartsPanel'

// La tarjeta de una tarea: su frecuencia y cuándo toca (US-28 y US-29). Sin partes, el botón
// para marcarla como hecha hoy (US-30; otro día, desde el menú, US-46); con partes, sus partes plegadas (`TaskPartsPanel`, US-39).
// Arriba, el menú de tres puntos (`TaskMenu`), que abre en la tarjeta uno de sus formularios
// (`TaskFormSlot`).

export function TaskItem({
  task,
  active,
  otherTasks,
  round,
  today,
  onCompleted,
  onPartsDone,
  onPartUndone,
  onDueOnChanged,
  onMovedWeekend,
  onRenamed,
  onPartsChanged,
  onFrequencyChanged,
  onCancelled,
  onStale,
}: {
  task: Task
  active: boolean
  /** Las tareas del hogar, para no repetir un nombre al renombrarla (US-54). */
  otherTasks: Task[]
  /** La vuelta que se muestra (las puntuales ya hechas no llegan aquí). */
  round: Round
  today: LocalDate
  onCompleted: (taskId: string, completedOn: LocalDate) => void
  /** Se han marcado esas partes en la vuelta (ya guardadas). */
  onPartsDone: (taskId: string, round: Round, partIds: string[], completedOn: LocalDate) => void
  /** Se ha deshecho esa parte hecha en la vuelta (ya guardado, US-44). */
  onPartUndone: (taskId: string, round: Round, partId: string) => void
  /**
   * Se ha puesto, cambiado o quitado la fecha de una puntual, o se ha cambiado cuándo toca la
   * próxima vez una de cada N días (ya guardada).
   */
  onDueOnChanged: (taskId: string, dueOn: LocalDate | null) => void
  /** Se ha movido una tarea de fin de semana al finde de ese sábado (ya guardado). */
  onMovedWeekend: (taskId: string, saturday: LocalDate) => void
  /** Se ha renombrado la tarea o alguna de sus partes (ya guardado). */
  onRenamed: (taskId: string, rename: TaskRename) => void
  /**
   * Se han cambiado las partes (ya guardado), con los ids de las nuevas y, si con el cambio se
   * ha completado la vuelta, el día (US-51).
   */
  onPartsChanged: (taskId: string, change: PartsChange, newPartIds: string[], completedOn: LocalDate | null) => void
  /**
   * Se ha cambiado la frecuencia (ya guardado), con lo que ha puesto la base de datos: desde
   * qué día cuenta, si toca hoy, la última vez y adónde han pasado las partes hechas (US-53).
   */
  onFrequencyChanged: (taskId: string, frequency: Frequency, saved: FrequencyChangeSaved) => void
  /** Se ha cancelado la tarea (ya guardado, US-32): sale de la lista. */
  onCancelled: (taskId: string) => void
  /** La lista no está al día (se marcó en otro dispositivo): hay que volver a cargarla. */
  onStale: () => void
}) {
  const { language, t } = useLanguage()
  // Qué se está guardando: la tarea entera, todas las partes que faltan o una parte (su id).
  // El «Guardando…» sale en el botón pulsado; mientras, los demás no se pueden pulsar.
  const [savingTarget, setSavingTarget] = useState<string | null>(null)
  const saving = savingTarget !== null
  const [error, setError] = useState<ErrorCode | null>(null)

  // Solo se muestra como hecho lo que la base de datos ha guardado.
  async function save(target: string, action: () => Promise<void>) {
    setSavingTarget(target)
    setError(null)
    try {
      await action()
    } catch (saveError) {
      setError(errorCode(saveError, 'saveFailed'))
      if (saveError instanceof AlreadyDoneError || saveError instanceof StalePartsError || saveError instanceof StaleTaskError) onStale()
    } finally {
      setSavingTarget(null)
    }
  }

  const handleComplete = () =>
    save('task', async () => {
      onCompleted(task.id, await completeTask(task, round))
      focusNext.current = true
    })
  const handlePartsDone = (target: string, partIds: string[]) =>
    save(target, async () => {
      onPartsDone(task.id, round, partIds, await completeParts(task, round, partIds))
      focusNext.current = true
    })
  // US-44 · Al deshacer una parte, el foco pasa a su «Marcar», que sale en lugar de «Deshacer».
  const handleUndo = (partId: string) =>
    save(`undo-${partId}`, async () => {
      await undoPartCompletion(task.id, round, partId)
      onPartUndone(task.id, round, partId)
      focusAfterUndo.current = partId
    })

  // Al marcar una parte, su botón desaparece. Para que el foco no se pierda (teclado y
  // lectores de pantalla), pasa a la primera parte por hacer (no a un «Deshacer») o, si ya no
  // queda ninguna, al nombre de la tarea.
  const card = useRef<HTMLLIElement>(null)
  const focusNext = useRef(false)
  const focusAfterUndo = useRef<string | null>(null)
  useEffect(() => {
    if (saving) return
    if (focusAfterUndo.current !== null) {
      const partId = focusAfterUndo.current
      focusAfterUndo.current = null
      const markButton = card.current?.querySelector<HTMLElement>(`[data-part="${partId}"] button:not(:disabled)`)
      ;(markButton ?? card.current?.querySelector<HTMLElement>('h3'))?.focus()
      return
    }
    if (!focusNext.current) return
    focusNext.current = false
    const next = card.current?.querySelector<HTMLElement>('.parts button:not(:disabled):not(.part-undo)') ?? card.current?.querySelector('h3')
    next?.focus()
  }, [saving, task.partCompletions])

  // El formulario abierto (uno cada vez). Al cerrarlo, el foco vuelve al menú de la tarjeta.
  const [editing, setEditing] = useState<TaskForm | null>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const focusAfterForm = useRef(false)
  useEffect(() => {
    if (!editing && focusAfterForm.current) {
      focusAfterForm.current = false
      menuButton.current?.focus()
    }
  }, [editing])

  function closeForm() {
    focusAfterForm.current = true
    setEditing(null)
  }

  // US-46 · Marcada en otro día: como al marcarla hoy, con las partes que faltaban, si las hay.
  function handleMarkedEarlier(doneOn: LocalDate) {
    closeForm()
    if (task.parts.length > 0) {
      const remaining = roundProgress(task, round).remaining.map((part) => part.id)
      onPartsDone(task.id, round, remaining, doneOn)
    } else {
      onCompleted(task.id, doneOn)
    }
  }

  // US-49 · Saltada: pasa a la vuelta siguiente, como si se hubiera hecho ese día.
  function handleSkipped(skippedOn: LocalDate) {
    closeForm()
    onCompleted(task.id, skippedOn)
  }

  const canMark = canMarkDone(task, round, today)
  const hasParts = task.parts.length > 0
  const name = taskDisplayName(task, language)
  const { frequency } = task

  return (
    <li className="card task-card" ref={card} data-task={task.id}>
      <div className="task-heading">
        <h3 tabIndex={-1}>{name}</h3>
        <TaskMenu
          task={task}
          name={name}
          active={active}
          disabled={saving || editing !== null}
          canMarkEarlier={canMarkEarlier(task, round, today)}
          canSkip={canSkip(task, round, today)}
          buttonRef={menuButton}
          onOpen={setEditing}
        />
      </div>
      <div className="task-summary">
        <div>
          <p className="muted task-frequency">{describeFrequency(frequency, language)}</p>
          <p className="due" aria-live="polite">{describeDue(frequency, round, today, language)}</p>
        </div>
        {!hasParts && canMark && (
          <button
            type="button"
            className="button-secondary"
            aria-label={t.tasks.markDone}
            onClick={handleComplete}
            disabled={saving}
            aria-busy={saving}
          >
            {t.tasks.markPart}
          </button>
        )}
      </div>
      {savingTarget === 'task' && <p className="muted" role="status">{t.tasks.saving}</p>}
      {hasParts && (
        <TaskPartsPanel
          progress={roundProgress(task, round)}
          canMark={canMark}
          saving={saving}
          savingTarget={savingTarget}
          onMark={handlePartsDone}
          onUndo={handleUndo}
        />
      )}
      {error && <ErrorMessage>{t.errors[error]}</ErrorMessage>}
      {editing && (
        <TaskFormSlot
          form={editing}
          task={task}
          name={name}
          otherTasks={otherTasks}
          round={round}
          today={today}
          onDueOnChanged={(dueOn) => onDueOnChanged(task.id, dueOn)}
          onMovedWeekend={(saturday) => onMovedWeekend(task.id, saturday)}
          onFrequencyChanged={(changed, saved) => onFrequencyChanged(task.id, changed, saved)}
          onRenamed={(rename) => onRenamed(task.id, rename)}
          onPartsChanged={(change, newPartIds, completedOn) => onPartsChanged(task.id, change, newPartIds, completedOn)}
          onCancelled={() => onCancelled(task.id)}
          onMarkedEarlier={handleMarkedEarlier}
          onSkipped={handleSkipped}
          onClose={closeForm}
          onStale={onStale}
        />
      )}
    </li>
  )
}
