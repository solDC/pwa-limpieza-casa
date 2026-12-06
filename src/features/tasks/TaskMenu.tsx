import type { RefObject } from 'react'
import { ActionMenu } from '../../components/ActionMenu'
import { LineIcon } from '../../components/LineIcon'
import { isWeekend } from '../../domain/frequency'
import type { Task } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'

/** Los formularios que se abren desde el menú de una tarea. */
export type TaskForm = 'doneOn' | 'skip' | 'dueOn' | 'frequency' | 'name' | 'parts' | 'cancel'

/**
 * El menú de tres puntos de una tarea. Primero, lo que se hace con la vuelta de ahora, si sale:
 * «Marcar en otro día» (US-46, si hay algún día anterior que valga) y «Saltar esta vez» (US-49,
 * si la vuelta ya toca); aparte, lo que cambia la tarea: «Poner fecha» o «Cambiar fecha» (US-38 y US-41), o
 * «Mover a otro finde» (US-42); «Cambiar frecuencia» (US-53), «Cambiar nombre» (US-54) y
 * «Añadir partes» o «Cambiar partes» (US-51), y al final, aparte, «Cancelar tarea» (US-32). Es
 * un `ActionMenu`: se cierra al elegir, con Escape, al tocar fuera, al salir con Tab, con el
 * botón atrás (US-56) y al pasar al histórico (`active`).
 */
export function TaskMenu({
  task,
  name,
  active,
  disabled,
  canMarkEarlier,
  canSkip,
  buttonRef,
  onOpen,
}: {
  task: Task
  /** El nombre de la tarea, en el idioma elegido. */
  name: string
  /** Si se ve «Qué toca» (no el histórico). */
  active: boolean
  /** Mientras se guarda algo o hay un formulario abierto. */
  disabled: boolean
  /** Si sale «Marcar en otro día» (US-46): ver `canMarkEarlier()`. */
  canMarkEarlier: boolean
  /** Si sale «Saltar esta vez» (US-49): ver `canSkip()`. */
  canSkip: boolean
  /** El botón de los tres puntos: al cerrar un formulario, el foco vuelve a él. */
  buttonRef: RefObject<HTMLButtonElement | null>
  onOpen: (form: TaskForm) => void
}) {
  const { t } = useLanguage()

  const { frequency } = task
  const hasParts = task.parts.length > 0
  // Una puntual sin fecha: «Poner fecha». Las demás ya tienen una: «Cambiar fecha».
  const hasNoDate = frequency.kind === 'oneOff' && frequency.dueOn === null
  const dueAction = isWeekend(frequency)
    ? { label: t.tasks.moveWeekendLabel(name), text: t.tasks.moveWeekend }
    : hasNoDate
      ? { label: t.tasks.setDueOnLabel(name), text: t.tasks.setDueOn }
      : { label: t.tasks.changeDueOnLabel(name), text: t.tasks.changeDueOn }

  // US-49 · Primero lo que se hace con la vuelta de ahora (si sale), y aparte, lo que cambia la
  // tarea.
  const roundActions = canMarkEarlier || canSkip

  return (
    <ActionMenu label={t.tasks.actions(name)} active={active} disabled={disabled} buttonRef={buttonRef}>
      {canMarkEarlier && (
        <button type="button" aria-label={t.tasks.markEarlierLabel(name)} onClick={() => onOpen('doneOn')}>
          <LineIcon name="check" />
          {t.tasks.markEarlier}
        </button>
      )}
      {canSkip && (
        <button type="button" aria-label={t.tasks.skipLabel(name)} onClick={() => onOpen('skip')}>
          <LineIcon name="skip" />
          {t.tasks.skip}
        </button>
      )}
      <button
        type="button"
        className={roundActions ? 'action-menu-group' : undefined}
        aria-label={dueAction.label}
        onClick={() => onOpen('dueOn')}
      >
        <LineIcon name="calendar" />
        {dueAction.text}
      </button>
      <button type="button" aria-label={t.tasks.changeFrequencyLabel(name)} onClick={() => onOpen('frequency')}>
        <LineIcon name="repeat" />
        {t.tasks.changeFrequency}
      </button>
      <button type="button" aria-label={t.tasks.renameLabel(name)} onClick={() => onOpen('name')}>
        <LineIcon name="pencil" />
        {t.tasks.rename}
      </button>
      <button
        type="button"
        aria-label={hasParts ? t.tasks.editPartsLabel(name) : t.tasks.addPartsLabel(name)}
        onClick={() => onOpen('parts')}
      >
        <LineIcon name="list" />
        {hasParts ? t.tasks.editParts : t.tasks.addParts}
      </button>
      <button type="button" className="action-menu-danger" aria-label={t.tasks.cancelTaskLabel(name)} onClick={() => onOpen('cancel')}>
        <LineIcon name="cross" />
        {t.tasks.cancelTask}
      </button>
    </ActionMenu>
  )
}
