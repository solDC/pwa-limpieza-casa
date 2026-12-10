import { useEffect, useId, useRef, type FormEvent } from 'react'
import { useLanguage } from '../../i18n/language-context'

/**
 * US-73 · La confirmación de «No la hice» (o «No la salté»), dentro de la tarjeta del
 * histórico: sin el menú de tres puntos, deshacer queda a un toque, y deshacer borra la vuelta.
 * Al abrirla, el foco va a «No», como en «Cancelar tarea» (US-32).
 */
export function UndoConfirmation({
  question,
  onKeep,
  onConfirm,
}: {
  /** «¿No la hiciste?» o «¿No la saltaste?». */
  question: string
  /** «No»: no cambia nada. */
  onKeep: () => void
  /** «Sí»: se deshace. */
  onConfirm: () => void
}) {
  const { t } = useLanguage()
  const questionId = useId()
  const keepButton = useRef<HTMLButtonElement>(null)
  useEffect(() => keepButton.current?.focus(), [])

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    onConfirm()
  }

  return (
    <form className="stack history-confirm" aria-labelledby={questionId} onSubmit={handleSubmit}>
      <p id={questionId}>{question}</p>
      <div className="form-actions">
        <button ref={keepButton} type="button" className="button-secondary" onClick={onKeep}>
          {t.history.keepRound}
        </button>
        <button type="submit" className="button-danger">
          {t.history.confirmUndo}
        </button>
      </div>
    </form>
  )
}
