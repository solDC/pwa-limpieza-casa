import { useEffect, useRef, useState, type FormEvent } from 'react'
import { defaultDoneOn, doneOnError, earliestDoneOn } from '../../domain/done-on'
import type { Round } from '../../domain/frequency'
import type { LocalDate, Task } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { completeTaskOn } from '../../storage/tasks'
import { FieldError } from './FieldError'

// US-46 · «Marcar en otro día», dentro de la tarjeta: el día en que se hizo la vuelta, de
// `earliestDoneOn()` a hoy. Sale elegido ayer. En una tarea con partes, las que faltan quedan
// hechas ese día.
export function DoneOnForm({
  task,
  taskName,
  round,
  today,
  onSaved,
  onFailed,
  onClose,
}: {
  task: Task
  /** El nombre de la tarea, en el idioma elegido: para que se sepa de cuál es el formulario. */
  taskName: string
  round: Round
  today: LocalDate
  /** Se ha guardado: la vuelta está hecha ese día. */
  onSaved: (doneOn: LocalDate) => void
  /**
   * US-47 · No se ha podido guardar: lo dice el aviso de la lista (que, si hace falta, la vuelve
   * a cargar), y el foco vuelve después a `origin`. El formulario sigue abierto, con el día.
   */
  onFailed: (error: unknown, origin: Element | null) => void
  onClose: () => void
}) {
  const { language, t } = useLanguage()
  const earliest = earliestDoneOn(task, round)
  const [value, setValue] = useState(defaultDoneOn(today))
  const [showError, setShowError] = useState(false)
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const fieldId = `done-on-${task.id}`
  // El aviso sale al intentar guardar, y después se pone al día solo al corregir el día.
  const error = showError ? doneOnError(value, earliest, today, language) : undefined

  // Al abrirlo, se empieza por el día (también con el teclado o VoiceOver).
  useEffect(() => input.current?.focus(), [])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (doneOnError(value, earliest, today, language)) {
      setShowError(true)
      input.current?.focus()
      return
    }
    const origin = document.activeElement
    setSaving(true)
    try {
      onSaved(await completeTaskOn(task, round, value))
    } catch (saveFailure) {
      setSaving(false)
      onFailed(saveFailure, origin)
    }
  }

  return (
    <form className="stack" aria-label={t.tasks.markEarlierLabel(taskName)} onSubmit={handleSubmit} noValidate>
      <label htmlFor={fieldId}>{t.tasks.doneOn}</label>
      <input
        id={fieldId}
        ref={input}
        type="date"
        min={earliest}
        max={today}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fieldId}-error` : undefined}
        disabled={saving}
      />
      <FieldError id={`${fieldId}-error`} message={error} />
      <div className="form-actions">
        <button type="button" className="button-secondary" onClick={onClose} disabled={saving}>
          {t.tasks.cancel}
        </button>
        <button type="submit" disabled={saving}>
          {saving ? t.tasks.saving : t.tasks.save}
        </button>
      </div>
    </form>
  )
}
