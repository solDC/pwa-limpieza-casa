import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import { errorCode, type ErrorCode } from '../../domain/errors'
import type { Round } from '../../domain/frequency'
import { describeRoundDue } from '../../domain/history'
import { nextDueAfterSkip } from '../../domain/skip'
import type { LocalDate, Task } from '../../domain/task'
import { useFocusAfterSaveError } from '../../hooks/use-focus-after-save-error'
import { useLanguage } from '../../i18n/language-context'
import { AlreadyDoneError, skipRound, StaleTaskError } from '../../storage/tasks'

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
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<ErrorCode | null>(null)
  // Al abrirlo, el foco va a «No», como al cancelar una tarea.
  const keepButton = useRef<HTMLButtonElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  // #148 · Si falla el guardado, el foco vuelve al botón pulsado.
  useFocusAfterSaveError(saving, saveError, () => submitButton.current)
  useEffect(() => keepButton.current?.focus(), [])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setSaveError(null)
    try {
      onSkipped(await skipRound(task, round))
    } catch (skipError) {
      setSaveError(errorCode(skipError, 'saveFailed'))
      setSaving(false)
      if (skipError instanceof StaleTaskError || skipError instanceof AlreadyDoneError) onStale()
    }
  }

  // Después de los dos puntos, en minúscula en castellano: «Volverá a tocar: finde del 5-6 dic».
  const due = describeRoundDue(nextDueAfterSkip(task, today), language)
  const next = language === 'es' ? due.charAt(0).toLowerCase() + due.slice(1) : due

  return (
    <form className="stack" aria-label={t.tasks.skipForm(taskName)} onSubmit={handleSubmit}>
      <p>{t.tasks.skipQuestion(taskName, next)}</p>
      {saveError && <ErrorMessage>{t.errors[saveError]}</ErrorMessage>}
      <div className="form-actions">
        <button ref={keepButton} type="button" className="button-secondary" onClick={onClose} disabled={saving}>
          {t.tasks.keepTask}
        </button>
        <button ref={submitButton} type="submit" disabled={saving}>
          {saving ? t.tasks.skipping : t.tasks.skipConfirm}
        </button>
      </div>
    </form>
  )
}
