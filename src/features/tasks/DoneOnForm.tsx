import { useEffect, useRef, useState, type FormEvent } from 'react'
import { defaultDoneOn, doneOnError, donePartsError, earliestDoneOn, earliestPartDoneOn } from '../../domain/done-on'
import type { Round } from '../../domain/frequency'
import { roundProgress } from '../../domain/progress'
import { partDisplayName, type LocalDate, type Task } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { completePartsOn, completeTaskOn } from '../../storage/tasks'
import { FieldError } from './FieldError'
import { FormActions } from './FormActions'
import { useResetWhenChanged } from './use-reset-when-changed'

// US-46 · «Marcar en otro día», dentro de la tarjeta: el día en que se hizo la vuelta, de
// `earliestDoneOn()` a hoy. Sale elegido ayer.
// US-59 · En una tarea con partes, debajo del día salen las que faltan, todas elegidas: las
// elegidas quedan hechas ese día (de `earliestPartDoneOn()` a hoy) y, si son todas, la vuelta
// queda terminada el día de la última parte hecha.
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
  /**
   * Se ha guardado: la vuelta está hecha ese día o, en una tarea con partes, las partes
   * `partIds` (US-59).
   */
  onSaved: (doneOn: LocalDate, partIds: string[]) => void
  /**
   * US-47 · No se ha podido guardar: lo dice el aviso de la lista (que, si hace falta, la vuelve
   * a cargar), y el foco vuelve después a `origin`. El formulario sigue abierto, con el día.
   */
  onFailed: (error: unknown, origin: Element | null) => void
  onClose: () => void
}) {
  const { language, t } = useLanguage()
  const hasParts = task.parts.length > 0
  const earliest = hasParts ? earliestPartDoneOn(task, round) : earliestDoneOn(task, round)
  // Las partes que faltan, en su orden, y las elegidas (al abrirlo, todas). Si cambian con el
  // formulario abierto (la lista se ha vuelto a cargar con cambios de otro dispositivo), vuelven
  // a estar todas elegidas: con las de antes, guardar volvería a fallar.
  const remaining = roundProgress(task, round).remaining
  const allRemaining = () => new Set(remaining.map((part) => part.id))
  const [selected, setSelected] = useState(allRemaining)
  useResetWhenChanged(JSON.stringify(remaining.map((part) => part.id)), () => setSelected(allRemaining()))
  const [value, setValue] = useState(defaultDoneOn(today))
  const [showError, setShowError] = useState(false)
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const partsFieldset = useRef<HTMLFieldSetElement>(null)
  const fieldId = `done-on-${task.id}`
  const partIds = remaining.filter((part) => selected.has(part.id)).map((part) => part.id)
  // Los avisos salen al intentar guardar, y después se ponen al día solo al corregir.
  const error = showError ? doneOnError(value, earliest, today, language) : undefined
  const partsError = showError && hasParts ? donePartsError(partIds, language) : undefined

  function toggle(partId: string) {
    const next = new Set(selected)
    if (next.has(partId)) next.delete(partId)
    else next.add(partId)
    setSelected(next)
  }

  // Al abrirlo, se empieza por el día (también con el teclado o VoiceOver).
  useEffect(() => input.current?.focus(), [])

  // Sin ninguna parte elegida, el foco pasa a las partes, con su aviso. Después de pintarlo,
  // porque hasta entonces no se pueden enfocar (`tabIndex`).
  const [focusParts, setFocusParts] = useState(0)
  useEffect(() => {
    if (focusParts > 0) partsFieldset.current?.focus()
  }, [focusParts])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (doneOnError(value, earliest, today, language)) {
      setShowError(true)
      input.current?.focus()
      return
    }
    if (hasParts && donePartsError(partIds, language)) {
      setShowError(true)
      setFocusParts((count) => count + 1)
      return
    }
    const origin = document.activeElement
    setSaving(true)
    try {
      const doneOn = hasParts ? await completePartsOn(task, round, partIds, value) : await completeTaskOn(task, round, value)
      onSaved(doneOn, partIds)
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
      {hasParts && (
        <fieldset
          ref={partsFieldset}
          className="stack"
          aria-invalid={partsError ? true : undefined}
          aria-describedby={partsError ? `${fieldId}-parts-error` : undefined}
          tabIndex={partsError ? -1 : undefined}
          disabled={saving}
        >
          <legend>{t.tasks.doneOnParts}</legend>
          {remaining.map((part) => (
            <label key={part.id} className="choice">
              <input type="checkbox" checked={selected.has(part.id)} onChange={() => toggle(part.id)} />
              {partDisplayName(part, language)} {part.weight} %
            </label>
          ))}
          <FieldError id={`${fieldId}-parts-error`} message={partsError} />
        </fieldset>
      )}
      <FormActions
        saving={saving}
        onClose={onClose}
        closeLabel={t.tasks.cancel}
        submitLabel={t.tasks.save}
        savingLabel={t.tasks.saving}
      />
    </form>
  )
}
