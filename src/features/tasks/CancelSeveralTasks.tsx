import { useEffect, useId, useRef, useState } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import { LineIcon } from '../../components/LineIcon'
import { Notice } from '../../components/Notice'
import type { AgendaItem } from '../../domain/agenda'
import { dueBadge, type Round } from '../../domain/frequency'
import type { Language } from '../../domain/language'
import { describeFrequency, taskDisplayName, type LocalDate, type Task } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { cancelTasks } from '../../storage/tasks'
import { DueLabel } from './DueLabel'
import { useTaskSave } from './use-task-save'

/**
 * US-71 · El modo de selección de «Qué toca», para cancelar varias tareas a la vez.
 *
 * Arriba, cuántas hay elegidas y «Seleccionar todas» («Deseleccionar todas» si ya lo están). Las
 * tarjetas salen compactas (nombre, frecuencia y cuándo toca), sin partes, círculos de marcar ni
 * menú, con un círculo a la izquierda: cada una es una casilla, que se elige pulsando el círculo
 * o la tarjeta. Abajo, fijos al bajar por la lista, «Volver» y «Cancelar tareas (N)».
 *
 * «Cancelar tareas (N)» pide confirmación en una ventana, con el foco en «No». Al confirmar se
 * cancelan todas o ninguna (`cancel_tasks`, igual que «Cancelar tarea» del menú, US-32). Si
 * falla, lo dice la ventana y, con «No», se sigue eligiendo con las mismas tareas.
 */
export function CancelSeveralTasks({
  items,
  today,
  onCancelled,
  onClose,
  onSavingChange,
  onStale,
}: {
  /** Las tareas de «Qué toca», en su orden. */
  items: AgendaItem<Task>[]
  today: LocalDate
  /** Se han cancelado (ya guardado): salen de la lista y se vuelve a la lista de siempre. */
  onCancelled: (taskIds: string[]) => void
  /** «Volver»: se sale sin cambiar nada. */
  onClose: () => void
  /** Empieza o acaba el guardado (mientras, atrás no sale del modo). */
  onSavingChange: (saving: boolean) => void
  /** La lista no está al día (ha cambiado en otro dispositivo, o ha cambiado el día). */
  onStale: () => void
}) {
  const { t, language } = useLanguage()
  const id = useId()
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [confirming, setConfirming] = useState(false)
  const keepButton = useRef<HTMLButtonElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const { saving, saveError, setSaveError, run } = useTaskSave({
    today,
    onStale,
    focusTarget: () => keepButton.current,
  })

  // Si una tarea sale de la lista mientras se elige (por ejemplo, cancelada en otro dispositivo),
  // deja de estar elegida.
  const ids = items.map(({ task }) => task.id)
  const chosen = ids.filter((taskId) => selected.has(taskId))
  const count = chosen.length
  const all = count > 0 && count === ids.length

  useEffect(() => {
    onSavingChange(saving)
  }, [saving, onSavingChange])

  // Si la lista se queda vacía mientras se elige (al ponerse al día, US-55, porque se han
  // cancelado o hecho en otro dispositivo), no hay nada que elegir: se sale del modo.
  const empty = items.length === 0
  useEffect(() => {
    if (empty && !saving) onClose()
  }, [empty, saving, onClose])

  // Al entrar en el modo, el foco va a «Seleccionar todas»: el «−» que se pulsó ya no está.
  const toggleButton = useRef<HTMLButtonElement>(null)

  // Si las elegidas salen de la lista con la ventana abierta (al ponerse al día, US-55), no hay
  // nada que cancelar: se cierra, y el foco va a «Seleccionar todas» («Cancelar tareas (0)» está
  // desactivado).
  useEffect(() => {
    if (count === 0 && !saving) {
      setConfirming(false)
      setSaveError(null)
    }
  }, [count, saving, setSaveError])
  useEffect(() => {
    toggleButton.current?.focus()
  }, [])

  // Al abrir la ventana, el foco va a «No»: cancelar sin querer cuesta más que no hacerlo.
  useEffect(() => {
    if (confirming) keepButton.current?.focus()
  }, [confirming])

  function toggle(taskId: string) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(taskId)) next.delete(taskId)
      else next.add(taskId)
      return next
    })
  }

  function closeConfirmation() {
    if (saving) return
    setConfirming(false)
    setSaveError(null)
  }

  function confirm() {
    void run(async () => {
      await cancelTasks(chosen)
      setConfirming(false)
      onCancelled(chosen)
    })
  }

  return (
    <div className="selection">
      <div className="selection-header">
        <p className="selection-count" role="status">
          {t.tasks.selectedCount(count)}
        </p>
        <button
          ref={toggleButton}
          type="button"
          className="selection-toggle"
          onClick={() => setSelected(all ? new Set() : new Set(ids))}
        >
          {all ? t.tasks.deselectAll : t.tasks.selectAll}
        </button>
      </div>
      <ul role="list" className="task-list" aria-label={t.tasks.selectionList}>
        {items.map(({ task, round }) => (
          <SelectCard
            key={task.id}
            task={task}
            round={round}
            today={today}
            checked={selected.has(task.id)}
            onToggle={() => toggle(task.id)}
            nameId={`${id}-${task.id}`}
            language={language}
          />
        ))}
      </ul>
      <div className="selection-actions">
        <button type="button" className="button-secondary" onClick={onClose}>
          {t.tasks.leaveSelection}
        </button>
        <button
          ref={cancelButton}
          type="button"
          className="button-danger"
          disabled={count === 0}
          onClick={() => setConfirming(true)}
        >
          {t.tasks.cancelSelected(count)}
        </button>
      </div>
      <Notice
        open={confirming}
        labelledBy={`${id}-question`}
        describedBy={`${id}-text`}
        onCancel={(event) => {
          event.preventDefault()
          closeConfirmation()
        }}
        onClosedByBrowser={closeConfirmation}
        // Si el navegador la cierra mientras se guarda (el segundo Escape o el gesto atrás),
        // se queda abierta por dentro y vuelve a salir con el fallo, si lo hay.
        reopenKey={saveError}
        returnFocus={() => (count > 0 ? cancelButton.current : toggleButton.current)}
      >
        {confirming && (
          <>
            <p id={`${id}-question`} className="notice-title">
              {t.tasks.cancelSelectedQuestion(count)}
            </p>
            <p id={`${id}-text`} className="notice-text">
              {t.tasks.cancelSelectedText(count)}
            </p>
            {saveError && <ErrorMessage>{t.errors[saveError]}</ErrorMessage>}
            <div className="notice-actions">
              <button ref={keepButton} type="button" className="button-secondary" disabled={saving} onClick={closeConfirmation}>
                {t.tasks.keepTask}
              </button>
              <button type="button" className="button-danger" disabled={saving} onClick={confirm}>
                {saving ? t.tasks.cancelling : t.tasks.confirmYes}
              </button>
            </div>
          </>
        )}
      </Notice>
    </div>
  )
}

/** Una tarjeta compacta del modo de selección: una casilla con el nombre, la frecuencia y cuándo toca. */
function SelectCard({
  task,
  round,
  today,
  checked,
  onToggle,
  nameId,
  language,
}: {
  task: Task
  round: Round
  today: LocalDate
  checked: boolean
  onToggle: () => void
  nameId: string
  language: Language
}) {
  const badge = dueBadge(task.frequency, round, today, language)
  return (
    <li data-task={task.id}>
      <label className={checked ? 'card select-card select-card-checked' : 'card select-card'}>
        <input
          type="checkbox"
          className="select-input"
          checked={checked}
          onChange={onToggle}
          aria-labelledby={nameId}
          aria-describedby={`${nameId}-frequency ${nameId}-due`}
        />
        <span className="select-circle" aria-hidden="true">
          {checked && <LineIcon name="check" />}
        </span>
        <span className="select-card-text">
          <span id={nameId} className="select-card-name">
            {taskDisplayName(task, language)}
          </span>
          <span id={`${nameId}-frequency`} className="muted task-frequency">
            {describeFrequency(task.frequency, language)}
          </span>
          <span id={`${nameId}-due`} className="due">
            <DueLabel badge={badge} />
          </span>
        </span>
      </label>
    </li>
  )
}
