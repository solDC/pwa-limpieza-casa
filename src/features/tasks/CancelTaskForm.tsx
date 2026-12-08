import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import { errorCode, type ErrorCode } from '../../domain/errors'
import { useFocusAfterSaveError } from '../../hooks/use-focus-after-save-error'
import { useLanguage } from '../../i18n/language-context'
import { cancelTask, StaleTaskError } from '../../storage/tasks'

// US-32 · Cancelar una tarea, dentro de su tarjeta: pide confirmación antes, porque la tarea
// deja de salir en «Qué toca» (la cancelación se deshace desde el histórico). Lo hecho sigue
// en el histórico.
export function CancelTaskForm({
  taskId,
  taskName,
  onCancelled,
  onClose,
  onStale,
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
}) {
  const { t } = useLanguage()
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<ErrorCode | null>(null)
  // Al abrirlo, el foco va a «No»: cancelar sin querer cuesta más que no hacerlo.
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
      await cancelTask(taskId)
      onCancelled()
    } catch (cancelError) {
      setSaveError(errorCode(cancelError, 'saveFailed'))
      setSaving(false)
      if (cancelError instanceof StaleTaskError) onStale()
    }
  }

  return (
    <form className="stack" aria-label={t.tasks.cancelTaskForm(taskName)} onSubmit={handleSubmit}>
      <p>{t.tasks.cancelTaskQuestion(taskName)}</p>
      {saveError && <ErrorMessage>{t.errors[saveError]}</ErrorMessage>}
      <div className="form-actions">
        <button ref={keepButton} type="button" className="button-secondary" onClick={onClose} disabled={saving}>
          {t.tasks.keepTask}
        </button>
        <button ref={submitButton} type="submit" className="button-danger" disabled={saving}>
          {saving ? t.tasks.cancelling : t.tasks.cancelTask}
        </button>
      </div>
    </form>
  )
}
