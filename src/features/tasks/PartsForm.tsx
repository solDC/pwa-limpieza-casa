import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import {
  addEditedPart,
  editPartsDraft,
  isEmptyPartsChange,
  removeEditedPart,
  validatePartsChange,
  type EditPartsDraft,
  type PartsChange,
} from '../../domain/edit-parts'
import type { Round } from '../../domain/frequency'
import { renamePart, setPartWeight } from '../../domain/new-task'
import type { LocalDate, Task } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { setTaskParts } from '../../storage/tasks'
import { FormActions } from './FormActions'
import { PartsFields } from './PartsFields'
import { useResetWhenChanged } from './use-reset-when-changed'
import { useTaskSave } from './use-task-save'

// US-51 · Cambiar las partes de una tarea, dentro de su tarjeta: el nombre y el peso de cada
// una, añadir partes y quitarlas, con las mismas reglas que al crearla (US-34).
export function PartsForm({
  task,
  taskName,
  round,
  onSaved,
  onClose,
  onStale,
  today,
}: {
  task: Task
  /** El nombre de la tarea, en el idioma elegido: para que se sepa de cuál es el formulario. */
  taskName: string
  /** La vuelta que se muestra: si con el cambio se completa, la base de datos la apunta. */
  round: Round
  /** Se han guardado los cambios (con los ids de las partes nuevas y, si se ha completado la vuelta, el día). */
  onSaved: (change: PartsChange, newPartIds: string[], completedOn: LocalDate | null) => void
  onClose: () => void
  /** La lista no está al día (se cambió en otro dispositivo): hay que volver a cargarla. */
  onStale: () => void
  /** Hoy, el de la lista. */
  today: LocalDate
}) {
  const { language, t } = useLanguage()
  const [draft, setDraft] = useState<EditPartsDraft>(() => editPartsDraft(task, language))
  // Una clave por parte: la de las que ya existen es su id; las nuevas, un número.
  const nextPartKey = useRef(0)
  const keysOf = (shown: EditPartsDraft) => shown.partIds.map((id) => id ?? `new-${nextPartKey.current++}`)
  const [partKeys, setPartKeys] = useState<string[]>(() => keysOf(draft))
  // Los avisos salen al intentar guardar, y después se ponen al día solos al corregir.
  const [showErrors, setShowErrors] = useState(false)
  const validation = validatePartsChange(task, draft, language)
  const errors = showErrors && !validation.ok ? validation.errors : null
  const form = useRef<HTMLFormElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  // #148 · Si falla el guardado, el foco vuelve al botón pulsado.
  const { saving, saveError, setSaveError, run } = useTaskSave({ today, onStale, focusTarget: () => submitButton.current })
  // Si las partes de la tarea cambian con el formulario abierto (se han cambiado en otro
  // dispositivo y la lista se ha vuelto a cargar), el formulario se pone al día con ellas: con
  // las de antes, guardar volvería a fallar. El aviso de por qué se queda. También si cambia
  // el idioma, como en «Cambiar nombre»: los nombres se ven en el idioma elegido, y con los
  // del otro, guardar renombraría las partes que no se han tocado.
  useResetWhenChanged(JSON.stringify([language, task.parts]), () => {
    const reset = editPartsDraft(task, language)
    setDraft(reset)
    setPartKeys(keysOf(reset))
    setShowErrors(false)
  })
  const idPrefix = `parts-${task.id}`

  // Al abrirlo, se empieza por el primer campo (también con el teclado o VoiceOver).
  useEffect(() => {
    form.current?.querySelector<HTMLElement>('input, button')?.focus()
  }, [])

  function handleAdd() {
    setPartKeys([...partKeys, `new-${nextPartKey.current++}`])
    setDraft(addEditedPart(draft))
  }

  function handleRemove(index: number) {
    setPartKeys(partKeys.filter((_, i) => i !== index))
    setDraft(removeEditedPart(draft, index))
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSaveError(null)
    if (!validation.ok) {
      setShowErrors(true)
      // Lleva al primer campo que falla, para que se vea qué pasa también en el móvil.
      requestAnimationFrame(() =>
        form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')?.focus(),
      )
      return
    }
    const { change } = validation
    // Sin cambios, no hay nada que guardar.
    if (isEmptyPartsChange(task, change)) return onClose()
    void run(async () => {
      const { newPartIds, completedOn } = await setTaskParts(
        task.id,
        task.parts.map((part) => part.id),
        round,
        change,
      )
      onSaved(change, newPartIds, completedOn)
      onClose()
    })
  }

  return (
    <form
      ref={form}
      className="stack"
      aria-label={t.tasks.partsForm(taskName)}
      onSubmit={handleSubmit}
      noValidate
    >
      <PartsFields
        idPrefix={idPrefix}
        legend={t.tasks.parts}
        draft={draft}
        partKeys={partKeys}
        errors={errors}
        disabled={saving}
        onAdd={handleAdd}
        onRemove={handleRemove}
        onRename={(index, name) => setDraft(renamePart(draft, index, name))}
        onWeight={(index, weight) => setDraft(setPartWeight(draft, index, weight))}
      />
      {/* Sin partes, la tarea se marca entera. */}
      {draft.partNames.length === 0 && task.parts.length > 0 && <p className="muted">{t.tasks.noParts}</p>}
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
