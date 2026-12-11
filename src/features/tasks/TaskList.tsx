import { useCallback, useEffect, useRef, useState } from 'react'
import { LineIcon } from '../../components/LineIcon'
import { RetryButton } from '../../components/RetryButton'
import { SignInAgainButton } from '../../components/SignInAgainButton'
import { ErrorMessage } from '../../components/ErrorMessage'
import { agenda, agendaSummary, type AgendaSummary } from '../../domain/agenda'
import type { Round } from '../../domain/frequency'
import type { LocalDate } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { CancelSeveralTasks } from './CancelSeveralTasks'
import { NewTaskForm } from './NewTaskForm'
import { SaveErrorNotice, type SaveError } from './SaveErrorNotice'
import { TaskItem } from './TaskItem'
import { useTasks } from './use-tasks'
import { useBackToClose } from '../../hooks/use-back-to-close'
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
  retryVersion = 0,
  onSummary,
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
  /** US-62 · Cambia al pulsar el «Volver a intentar» del hogar: si la lista falló, se reintenta. */
  retryVersion?: number
  /**
   * US-70 · Cada vez que cambia el resumen de la lista (al marcar, deshacer, añadir, cancelar o
   * cambiar una tarea, o al cambiar de día); `null` mientras no está cargada.
   */
  onSummary?: (summary: AgendaSummary | null) => void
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version])
  // US-62 · «Volver a intentar» de la lista: mientras reintenta, el botón sigue (con «Cargando…»)
  // y conserva el foco; si carga bien, el foco pasa a «Añadir tarea» (o a la primera tarea), y
  // si la sesión ha caducado, a «Volver a entrar», que sale en su lugar.
  const [retrying, setRetrying] = useState(false)
  const signInAgainRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!retrying || state.status === 'loading') return
    setRetrying(false)
    if (state.status === 'loaded') {
      ;(addButtonRef.current ?? listRef.current?.querySelector<HTMLElement>('h3'))?.focus()
    } else if (state.error === 'sessionExpiredLoad') {
      signInAgainRef.current?.focus()
    }
  }, [retrying, state])
  function handleRetry() {
    setRetrying(true)
    retry()
  }
  // El del hogar vuelve a cargar también la lista, si había fallado.
  useEffect(() => {
    if (retryVersion > 0 && state.status === 'error') retry()
    // Solo cuando cambia `retryVersion`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retryVersion])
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

  // US-71 · El modo de selección para cancelar varias tareas a la vez. Al salir, el foco vuelve
  // al «−» (o, si ya no está porque no queda ninguna tarea, al «+»). Se sale también con el
  // botón atrás (US-56) y al ir al histórico.
  const [selecting, setSelecting] = useState(false)
  const minusButtonRef = useRef<HTMLButtonElement>(null)
  const focusMinusButton = useRef(false)
  const leaveSelection = useCallback(() => {
    focusMinusButton.current = true
    setSelecting(false)
  }, [])
  // Mientras se cancelan, atrás no sale del modo: si fallara, el fallo no se vería. El paso de
  // atrás ya se ha gastado, así que se vuelve a poner cuando acaba el guardado (si falla).
  const savingSeveral = useRef(false)
  const [backWhileSaving, setBackWhileSaving] = useState(false)
  const leaveSelectionByBack = useCallback(() => {
    if (savingSeveral.current) setBackWhileSaving(true)
    else leaveSelection()
  }, [leaveSelection])
  const handleSavingSeveral = useCallback((saving: boolean) => {
    savingSeveral.current = saving
    if (!saving) setBackWhileSaving(false)
  }, [])
  // Con `active` en la condición, la capa se quita en el mismo cambio que abre el histórico:
  // si se quitara después, cerraría también la del histórico, que ya estaría encima.
  useBackToClose(active && selecting && !backWhileSaving, leaveSelectionByBack)
  useEffect(() => {
    if (!active) setSelecting(false)
  }, [active])
  useEffect(() => {
    if (!selecting) handleSavingSeveral(false)
  }, [selecting, handleSavingSeveral])
  useEffect(() => {
    if (!selecting && focusMinusButton.current) {
      focusMinusButton.current = false
      ;(minusButtonRef.current ?? addButtonRef.current)?.focus()
    }
  }, [selecting])

  const listRef = useRef<HTMLUListElement>(null)
  // US-47 · El último fallo al marcar una tarea o sus partes, en su aviso hasta «Cerrar».
  const [saveError, setSaveError] = useState<SaveError | null>(null)
  // Si una tarea sale de la lista (al cancelarla, o al hacer una puntual, que ya no vuelve), su
  // tarjeta desaparece y el foco se perdería: pasa a la tarea siguiente (o a la anterior), o a
  // «Añadir tarea» si no queda ninguna. Si la tarjeta sigue, el foco lo pone ella.
  const focusIfGone = useRef<{ taskId: string; neighbour: string | null } | null>(null)
  const shown = state.status === 'loaded' ? agenda(state.tasks, today) : []
  // US-70 · El resumen de lo que se ve, para la pantalla de inicio: solo cuando cambia.
  const summary = state.status === 'loaded' ? agendaSummary(shown) : null
  const loaded = summary !== null
  const overdue = summary?.overdue ?? 0
  const dueToday = summary?.today ?? 0
  const later = summary?.later ?? 0
  useEffect(() => {
    onSummary?.(loaded ? { overdue, today: dueToday, later } : null)
  }, [onSummary, loaded, overdue, dueToday, later])
  // Si la lista deja de estar en la pantalla, el resumen tampoco sale.
  useEffect(() => () => onSummary?.(null), [onSummary])
  function rememberNeighbour(taskId: string) {
    const index = shown.findIndex(({ task }) => task.id === taskId)
    const neighbour = shown[index + 1] ?? shown[index - 1]
    focusIfGone.current = { taskId, neighbour: neighbour?.task.id ?? null }
  }
  function handleCancelled(taskId: string) {
    rememberNeighbour(taskId)
    removeTask(taskId)
  }
  function handleCancelledSeveral(taskIds: string[]) {
    for (const taskId of taskIds) removeTask(taskId)
    leaveSelection()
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
      {selecting && state.status === 'loaded' && (
        <CancelSeveralTasks
          items={shown}
          today={today}
          onCancelled={handleCancelledSeveral}
          onClose={leaveSelection}
          onSavingChange={handleSavingSeveral}
          onStale={refresh}
        />
      )}
      {householdId &&
        !selecting &&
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
          <div className="task-buttons">
            <button
              ref={addButtonRef}
              type="button"
              className="round-button add-task"
              // US-72 · Solo el «+»: el nombre lo dicen el lector de pantalla y la ayuda del ratón.
              aria-label={t.tasks.add}
              title={t.tasks.add}
              onClick={() => {
                setAddedName(null)
                setAdding(true)
              }}
            >
              <LineIcon name="plus" />
            </button>
            {/* US-71 · Solo si hay alguna tarea que cancelar. */}
            {state.status === 'loaded' && shown.length > 0 && (
              <button
                ref={minusButtonRef}
                type="button"
                className="round-button"
                aria-label={t.tasks.cancelSeveral}
                title={t.tasks.cancelSeveral}
                onClick={() => {
                  setAddedName(null)
                  setSelecting(true)
                }}
              >
                <LineIcon name="minus" />
              </button>
            )}
          </div>
        ))}
      {/* Siempre en la página: los lectores de pantalla solo leen lo que cambia dentro. */}
      <p role="status" className="muted">
        {addedName !== null && t.tasks.added(addedName)}
      </p>

      {reloadFailed && <ErrorMessage>{t.tasks.savedButNotReloaded}</ErrorMessage>}
      {/* Siempre en la página, para que el lector anuncie que se está cargando (US-62). */}
      <p role="status" className="muted">
        {state.status === 'loading' && t.tasks.loading}
      </p>
      {state.status === 'error' && <ErrorMessage>{t.errors[state.error]}</ErrorMessage>}
      {/* Con la sesión caducada, «Volver a entrar», no «Volver a intentar». Como este, solo si el
          hogar se ha cargado: si no, ya sale el suyo. */}
      {state.status === 'error' && state.error === 'sessionExpiredLoad' ? (
        showRetry && <SignInAgainButton buttonRef={signInAgainRef} />
      ) : (
        showRetry &&
        (state.status === 'error' || (retrying && state.status === 'loading')) && (
          <RetryButton busy={state.status === 'loading'} onRetry={handleRetry} />
        )
      )}
      {/* US-62 · Sin ninguna tarea en la lista (por ejemplo, canceladas todas): solo si se puede
          añadir una (hay hogar) y no se está añadiendo ya. */}
      {state.status === 'loaded' && shown.length === 0 && householdId && !adding && !reloadFailed && (
        <p className="muted">{t.tasks.empty}</p>
      )}
      {/* En el modo de selección, la lista se oculta pero no se quita: un formulario abierto en
          una tarjeta sigue ahí, con lo escrito, al volver. */}
      {state.status === 'loaded' && shown.length > 0 && (
        <ul ref={listRef} role="list" className="task-list" aria-label={t.tasks.title} hidden={selecting}>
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
              onSaveError={setSaveError}
            />
          ))}
        </ul>
      )}
      <SaveErrorNotice
        error={saveError}
        onClose={() => setSaveError(null)}
        fallbackFocus={() => addButtonRef.current ?? listRef.current?.querySelector<HTMLElement>('h3')}
      />
    </section>
  )
}
