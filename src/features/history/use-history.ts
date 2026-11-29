import { useEffect, useRef, useState } from 'react'
import { errorCode, type ErrorCode } from '../../domain/errors'
import {
  hasOlderHistory,
  HISTORY_PAGE_DAYS,
  historyDays,
  historyPage,
  type FrequencyPeriod,
  type HistoryDay,
  type HistoryTask,
} from '../../domain/history'
import type { LocalDate } from '../../domain/task'
import { listFrequencyPeriods, listHistory } from '../../storage/history'
import { listTasks } from '../../storage/tasks'

export type HistoryState =
  | { status: 'loading' }
  | { status: 'error'; error: ErrorCode }
  | {
      status: 'loaded'
      /** Las páginas cargadas, de 4 semanas cada una, de la más reciente a la más antigua. */
      days: HistoryDay[]
      /** Cuántas semanas se ven: 4 por cada página cargada. */
      weeks: number
      /** Si puede haber más antes («Ver más»). */
      hasMore: boolean
      loadingMore: boolean
      moreError: ErrorCode | null
      /**
       * Lo último que ha cargado «Ver más»: el día más reciente de esas 4 semanas, o `null` si
       * no había nada; `undefined` si aún no se ha pulsado.
       */
      loadedMore?: { firstDay: LocalDate | null }
    }

/**
 * US-31 · El histórico de las tareas del hogar: primero las últimas 4 semanas hasta `today`, y
 * `loadMore` carga las 4 anteriores. `today` es el de cuando se abre: las páginas siguientes
 * siguen a la primera aunque cambie el día con la pantalla abierta.
 */
export function useHistory(today: LocalDate) {
  const [state, setState] = useState<HistoryState>({ status: 'loading' })
  const [openedOn] = useState(today)
  const tasks = useRef<HistoryTask[]>([])
  // US-53 · Las frecuencias de antes de las tareas, para sus vueltas no completadas.
  const periods = useRef<FrequencyPeriod[]>([])
  const pages = useRef(0)
  const mounted = useRef(true)
  // US-32 y US-43 · Al deshacer algo en el histórico, se vuelve a cargar (desde las últimas 4 semanas).
  const [version, setVersion] = useState(0)

  useEffect(() => {
    mounted.current = true
    const { from, to } = historyPage(openedOn, 0)
    Promise.all([listTasks({ includeCancelled: true }), listHistory(from, to), listFrequencyPeriods()])
      .then(([loadedTasks, { rounds, parts }, loadedPeriods]) => {
        if (!mounted.current) return
        tasks.current = loadedTasks
        periods.current = loadedPeriods
        pages.current = 1
        setState({
          status: 'loaded',
          days: historyDays(loadedTasks, rounds, parts, from, to, openedOn, loadedPeriods),
          weeks: HISTORY_PAGE_DAYS / 7,
          hasMore: hasOlderHistory(loadedTasks, from),
          loadingMore: false,
          moreError: null,
        })
      })
      .catch((error: unknown) => {
        if (mounted.current) setState({ status: 'error', error: errorCode(error, 'historyLoad') })
      })
    return () => {
      mounted.current = false
    }
  }, [openedOn, version])

  function loadMore() {
    if (state.status !== 'loaded' || state.loadingMore) return
    const { from, to } = historyPage(openedOn, pages.current)
    setState({ ...state, loadingMore: true, moreError: null })
    listHistory(from, to)
      .then(({ rounds, parts }) => {
        if (!mounted.current) return
        pages.current += 1
        const older = historyDays(tasks.current, rounds, parts, from, to, openedOn, periods.current)
        setState((current) =>
          current.status === 'loaded'
            ? {
                ...current,
                days: [...current.days, ...older],
                weeks: current.weeks + HISTORY_PAGE_DAYS / 7,
                hasMore: hasOlderHistory(tasks.current, from),
                loadingMore: false,
                loadedMore: { firstDay: older[0]?.day ?? null },
              }
            : current,
        )
      })
      .catch((error: unknown) => {
        if (!mounted.current) return
        setState((current) =>
          current.status === 'loaded'
            ? { ...current, loadingMore: false, moreError: errorCode(error, 'historyLoad') }
            : current,
        )
      })
  }

  return { state, openedOn, loadMore, reload: () => setVersion((current) => current + 1) }
}
