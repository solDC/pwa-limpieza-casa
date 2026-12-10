import { useEffect, useId, useRef, type FormEvent } from 'react'
import { useLanguage } from '../../i18n/language-context'

/**
 * US-73 · La confirmación de «No la hice» (o «No la salté»), dentro de la tarjeta del
 * histórico: sin el menú de tres puntos, deshacer queda a un toque, y deshacer borra la vuelta.
 * Al abrirla, el foco va a «Cancelar», como en «Cancelar tarea» (US-32). «Deshacer» es el
 * botón principal, verde y no rojo, porque deshacer se puede revertir (se vuelve a marcar).
 */
export function UndoConfirmation({
  question,
  onKeep,
  onConfirm,
}: {
  /** «¿Quieres deshacer esta tarea?» o «¿Quieres deshacer el salto?». */
  question: string
  /** «Cancelar»: no cambia nada. */
  onKeep: () => void
  /** «Deshacer»: se deshace. */
  onConfirm: () => void
}) {
  const { t } = useLanguage()
  const questionId = useId()
  const hintId = useId()
  const keepButton = useRef<HTMLButtonElement>(null)
  useEffect(() => keepButton.current?.focus(), [])

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    onConfirm()
  }

  return (
    <form className="stack history-confirm" aria-labelledby={questionId} aria-describedby={hintId} onSubmit={handleSubmit}>
      <p id={questionId}>{question}</p>
      <p id={hintId} className="muted">
        {t.history.undoHint}
      </p>
      <div className="form-actions">
        <button ref={keepButton} type="button" className="button-secondary" onClick={onKeep}>
          {t.history.keepRound}
        </button>
        <button type="submit">{t.history.confirmUndo}</button>
      </div>
    </form>
  )
}
