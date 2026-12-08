import { useEffect, useRef, type FormEvent } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import type { Round } from '../../domain/frequency'
import { describeRoundDue } from '../../domain/history-text'
import { nextDueAfterSkip } from '../../domain/skip'
import type { LocalDate, Task } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { skipRound } from '../../storage/tasks'
import { FormActions } from './FormActions'
import { useTaskSave } from './use-task-save'

// US-49 · Saltar la vuelta de una tarea («Saltar esta vez»), dentro de su tarjeta: pide
// confirmación y dice cuándo vuelve a tocar. Al saltarla, la tarea pasa a la vuelta siguiente,
// como si se hubiera hecho; en el histórico sale como «Saltada».
export function SkipRoundForm({
  task,
  taskName,
  round,
  today,
  onSkipped,
  onClose,
  onStale,
}: {
  task: Task
  /** El nombre de la tarea, en el idioma elegido. */
  taskName: string
  /** La vuelta que se salta: la que muestra la lista. */
  round: Round
  today: LocalDate
  /** Se ha saltado (ya guardado), ese día. */
  onSkipped: (skippedOn: LocalDate) => void
  /** «No»: se queda como estaba. */
  onClose: () => void
  /** Ha cambiado en otro dispositivo: hay que volver a cargar la lista. */
  onStale: () => void
}) {
  const { language, t } = useLanguage()
  // Al abrirlo, el foco va a «No», como al cancelar una tarea.
  const keepButton = useRef<HTMLButtonElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  // #148 · Si falla el guardado, el foco vuelve al botón pulsado.
  const { saving, saveError, run } = useTaskSave({ today, onStale, focusTarget: () => submitButton.current })
  useEffect(() => keepButton.current?.focus(), [])

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    void run(async () => onSkipped(await skipRound(task, round)))
  }

  const next = describeRoundDue(nextDueAfterSkip(task, today), language)

  return (
    <form className="stack" aria-label={t.tasks.skipForm(taskName)} onSubmit={handleSubmit}>
      <p>{t.tasks.skipQuestion(taskName, next)}</p>
      {saveError && <ErrorMessage>{t.errors[saveError]}</ErrorMessage>}
      <FormActions
        saving={saving}
        onClose={onClose}
        closeLabel={t.tasks.keepTask}
        submitLabel={t.tasks.skipConfirm}
        savingLabel={t.tasks.skipping}
        closeRef={keepButton}
        submitRef={submitButton}
      />
    </form>
  )
}
