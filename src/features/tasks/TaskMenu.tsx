import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { LineIcon } from '../../components/LineIcon'
import { isWeekend } from '../../domain/frequency'
import type { Task } from '../../domain/task'
import { useDismissable } from '../../hooks/use-dismissable'
import { useLanguage } from '../../i18n/language-context'

/** Los formularios que se abren desde el menú de una tarea. */
export type TaskForm = 'doneOn' | 'dueOn' | 'frequency' | 'name' | 'parts' | 'cancel'

/**
 * El menú de tres puntos de una tarea: «Marcar en otro día» (US-46, si hay algún día anterior
 * que valga), «Poner fecha» o «Cambiar fecha» (US-38 y US-41), o
 * «Mover a otro finde» (US-42); «Cambiar frecuencia» (US-53), «Cambiar nombre» (US-54) y
 * «Añadir partes» o «Cambiar partes» (US-51), y al final, aparte, «Cancelar tarea» (US-32). Flota sobre la lista y se cierra al elegir, con
 * Escape, al tocar fuera, al salir con Tab y al pasar al histórico (`active`).
 */
export function TaskMenu({
  task,
  name,
  active,
  disabled,
  canMarkEarlier,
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
  /** El botón de los tres puntos: al cerrar un formulario, el foco vuelve a él. */
  buttonRef: RefObject<HTMLButtonElement | null>
  onOpen: (form: TaskForm) => void
}) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuId = useId()
  // Si no cabe por debajo (la última tarea, en el escritorio), se abre hacia arriba, si ahí
  // hay más sitio: sin contar la cabecera fija, que lo taparía.
  const [up, setUp] = useState(false)
  useLayoutEffect(() => {
    if (!open || !menu.current || !buttonRef.current) {
      setUp(false)
      return
    }
    const height = menu.current.offsetHeight
    const button = buttonRef.current.getBoundingClientRect()
    const header = document.querySelector('.home-navigation')?.getBoundingClientRect().bottom ?? 0
    const below = window.innerHeight - button.bottom
    const above = button.top - header
    setUp(below < height + 8 && above > below)
  }, [open, buttonRef])

  const close = useCallback(() => setOpen(false), [])
  useDismissable(active && open, close, area, buttonRef)
  useEffect(() => {
    if (!active) setOpen(false)
  }, [active])

  function choose(form: TaskForm) {
    setOpen(false)
    onOpen(form)
  }

  const { frequency } = task
  const hasParts = task.parts.length > 0
  // Una puntual sin fecha: «Poner fecha». Las demás ya tienen una: «Cambiar fecha».
  const hasNoDate = frequency.kind === 'oneOff' && frequency.dueOn === null
  const dueAction = isWeekend(frequency)
    ? { label: t.tasks.moveWeekendLabel(name), text: t.tasks.moveWeekend }
    : hasNoDate
      ? { label: t.tasks.setDueOnLabel(name), text: t.tasks.setDueOn }
      : { label: t.tasks.changeDueOnLabel(name), text: t.tasks.changeDueOn }

  return (
    <div className="task-menu-area" ref={area}>
      <button
        ref={buttonRef}
        type="button"
        className="icon-button"
        aria-label={t.tasks.actions(name)}
        aria-expanded={open}
        aria-controls={menuId}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <LineIcon name="more" />
      </button>
      <div ref={menu} id={menuId} className={up ? 'task-menu task-menu-up card' : 'task-menu card'} hidden={!open}>
        {canMarkEarlier && (
          <button type="button" aria-label={t.tasks.markEarlierLabel(name)} onClick={() => choose('doneOn')}>
            <LineIcon name="check" />
            {t.tasks.markEarlier}
          </button>
        )}
        <button type="button" aria-label={dueAction.label} onClick={() => choose('dueOn')}>
          <LineIcon name="calendar" />
          {dueAction.text}
        </button>
        <button type="button" aria-label={t.tasks.changeFrequencyLabel(name)} onClick={() => choose('frequency')}>
          <LineIcon name="repeat" />
          {t.tasks.changeFrequency}
        </button>
        <button type="button" aria-label={t.tasks.renameLabel(name)} onClick={() => choose('name')}>
          <LineIcon name="pencil" />
          {t.tasks.rename}
        </button>
        <button
          type="button"
          aria-label={hasParts ? t.tasks.editPartsLabel(name) : t.tasks.addPartsLabel(name)}
          onClick={() => choose('parts')}
        >
          <LineIcon name="list" />
          {hasParts ? t.tasks.editParts : t.tasks.addParts}
        </button>
        <button type="button" className="task-menu-danger" aria-label={t.tasks.cancelTaskLabel(name)} onClick={() => choose('cancel')}>
          <LineIcon name="cross" />
          {t.tasks.cancelTask}
        </button>
      </div>
    </div>
  )
}
