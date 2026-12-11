import { useEffect, useRef, useState } from 'react'
import type { FrequencyChangeSaved } from '../../domain/change-frequency'
import type { PartsChange } from '../../domain/edit-parts'
import { dateErrorCode, errorCode } from '../../domain/errors'
import { canMarkEarlier } from '../../domain/done-on'
import { canMarkDone, dueBadge, type Round } from '../../domain/frequency'
import { roundProgress } from '../../domain/progress'
import { canSkip } from '../../domain/skip'
import type { TaskRename } from '../../domain/rename-task'
import { describeFrequency, partDisplayName, taskDisplayName, type Frequency, type LocalDate, type Task } from '../../domain/task'
import { checkToday, todayNow } from '../../hooks/use-today'
import { useLanguage } from '../../i18n/language-context'
import { AlreadyDoneError, completeParts, completeTask, StalePartsError, StaleTaskError, undoPartCompletion } from '../../storage/tasks'
import { CheckCircle } from './CheckCircle'
import { DueLabel } from './DueLabel'
import type { SaveError } from './SaveErrorNotice'
import { TaskFormSlot } from './TaskFormSlot'
import { TaskMenu, type TaskForm } from './TaskMenu'
import { TaskPartsPanel } from './TaskPartsPanel'

// La tarjeta de una tarea: su frecuencia y cuándo toca (US-28 y US-29). Sin partes, el círculo
// para marcarla como hecha hoy (US-30 y US-65; otro día, desde el menú, US-46); con partes, sus partes plegadas (`TaskPartsPanel`, US-39).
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
  onSaveError,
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
  /** US-47 · No se ha podido marcar (o deshacer): la lista lo dice en su aviso. */
  onSaveError: (error: SaveError) => void
}) {
  const { language, t } = useLanguage()
  // Qué se está guardando: la tarea entera, todas las partes que faltan o una parte (su id).
  // En un círculo (US-65), gira y el lector de pantalla dice «Marcando…» o «Deshaciendo…»; en
  // «Marcar todo como hecho», el botón dice «Guardando…». Mientras, no se puede pulsar nada más.
  const [savingTarget, setSavingTarget] = useState<string | null>(null)
  const saving = savingTarget !== null
  // US-61 · Después de marcar o deshacer en esta tarjeta, su aviso dice lo que ha cambiado (cuándo
  // vuelve a tocar, o cuánto se lleva): el texto de ese momento, que no cambia con lo que pase
  // después (un formulario, la lista que se pone al día). Al cambiar el idioma o el día, o al abrir
  // un formulario, se vacía: las etiquetas de todas las tarjetas cambian a la vez, y el lector no
  // lee ninguna.
  const [announcement, setAnnouncement] = useState('')
  const announceAfterSave = useRef(false)

  // US-47 · Un fallo al marcar o deshacer: sale en el aviso de la lista, con la tarea y la
  // parte, si es solo una. El foco vuelve después a `origin` (el botón pulsado) o, si ya no
  // está, al nombre de la tarea. Si la lista no está al día, se vuelve a cargar.
  function failed(saveError: unknown, partIds: string[], origin: Element | null) {
    let code = errorCode(saveError, 'saveFailed')
    // La base de datos rechaza el día: ¿acaba de cambiar o va mal la fecha del dispositivo?
    if (code === 'deviceDate') code = dateErrorCode(today, todayNow())
    const part = partIds.length === 1 ? task.parts.find((candidate) => candidate.id === partIds[0]) : undefined
    onSaveError({
      code,
      taskName: name,
      partName: part ? partDisplayName(part, language) : undefined,
      returnFocus: () => {
        if (origin instanceof HTMLElement && origin.isConnected && !(origin as HTMLButtonElement).disabled) return origin
        return card.current?.isConnected ? card.current.querySelector<HTMLElement>('h3') : null
      },
    })
    if (code === 'dayChanged') {
      checkToday()
      onStale()
    } else if (saveError instanceof AlreadyDoneError || saveError instanceof StalePartsError || saveError instanceof StaleTaskError) {
      onStale()
    }
  }

  // Solo se muestra como hecho lo que la base de datos ha guardado.
  async function save(target: string, partIds: string[], action: () => Promise<void>) {
    const origin = document.activeElement
    setSavingTarget(target)
    setAnnouncement('')
    try {
      await action()
      announceAfterSave.current = true
    } catch (saveError) {
      failed(saveError, partIds, origin)
    } finally {
      setSavingTarget(null)
    }
  }

  const handleComplete = () =>
    save('task', [], async () => {
      onCompleted(task.id, await completeTask(task, round))
      focusNext.current = true
    })
  const handlePartsDone = (target: string, partIds: string[]) =>
    save(target, partIds, async () => {
      onPartsDone(task.id, round, partIds, await completeParts(task, round, partIds))
      focusNext.current = true
    })
  // US-44 · Al deshacer una parte, el foco se queda en su círculo, ahora vacío (US-65).
  const handleUndo = (partId: string) =>
    save(`undo-${partId}`, [partId], async () => {
      await undoPartCompletion(task.id, round, partId)
      onPartUndone(task.id, round, partId)
      focusAfterUndo.current = partId
    })

  // Al marcar, el foco (teclado y lectores de pantalla) pasa a la primera parte por hacer (no a
  // un círculo de una parte hecha, que la deshace) o, si ya no queda ninguna, al nombre de la
  // tarea: en una tarea sin partes, su círculo desaparece.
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
    const next = card.current?.querySelector<HTMLElement>('.parts .check-circle:not(:disabled):not(.check-circle-done)') ?? card.current?.querySelector('h3')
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

  // US-46 · Marcada en otro día: como al marcarla hoy. En una tarea con partes, las elegidas
  // (US-59).
  function handleMarkedEarlier(doneOn: LocalDate, partIds: string[]) {
    closeForm()
    if (task.parts.length > 0) {
      onPartsDone(task.id, round, partIds, doneOn)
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

  const badge = dueBadge(frequency, round, today, language)
  const progress = hasParts ? roundProgress(task, round) : null
  const changed = progress && canMark ? t.tasks.progress(progress.percent) : badge.label
  useEffect(() => {
    if (saving || !announceAfterSave.current) return
    announceAfterSave.current = false
    setAnnouncement(changed)
  }, [saving, changed])
  useEffect(() => {
    setAnnouncement('')
  }, [language, today])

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
          onOpen={(form) => {
            setAnnouncement('')
            setEditing(form)
          }}
        />
      </div>
      <div className="task-summary">
        <div>
          <p className="muted task-frequency">{describeFrequency(frequency, language)}</p>
          <p className="due">
            <DueLabel badge={badge} withNote />
          </p>
        </div>
        {!hasParts && canMark && (
          <CheckCircle
            done={false}
            label={t.tasks.markDoneLabel(name)}
            busy={savingTarget === 'task'}
            disabled={saving}
            onClick={handleComplete}
          />
        )}
      </div>
      {/* US-65 · Lo que está guardando un círculo, para el lector de pantalla; US-61 · después,
          lo que ha cambiado. */}
      <span className="visually-hidden" role="status">
        {savingTarget === 'task' || (savingTarget !== null && task.parts.some((part) => part.id === savingTarget))
          ? t.tasks.marking
          : savingTarget?.startsWith('undo-')
            ? t.tasks.undoingPart
            : savingTarget === null
              ? announcement
              : ''}
      </span>
      {progress && (
        <TaskPartsPanel
          taskName={name}
          progress={progress}
          canMark={canMark}
          saving={saving}
          savingTarget={savingTarget}
          onMark={handlePartsDone}
          onUndo={handleUndo}
        />
      )}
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
          onMarkEarlierFailed={(saveError, origin) => failed(saveError, [], origin)}
          onClose={closeForm}
          onStale={onStale}
        />
      )}
    </li>
  )
}
