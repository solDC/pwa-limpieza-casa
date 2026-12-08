import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import {
  isEmptyRename,
  renameDraft,
  validateRename,
  type RenameDraft,
  type TaskRename,
} from '../../domain/rename-task'
import type { LocalDate, Task } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { renameTask } from '../../storage/tasks'
import { FieldError } from './FieldError'
import { FormActions } from './FormActions'
import { useResetWhenChanged } from './use-reset-when-changed'
import { useTaskSave } from './use-task-save'

// US-54 · Cambiar el nombre de una tarea y de sus partes, dentro de su tarjeta. Sale con los
// nombres como se ven; lo que se cambia deja de traducirse.
export function RenameForm({
  task,
  otherTasks,
  onSaved,
  onClose,
  onStale,
  today,
}: {
  task: Task
  /** Las tareas del hogar, para no repetir un nombre. */
  otherTasks: Task[]
  /** Se ha guardado (solo lo renombrado). */
  onSaved: (rename: TaskRename) => void
  onClose: () => void
  /** La lista no está al día (las partes se cambiaron en otro dispositivo): hay que volver a cargarla. */
  onStale: () => void
  /** Hoy, el de la lista. */
  today: LocalDate
}) {
  const { language, t } = useLanguage()
  // Los nombres como se ven al abrirlo. Si se cambia de idioma con el formulario abierto, se
  // vuelven a poner como se ven en el nuevo: renombrar es escribir algo distinto de lo que se
  // ve, y con los del idioma anterior se renombraría sin querer. También si cambian los
  // nombres o las partes (la lista se ha vuelto a cargar con cambios de otro dispositivo): los
  // nombres van por posición, y con las partes de antes se renombraría otra parte. Si solo
  // cambian los pesos, no: lo escrito se queda.
  const [draft, setDraft] = useState<RenameDraft>(() => renameDraft(task, language))
  useResetWhenChanged(
    JSON.stringify([
      language,
      task.name,
      task.defaultKey,
      task.parts.map((part) => [part.id, part.name, part.defaultKey]),
    ]),
    () => setDraft(renameDraft(task, language)),
  )
  // Los avisos salen al intentar guardar, y después se ponen al día solos al corregir.
  const [showErrors, setShowErrors] = useState(false)
  const validation = validateRename(task, draft, otherTasks, language)
  const errors = showErrors && !validation.ok ? validation.errors : null
  const form = useRef<HTMLFormElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  // #148 · Si falla el guardado, el foco vuelve al nombre de la tarea si está repetido (para
  // corregirlo) o, si no, a «Guardar» (para reintentarlo).
  const { saving, saveError, setSaveError, run } = useTaskSave({ today,
    onStale,
    focusTarget: (code) => (code === 'duplicateTaskName' ? nameInput.current : submitButton.current),
  })
  const fieldId = `rename-${task.id}`
  // El nombre de la tarea como se ve ahora, para saber de cuál es el formulario.
  const shownName = renameDraft(task, language).name

  // Al abrirlo, se empieza por el nombre (también con el teclado o VoiceOver).
  useEffect(() => nameInput.current?.focus(), [])

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSaveError(null)
    if (!validation.ok) {
      setShowErrors(true)
      // Lleva al primer campo que falla, para que se vea qué pasa también en el móvil.
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    const { rename } = validation
    // Sin cambios, no hay nada que guardar.
    if (isEmptyRename(rename)) return onClose()
    void run(async () => {
      await renameTask(task.id, rename)
      onSaved(rename)
      onClose()
    })
  }

  return (
    <form
      ref={form}
      className="stack"
      aria-label={t.tasks.renameForm(shownName)}
      onSubmit={handleSubmit}
      noValidate
    >
      <label htmlFor={fieldId}>{t.tasks.taskName}</label>
      <input
        id={fieldId}
        ref={nameInput}
        value={draft.name}
        onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        aria-invalid={errors?.name ? true : undefined}
        aria-describedby={errors?.name ? `${fieldId}-error` : undefined}
        disabled={saving}
      />
      <FieldError id={`${fieldId}-error`} message={errors?.name} />
      {task.parts.map((part, index) => {
        const partId = `${fieldId}-part-${part.id}`
        const partError = errors?.parts?.[index]
        return (
          <div key={part.id} className="stack">
            <label htmlFor={partId}>{t.tasks.part(index + 1)}</label>
            <input
              id={partId}
              value={draft.partNames[index] ?? ''}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  partNames: draft.partNames.map((name, i) => (i === index ? event.target.value : name)),
                })
              }
              aria-invalid={partError ? true : undefined}
              aria-describedby={partError ? `${partId}-error` : undefined}
              disabled={saving}
            />
            <FieldError id={`${partId}-error`} message={partError} />
          </div>
        )
      })}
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
