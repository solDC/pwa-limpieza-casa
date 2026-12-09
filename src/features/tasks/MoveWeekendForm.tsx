import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import { describeWeekend } from '../../domain/frequency'
import type { LocalDate } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { moveWeekendTask } from '../../storage/tasks'
import { FormActions } from './FormActions'
import { useTaskSave } from './use-task-save'

// US-42 · Mover una tarea de fin de semana a otro finde, dentro de su tarjeta. Se elige de
// una lista de los próximos findes, así que siempre es un sábado y nunca uno pasado.
export function MoveWeekendForm({
  taskId,
  taskName,
  options,
  onSaved,
  onClose,
  onStale,
  today,
}: {
  taskId: string
  /** El nombre de la tarea, en el idioma elegido: para que se sepa de cuál es el formulario. */
  taskName: string
  /** Los sábados de los findes que se pueden elegir (`moveWeekendOptions()`). */
  options: LocalDate[]
  /** Se ha movido al finde de ese sábado (ya guardado). */
  onSaved: (saturday: LocalDate) => void
  onClose: () => void
  /** La lista no está al día (la tarea ha cambiado en otro dispositivo): hay que volver a cargarla. */
  onStale: () => void
  /** Hoy, el de la lista. */
  today: LocalDate
}) {
  const { language, t } = useLanguage()
  const [chosen, setChosen] = useState(options[0])
  // La lista puede cambiar con el formulario abierto (se marca la tarea, o pasa la medianoche):
  // si el finde elegido ya no está, se usa el primero, el mismo que muestra la lista.
  const saturday = options.includes(chosen) ? chosen : options[0]
  const select = useRef<HTMLSelectElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  // #148 · Si falla el guardado, el foco vuelve al botón pulsado.
  const { saving, saveError, run } = useTaskSave({ today, onStale, focusTarget: () => submitButton.current })
  const fieldId = `move-weekend-${taskId}`

  // Al abrirlo, se empieza por la lista (también con el teclado o VoiceOver).
  useEffect(() => select.current?.focus(), [])

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      await moveWeekendTask(taskId, saturday)
      onSaved(saturday)
      onClose()
    })
  }

  return (
    <form className="stack" aria-label={t.tasks.moveWeekendForm(taskName)} onSubmit={handleSubmit}>
      <label htmlFor={fieldId}>{t.tasks.moveWeekendTo}</label>
      <select
        id={fieldId}
        ref={select}
        value={saturday}
        onChange={(event) => setChosen(event.target.value)}
        disabled={saving}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {describeWeekend(option, language)}
          </option>
        ))}
      </select>
      {saveError && <ErrorMessage>{t.errors[saveError]}</ErrorMessage>}
      <FormActions
        saving={saving}
        onClose={onClose}
        closeLabel={t.tasks.cancel}
        submitLabel={t.tasks.save}
        savingLabel={t.tasks.saving}
        submitRef={submitButton}
      />
    </form>
  )
}
