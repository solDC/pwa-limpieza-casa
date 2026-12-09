import type { FrequencyChangeSaved } from '../../domain/change-frequency'
import type { PartsChange } from '../../domain/edit-parts'
import { dueDate, isWeekend, moveWeekendOptions, type Round } from '../../domain/frequency'
import { dueOnError, earliestNextDueOn, nextDueOnError } from '../../domain/new-task'
import type { TaskRename } from '../../domain/rename-task'
import type { Frequency, LocalDate, Task } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { setTaskDueOn, setTaskNextDueOn } from '../../storage/tasks'
import { CancelTaskForm } from './CancelTaskForm'
import { DoneOnForm } from './DoneOnForm'
import { DueOnForm } from './DueOnForm'
import { FrequencyForm } from './FrequencyForm'
import { MoveWeekendForm } from './MoveWeekendForm'
import { PartsForm } from './PartsForm'
import { RenameForm } from './RenameForm'
import { SkipRoundForm } from './SkipRoundForm'
import type { TaskForm } from './TaskMenu'

/**
 * El formulario abierto en la tarjeta de una tarea, el que se ha elegido en su menú: la fecha
 * de una puntual o de una de cada N días (US-38 y US-41), el finde de una de fin de semana
 * (US-42), la frecuencia (US-53), el nombre (US-54), las partes (US-51), cancelarla (US-32),
 * marcarla como hecha en un día anterior (US-46) o saltar su vuelta (US-49).
 */
export function TaskFormSlot({
  form,
  task,
  name,
  otherTasks,
  round,
  today,
  onDueOnChanged,
  onMovedWeekend,
  onFrequencyChanged,
  onRenamed,
  onPartsChanged,
  onCancelled,
  onMarkedEarlier,
  onSkipped,
  onMarkEarlierFailed,
  onClose,
  onStale,
}: {
  form: TaskForm
  task: Task
  /** El nombre de la tarea, en el idioma elegido. */
  name: string
  otherTasks: Task[]
  round: Round
  today: LocalDate
  onDueOnChanged: (dueOn: LocalDate | null) => void
  onMovedWeekend: (saturday: LocalDate) => void
  onFrequencyChanged: (frequency: Frequency, saved: FrequencyChangeSaved) => void
  onRenamed: (rename: TaskRename) => void
  onPartsChanged: (change: PartsChange, newPartIds: string[], completedOn: LocalDate | null) => void
  /** Se ha cancelado la tarea (US-32): sale de la lista. */
  onCancelled: () => void
  /** Se ha marcado como hecha ese día (US-46): con partes, las elegidas (US-59). */
  onMarkedEarlier: (doneOn: LocalDate, partIds: string[]) => void
  /** Se ha saltado la vuelta (US-49), ese día: pasa a la siguiente, como si se hubiera hecho. */
  onSkipped: (skippedOn: LocalDate) => void
  /**
   * US-47 · No se ha podido marcar en otro día: lo dice el aviso de la lista, y el foco vuelve
   * después a `origin` (el botón pulsado). El formulario sigue abierto, con el día elegido.
   */
  onMarkEarlierFailed: (error: unknown, origin: Element | null) => void
  onClose: () => void
  onStale: () => void
}) {
  const { language } = useLanguage()
  const { frequency } = task

  switch (form) {
    case 'doneOn':
      return (
        <DoneOnForm
          task={task}
          taskName={name}
          round={round}
          today={today}
          onSaved={onMarkedEarlier}
          onFailed={onMarkEarlierFailed}
          onClose={onClose}
        />
      )
    case 'skip':
      return (
        <SkipRoundForm
          task={task}
          taskName={name}
          round={round}
          today={today}
          onSkipped={onSkipped}
          onClose={onClose}
          onStale={onStale}
        />
      )
    case 'dueOn':
      if (isWeekend(frequency)) {
        return (
          <MoveWeekendForm
            taskId={task.id}
            taskName={name}
            options={moveWeekendOptions(task, round, today)}
            onSaved={onMovedWeekend}
            onClose={onClose}
            onStale={onStale}
            today={today}
          />
        )
      }
      return (
        <DueOnForm
          taskId={task.id}
          taskName={name}
          dueOn={dueDate(frequency, round)}
          // US-41 · En las de cada N días, desde mañana si ya se ha hecho hoy (no se podría
          // volver a marcar hasta entonces).
          min={frequency.kind === 'oneOff' ? today : earliestNextDueOn(today, task.lastCompletedOn)}
          validate={(value) =>
            frequency.kind === 'oneOff'
              ? dueOnError(value || null, today, language)
              : nextDueOnError(value, today, task.lastCompletedOn, language)
          }
          save={(dueOn) =>
            frequency.kind === 'oneOff' ? setTaskDueOn(task.id, dueOn) : setTaskNextDueOn(task.id, dueOn)
          }
          // Solo la fecha de una puntual se puede quitar: una de cada N días siempre toca algún día.
          remove={frequency.kind === 'oneOff' ? () => setTaskDueOn(task.id, null) : undefined}
          onSaved={onDueOnChanged}
          onClose={onClose}
          onStale={onStale}
          today={today}
        />
      )
    case 'frequency':
      return (
        <FrequencyForm
          task={task}
          taskName={name}
          round={round}
          today={today}
          onSaved={onFrequencyChanged}
          onClose={onClose}
          onStale={onStale}
        />
      )
    case 'name':
      return <RenameForm task={task} otherTasks={otherTasks} onSaved={onRenamed} onClose={onClose} onStale={onStale} today={today} />
    case 'cancel':
      return (
        <CancelTaskForm taskId={task.id} taskName={name} onCancelled={onCancelled} onClose={onClose} onStale={onStale} today={today} />
      )
    case 'parts':
      return (
        <PartsForm task={task} taskName={name} round={round} onSaved={onPartsChanged} onClose={onClose} onStale={onStale} today={today} />
      )
  }
}
