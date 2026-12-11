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
  type PartHistory,
} from '../../domain/history'
import type { LocalDate } from '../../domain/task'
import { listFrequencyPeriods, listHistory, listPartHistory } from '../../storage/history'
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
      /**
       * Se ha deshecho algo, pero el histórico no se ha podido volver a cargar: se ve el de
       * antes, con un aviso, hasta que se cargue bien.
       */
      outdated?: boolean
    }

/**
 * US-31 · El histórico de las tareas del hogar: primero las últimas 4 semanas hasta `today`, y
 * `loadMore` carga las 4 anteriores. `today` es el de cuando se abre: las páginas siguientes
 * siguen a la primera. Si cambia el día con la pantalla abierta (US-55), se vuelve a cargar
 * desde el día nuevo.
 */
export function useHistory(today: LocalDate) {
  const [state, setState] = useState<HistoryState>({ status: 'loading' })
  // US-55 · Si cambia el día con el histórico abierto (al volver a la app otro día), pasa a ser
  // el de hoy y se vuelve a cargar desde ahí.
  const [openedOn, setOpenedOn] = useState(today)
  useEffect(() => {
    if (today !== openedOn) setOpenedOn(today)
  }, [today, openedOn])
  const tasks = useRef<HistoryTask[]>([])
  // US-53 · Las frecuencias de antes de las tareas, para sus vueltas no completadas.
  const periods = useRef<FrequencyPeriod[]>([])
  // US-58 · Las partes de las tareas y lo que tuvieron antes, para el detalle de cada vuelta.
  const partHistory = useRef<PartHistory>({ parts: [], periods: [] })
  const pages = useRef(0)
  const mounted = useRef(true)
  // Cada carga (la primera y cada recarga al deshacer algo, US-32 y US-43) tiene su número: lo
  // que llega de una carga o de un «Ver más» anteriores se descarta, aunque llegue tarde.
  const generation = useRef(0)

  // Carga las últimas 4 semanas o, con `keepPages`, las mismas semanas que ya se ven (con «Ver
  // más»). Se cumple cuando ha llegado (o ha fallado). Con `keepOnError` (al volver a la app,
  // US-55, y al deshacer algo), si falla se queda lo que había; con `outdatedOnError` (después
  // de deshacer algo que sí se ha guardado), además, con un aviso (`outdated`).
  async function load({
    keepOnError = false,
    keepPages = false,
    outdatedOnError = false,
  }: { keepOnError?: boolean; keepPages?: boolean; outdatedOnError?: boolean } = {}): Promise<void> {
    const current = ++generation.current
    const isCurrent = () => mounted.current && current === generation.current
    const pageCount = keepPages ? Math.max(pages.current, 1) : 1
    const { to } = historyPage(openedOn, 0)
    const { from } = historyPage(openedOn, pageCount - 1)
    try {
      const [loadedTasks, { rounds, parts }, loadedPeriods, loadedParts] = await Promise.all([
        listTasks({ includeCancelled: true }),
        listHistory(from, to),
        listFrequencyPeriods(),
        listPartHistory(),
      ])
      if (!isCurrent()) return
      tasks.current = loadedTasks
      periods.current = loadedPeriods
      partHistory.current = loadedParts
      pages.current = pageCount
      setState({
        status: 'loaded',
        days: historyDays(loadedTasks, rounds, parts, from, to, openedOn, loadedPeriods, loadedParts),
        weeks: (pageCount * HISTORY_PAGE_DAYS) / 7,
        hasMore: hasOlderHistory(loadedTasks, from),
        loadingMore: false,
        moreError: null,
      })
    } catch (error) {
      if (!isCurrent()) return
      const failed: HistoryState = { status: 'error', error: errorCode(error, 'historyLoad') }
      // Se queda lo que había, pero sin un «Ver más» a medias: esta carga lo ha dejado sin efecto.
      setState((previous) =>
        keepOnError && previous.status === 'loaded'
          ? { ...previous, loadingMore: false, outdated: previous.outdated || outdatedOnError }
          : failed,
      )
    }
  }

  useEffect(() => {
    mounted.current = true
    load()
    return () => {
      mounted.current = false
    }
    // Solo al abrirlo (load usa openedOn, que no cambia).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openedOn])

  // US-55 · Al volver a la app, se pone al día en silencio (con las mismas semanas), por si
  // algo ha cambiado en otro dispositivo. Si falla, se queda lo que había, sin aviso; si la
  // primera carga había fallado, se reintenta.
  useEffect(() => {
    function onReturn() {
      if (document.visibilityState === 'visible') load({ keepOnError: true, keepPages: true })
    }
    document.addEventListener('visibilitychange', onReturn)
    return () => document.removeEventListener('visibilitychange', onReturn)
  })

  function loadMore() {
    if (state.status !== 'loaded' || state.loadingMore) return
    const current = generation.current
    const isCurrent = () => mounted.current && current === generation.current
    const { from, to } = historyPage(openedOn, pages.current)
    setState({ ...state, loadingMore: true, moreError: null })
    listHistory(from, to)
      .then(({ rounds, parts }) => {
        if (!isCurrent()) return
        pages.current += 1
        const older = historyDays(tasks.current, rounds, parts, from, to, openedOn, periods.current, partHistory.current)
        setState((previous) =>
          previous.status === 'loaded'
            ? {
                ...previous,
                days: [...previous.days, ...older],
                weeks: previous.weeks + HISTORY_PAGE_DAYS / 7,
                hasMore: hasOlderHistory(tasks.current, from),
                loadingMore: false,
                loadedMore: { firstDay: older[0]?.day ?? null },
              }
            : previous,
        )
      })
      .catch((error: unknown) => {
        if (!isCurrent()) return
        setState((previous) =>
          previous.status === 'loaded'
            ? { ...previous, loadingMore: false, moreError: errorCode(error, 'historyLoad') }
            : previous,
        )
      })
  }

  // `reload`: al deshacer algo (US-32 y US-43), se vuelve a cargar, con las mismas semanas que se
  // ven. Si falla, se queda lo que había: con `saved` (lo deshecho se ha guardado), con el aviso
  // de que no está al día; si no, el fallo al guardar ya lo dice.
  return {
    state,
    openedOn,
    loadMore,
    reload: (saved: boolean) => load({ keepPages: true, keepOnError: true, outdatedOnError: saved }),
  }
}
