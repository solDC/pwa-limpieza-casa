import { useEffect, useRef, type FormEvent } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import type { LocalDate } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { cancelTask } from '../../storage/tasks'
import { FormActions } from './FormActions'
import { useTaskSave } from './use-task-save'

// US-32 · Cancelar una tarea, dentro de su tarjeta: pide confirmación antes, porque la tarea
// deja de salir en «Qué toca» (la cancelación se deshace desde el histórico). Lo hecho sigue
// en el histórico.
export function CancelTaskForm({
  taskId,
  taskName,
  onCancelled,
  onClose,
  onStale,
  today,
}: {
  taskId: string
  /** El nombre de la tarea, en el idioma elegido. */
  taskName: string
  /** Se ha cancelado (ya guardado): sale de la lista. */
  onCancelled: () => void
  /** «No»: se queda como estaba. */
  onClose: () => void
  /** Ya estaba cancelada (en otro dispositivo): hay que volver a cargar la lista. */
  onStale: () => void
  /** Hoy, el de la lista. */
  today: LocalDate
}) {
  const { t } = useLanguage()
  // Al abrirlo, el foco va a «No»: cancelar sin querer cuesta más que no hacerlo.
  const keepButton = useRef<HTMLButtonElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  // #148 · Si falla el guardado, el foco vuelve al botón pulsado.
  const { saving, saveError, run } = useTaskSave({ today, onStale, focusTarget: () => submitButton.current })
  useEffect(() => keepButton.current?.focus(), [])

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      await cancelTask(taskId)
      onCancelled()
    })
  }

  return (
    <form className="stack" aria-label={t.tasks.cancelTaskForm(taskName)} onSubmit={handleSubmit}>
      <p>{t.tasks.cancelTaskQuestion(taskName)}</p>
      {saveError && <ErrorMessage>{t.errors[saveError]}</ErrorMessage>}
      <FormActions
        saving={saving}
        onClose={onClose}
        closeLabel={t.tasks.keepTask}
        submitLabel={t.tasks.cancelTask}
        savingLabel={t.tasks.cancelling}
        submitClassName="button-danger"
        closeRef={keepButton}
        submitRef={submitButton}
      />
    </form>
  )
}
