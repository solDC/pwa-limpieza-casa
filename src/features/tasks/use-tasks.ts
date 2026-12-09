import { useEffect, useRef, useState } from 'react'
import { errorCode, type ErrorCode } from '../../domain/errors'
import type { Round } from '../../domain/frequency'
import { withPartsDone, withPartUndone, withRoundDone } from '../../domain/progress'
import { withRenamed, type TaskRename } from '../../domain/rename-task'
import { withPartsChanged, type PartsChange } from '../../domain/edit-parts'
import { withFrequencyChanged, type FrequencyChangeSaved } from '../../domain/change-frequency'
import type { Frequency, LocalDate, Task } from '../../domain/task'
import { listTasks } from '../../storage/tasks'

export type TasksState =
  | { status: 'loading' }
  | { status: 'loaded'; tasks: Task[] }
  | { status: 'error'; error: ErrorCode }

/**
 * Las tareas del hogar, y cómo ponerlas al día:
 * - `markCompleted`: una tarea se ha marcado como hecha (ya guardada).
 * - `markPartsDone`: se han marcado partes de una tarea (ya guardadas); si eran las que
 *   faltaban, la vuelta queda terminada.
 * - `removeTask`: se ha cancelado una tarea (ya guardado, US-32): sale de la lista.
 * - `undoPart`: se ha deshecho una parte hecha de la vuelta (ya guardado, US-44).
 * - `changeDueOn`: se ha puesto, cambiado o quitado la fecha de una puntual (US-38), o se ha
 *   cambiado cuándo toca la próxima vez una de cada N días (US-41), ya guardada.
 * - `moveWeekend`: se ha movido una tarea de fin de semana a otro finde (ya guardado).
 * - `rename`: se ha renombrado una tarea o alguna de sus partes (ya guardado).
 * - `changeParts`: se han cambiado las partes de una tarea (ya guardado).
 * - `changeFrequency`: se ha cambiado la frecuencia de una tarea (ya guardado, US-53).
 * - `refresh`: la lista no está al día (se marcó en otro dispositivo).
 * - `retry`: no se ha podido cargar y se pulsa «Volver a intentar» (US-62).
 * - `reloadAfterAdding`: se ha añadido una tarea; si la lista no se puede poner al día,
 *   llama a `onFailed`.
 * Y al volver a la app, se pone al día sola (US-55).
 */
export function useTasks() {
  const [state, setState] = useState<TasksState>({ status: 'loading' })

  // Para no tocar la pantalla si la lista llega cuando ya no está abierta.
  const mounted = useRef(true)
  // Cuál es la última carga pedida: si llegan desordenadas, solo cuenta la última.
  const lastRequest = useRef(0)
  // Cuántos cambios se han hecho en la pantalla. Si cambia mientras se carga la lista, la
  // lista que llega puede ser de antes y no incluirlos: se vuelve a pedir.
  const localChanges = useRef(0)

  /**
   * Carga la lista. Si es una recarga (`keepOnError`) y falla, la lista se queda como estaba
   * (con el aviso de la tarjeta, o `onKeptError`) en lugar de cambiarse entera por el error.
   */
  function load({ keepOnError, onKeptError }: { keepOnError: boolean; onKeptError?: () => void }) {
    const request = ++lastRequest.current
    const changesAtStart = localChanges.current
    const isCurrent = () => mounted.current && request === lastRequest.current
    listTasks()
      .then((tasks) => {
        if (!isCurrent()) return
        if (localChanges.current !== changesAtStart) return load({ keepOnError: true, onKeptError })
        setState({ status: 'loaded', tasks })
      })
      .catch((error: unknown) => {
        if (!isCurrent()) return
        const failed: TasksState = { status: 'error', error: errorCode(error, 'tasksLoad') }
        if (!keepOnError) setState(failed)
        else {
          // Se queda con la lista que había; si aún no había ninguna (la primera carga no ha
          // llegado y ya no cuenta), dice que no se ha podido cargar, para no quedarse cargando.
          setState((current) => (current.status === 'loaded' ? current : failed))
          onKeptError?.()
        }
      })
  }

  useEffect(() => {
    mounted.current = true
    load({ keepOnError: false })
    return () => {
      mounted.current = false
    }
    // Solo al abrir la lista. `load` solo usa refs y setState, que no cambian.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // US-55 · Al volver a la app (desde la pantalla de inicio o a su pestaña), la lista se pone
  // al día en silencio, por si algo ha cambiado en otro dispositivo. Si falla (sin conexión),
  // se queda la que había, sin aviso; si la primera carga había fallado, se reintenta.
  useEffect(() => {
    function onReturn() {
      if (document.visibilityState === 'visible') load({ keepOnError: true })
    }
    document.addEventListener('visibilitychange', onReturn)
    return () => document.removeEventListener('visibilitychange', onReturn)
    // Igual que arriba: `load` no cambia.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function changeTask(taskId: string, change: (task: Task) => Task) {
    localChanges.current++
    setState((current) =>
      current.status === 'loaded'
        ? {
            status: 'loaded',
            tasks: current.tasks.map((task) => (task.id === taskId ? change(task) : task)),
          }
        : current,
    )
  }

  function markCompleted(taskId: string, completedOn: LocalDate) {
    changeTask(taskId, (task) => withRoundDone(task, completedOn))
  }

  function markPartsDone(taskId: string, round: Round, partIds: string[], completedOn: LocalDate) {
    changeTask(taskId, (task) => withPartsDone(task, round, partIds, completedOn))
  }

  function removeTask(taskId: string) {
    localChanges.current += 1
    setState((current) =>
      current.status === 'loaded' ? { ...current, tasks: current.tasks.filter((task) => task.id !== taskId) } : current,
    )
  }

  function undoPart(taskId: string, round: Round, partId: string) {
    changeTask(taskId, (task) => withPartUndone(task, round, partId))
  }

  function changeDueOn(taskId: string, dueOn: LocalDate | null) {
    changeTask(taskId, (task) => {
      const { frequency } = task
      if (frequency.kind === 'oneOff') return { ...task, frequency: { ...frequency, dueOn } }
      if (frequency.kind === 'interval') return { ...task, frequency: { ...frequency, nextDueOn: dueOn } }
      return task
    })
  }

  /** US-42 · Una tarea de fin de semana se ha movido al finde de ese sábado (ya guardado). */
  function moveWeekend(taskId: string, saturday: LocalDate) {
    changeTask(taskId, (task) => {
      const { frequency } = task
      if (frequency.kind === 'weekendWeekly' || frequency.kind === 'weekendBiweekly') {
        return { ...task, frequency: { ...frequency, startOn: saturday } }
      }
      return task
    })
  }

  /** US-54 · Se ha renombrado la tarea o alguna de sus partes (ya guardado). */
  function rename(taskId: string, changes: TaskRename) {
    changeTask(taskId, (task) => withRenamed(task, changes))
  }

  /** US-51 · Se han cambiado las partes de una tarea (ya guardado). */
  function changeParts(taskId: string, change: PartsChange, newPartIds: string[], completedOn: LocalDate | null) {
    changeTask(taskId, (task) => withPartsChanged(task, change, newPartIds, completedOn))
  }

  /** US-53 · Se ha cambiado la frecuencia de una tarea (ya guardado). */
  function changeFrequency(taskId: string, frequency: Frequency, saved: FrequencyChangeSaved) {
    changeTask(taskId, (task) => withFrequencyChanged(task, frequency, saved))
  }

  return {
    state,
    changeParts,
    changeFrequency,
    moveWeekend,
    rename,
    markCompleted,
    markPartsDone,
    removeTask,
    undoPart,
    changeDueOn,
    refresh: () => load({ keepOnError: true }),
    // US-62 · «Volver a intentar»: vuelve a cargar la lista desde cero (mientras, «Cargando…»).
    retry() {
      setState({ status: 'loading' })
      load({ keepOnError: false })
    },
    reloadAfterAdding(onFailed: () => void) {
      localChanges.current++
      load({ keepOnError: true, onKeptError: onFailed })
    },
  }
}
