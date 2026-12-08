import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import type { LocalDate } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { FieldError } from './FieldError'
import { FormActions } from './FormActions'
import { useTaskSave } from './use-task-save'

// La fecha de una tarea que ya existe, dentro de su tarjeta. Solo hoy o un día futuro.
// - US-38 · En una puntual: ponerla, cambiarla o quitarla (con `remove`).
// - US-41 · En una de cada N días: cambiar cuándo toca la próxima vez. Siempre tiene una.
export function DueOnForm({
  taskId,
  taskName,
  dueOn,
  min,
  validate,
  save,
  remove,
  onSaved,
  onClose,
  onStale,
  today,
}: {
  taskId: string
  /** El nombre de la tarea, en el idioma elegido: para que se sepa de cuál es el formulario. */
  taskName: string
  /** La fecha que tiene ahora (`null`, sin fecha). */
  dueOn: LocalDate | null
  /** El primer día que se puede elegir. */
  min: LocalDate
  /** El aviso de la fecha escrita ('' si está vacía), o `undefined` si vale. */
  validate: (value: string) => string | undefined
  /** Guarda la fecha nueva. */
  save: (dueOn: LocalDate) => Promise<void>
  /** Quita la fecha (al pulsar «Quitar fecha» o al guardarla vacía). Sin ella, no se puede quitar. */
  remove?: () => Promise<void>
  /** Se ha guardado la fecha nueva (o `null`, si se ha quitado). */
  onSaved: (dueOn: LocalDate | null) => void
  onClose: () => void
  /** La lista no está al día (la tarea ya se hizo, o ha cambiado, en otro dispositivo): hay que volver a cargarla. */
  onStale: () => void
  /** Hoy, el de la lista. */
  today: LocalDate
}) {
  const { t } = useLanguage()
  const [value, setValue] = useState(dueOn ?? '')
  const [showError, setShowError] = useState(false)
  // Qué se ha pulsado: «Guardar» o «Quitar fecha». Mientras se guarda, el «Guardando…» sale en
  // ese botón; si falla, el foco vuelve a él (#148).
  const [action, setAction] = useState<'save' | 'remove'>('save')
  const input = useRef<HTMLInputElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  const removeButton = useRef<HTMLButtonElement>(null)
  const { saving, saveError, run } = useTaskSave({ today,
    onStale,
    focusTarget: () => (action === 'remove' && removeButton.current) || submitButton.current,
  })
  const fieldId = `due-on-${taskId}`
  // El aviso sale al intentar guardar, y después se pone al día solo al corregir la fecha.
  const error = showError ? validate(value) : undefined

  // Al abrirlo, se empieza por la fecha (también con el teclado o VoiceOver).
  useEffect(() => input.current?.focus(), [])

  function saveDueOn(target: 'save' | 'remove', newDueOn: LocalDate | null) {
    setAction(target)
    void run(async () => {
      if (newDueOn === null) await remove?.()
      else await save(newDueOn)
      onSaved(newDueOn)
      onClose()
    })
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (validate(value)) {
      setShowError(true)
      input.current?.focus()
      return
    }
    saveDueOn('save', value || null)
  }

  return (
    <form className="stack" aria-label={t.tasks.dueOnForm(taskName)} onSubmit={handleSubmit} noValidate>
      <label htmlFor={fieldId}>{t.tasks.dueOn}</label>
      <input
        id={fieldId}
        ref={input}
        type="date"
        min={min}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fieldId}-error` : undefined}
        disabled={saving}
      />
      <FieldError id={`${fieldId}-error`} message={error} />
      {saveError && <ErrorMessage>{t.errors[saveError]}</ErrorMessage>}
      <FormActions
        saving={saving}
        onClose={onClose}
        closeLabel={t.tasks.cancel}
        submitLabel={t.tasks.save}
        savingLabel={action === 'save' ? t.tasks.saving : t.tasks.save}
        submitRef={submitButton}
      >
        {remove && dueOn !== null && (
          <button
            ref={removeButton}
            type="button"
            className="button-secondary"
            onClick={() => saveDueOn('remove', null)}
            disabled={saving}
          >
            {saving && action === 'remove' ? t.tasks.saving : t.tasks.removeDueOn}
          </button>
        )}
      </FormActions>
    </form>
  )
}
