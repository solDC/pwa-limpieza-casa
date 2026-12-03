import { useEffect, useRef, useState } from 'react'
import { LineIcon } from '../../components/LineIcon'
import { ErrorMessage } from '../../components/ErrorMessage'
import { agenda } from '../../domain/agenda'
import type { Round } from '../../domain/frequency'
import type { LocalDate } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { NewTaskForm } from './NewTaskForm'
import { TaskItem } from './TaskItem'
import { useTasks } from './use-tasks'
import { useToday } from '../../hooks/use-today'

// La lista de «Qué toca» («Tus tareas» para los lectores de pantalla): las tareas del hogar
// (US-27), primero las retrasadas, luego las de hoy, las puntuales y las de más adelante
// (US-29, src/domain/agenda.ts), y «Añadir tarea» (US-33), que abre el formulario encima.
// `householdId` es el hogar donde se añaden (hasta que se carga, no se puede añadir).
export function TaskList({
  householdId,
  active,
  version,
  showRetry = true,
}: {
  householdId?: string
  active: boolean
  /** Cambia cuando algo de fuera ha cambiado las tareas (deshacer en el histórico, US-32 y US-43). */
  version: number
  /**
   * US-62 · Si sale «Volver a intentar» cuando no se ha podido cargar la lista. No sale si
   * tampoco se ha podido cargar el hogar: el del hogar vuelve a cargar los dos.
   */
  showRetry?: boolean
}) {
  const { t } = useLanguage()
  const {
    state,
    markCompleted,
    markPartsDone,
    removeTask,
    undoPart,
    changeDueOn,
    moveWeekend,
    rename,
    changeParts,
    changeFrequency,
    refresh,
    retry,
    reloadAfterAdding,
  } = useTasks()
  // Las tareas del hogar, para no repetir un nombre (US-54). Hasta que se cargan, ninguna:
  // la base de datos lo comprueba igual.
  const tasks = state.status === 'loaded' ? state.tasks : []
  const today = useToday()
  // Si se ha deshecho algo en el histórico, la lista se vuelve a cargar.
  useEffect(() => {
    if (version > 0) refresh()
    // Solo cuando cambia `version` (refresh es una función nueva en cada render).
  }, [version])
  const [adding, setAdding] = useState(false)
  // Si una tarea nueva se ha guardado pero la lista no se ha podido poner al día. El aviso se
  // quita cuando la lista llega bien (por ejemplo, al volver a la app, US-55).
  const [reloadFailed, setReloadFailed] = useState(false)
  useEffect(() => {
    if (state.status === 'loaded') setReloadFailed(false)
  }, [state])
  // El nombre de la tarea recién añadida: lo anuncian los lectores de pantalla (región `status`).
  const [addedName, setAddedName] = useState<string | null>(null)

  // Al cerrar el formulario, el foco vuelve a «Añadir tarea» en lugar de perderse.
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const focusAddButton = useRef(false)
  useEffect(() => {
    if (!adding && focusAddButton.current) {
      focusAddButton.current = false
      addButtonRef.current?.focus()
    }
  }, [adding])

  function closeForm() {
    focusAddButton.current = true
    setAdding(false)
  }

  const listRef = useRef<HTMLUListElement>(null)
  // Si una tarea sale de la lista (al cancelarla, o al hacer una puntual, que ya no vuelve), su
  // tarjeta desaparece y el foco se perdería: pasa a la tarea siguiente (o a la anterior), o a
  // «Añadir tarea» si no queda ninguna. Si la tarjeta sigue, el foco lo pone ella.
  const focusIfGone = useRef<{ taskId: string; neighbour: string | null } | null>(null)
  const shown = state.status === 'loaded' ? agenda(state.tasks, today) : []
  function rememberNeighbour(taskId: string) {
    const index = shown.findIndex(({ task }) => task.id === taskId)
    const neighbour = shown[index + 1] ?? shown[index - 1]
    focusIfGone.current = { taskId, neighbour: neighbour?.task.id ?? null }
  }
  function handleCancelled(taskId: string) {
    rememberNeighbour(taskId)
    removeTask(taskId)
  }
  function handleCompleted(taskId: string, completedOn: LocalDate) {
    rememberNeighbour(taskId)
    markCompleted(taskId, completedOn)
  }
  function handlePartsDone(taskId: string, round: Round, partIds: string[], completedOn: LocalDate) {
    rememberNeighbour(taskId)
    markPartsDone(taskId, round, partIds, completedOn)
  }
  useEffect(() => {
    if (focusIfGone.current === null) return
    const { taskId, neighbour } = focusIfGone.current
    focusIfGone.current = null
    if (listRef.current?.querySelector(`[data-task="${taskId}"]`)) return
    const heading = neighbour ? listRef.current?.querySelector<HTMLElement>(`[data-task="${neighbour}"] h3`) : null
    ;(heading ?? addButtonRef.current)?.focus()
  })

  return (
    <section className="stack tasks" aria-label={t.home.due}>
      {householdId &&
        (adding ? (
          <NewTaskForm
            householdId={householdId}
            today={today}
            otherTasks={tasks}
            onSaved={(name) => {
              closeForm()
              setAddedName(name)
              setReloadFailed(false)
              // La tarea nueva sale en la lista, en su sitio según lo que toca. Si no se
              // puede poner al día, se dice, para que no se añada otra vez.
              reloadAfterAdding(() => setReloadFailed(true))
            }}
            onCancel={closeForm}
          />
        ) : (
          <button
            ref={addButtonRef}
            type="button"
            className="button-secondary add-task"
            onClick={() => {
              setAddedName(null)
              setAdding(true)
            }}
          >
            <LineIcon name="plus" />
            {t.tasks.add}
          </button>
        ))}
      {/* Siempre en la página: los lectores de pantalla solo leen lo que cambia dentro. */}
      <p role="status" className="muted">
        {addedName !== null && t.tasks.added(addedName)}
      </p>

      {reloadFailed && <ErrorMessage>{t.tasks.savedButNotReloaded}</ErrorMessage>}
      {state.status === 'loading' && <p className="muted">{t.tasks.loading}</p>}
      {state.status === 'error' && <ErrorMessage>{t.errors[state.error]}</ErrorMessage>}
      {state.status === 'error' && showRetry && (
        <button type="button" className="button-secondary retry" onClick={retry}>
          {t.tasks.retry}
        </button>
      )}
      {/* US-62 · Sin ninguna tarea en la lista (por ejemplo, canceladas todas). */}
      {state.status === 'loaded' && shown.length === 0 && <p className="muted tasks-empty">{t.tasks.empty}</p>}
      {state.status === 'loaded' && (
        <ul ref={listRef} role="list" className="task-list" aria-label={t.tasks.title}>
          {shown.map(({ task, round }) => (
            <TaskItem
              key={task.id}
              task={task}
              active={active}
              otherTasks={tasks}
              round={round}
              today={today}
              onCompleted={handleCompleted}
              onPartsDone={handlePartsDone}
              onPartUndone={undoPart}
              onDueOnChanged={changeDueOn}
              onMovedWeekend={moveWeekend}
              onRenamed={rename}
              onPartsChanged={changeParts}
              onFrequencyChanged={changeFrequency}
              onCancelled={handleCancelled}
              onStale={refresh}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
