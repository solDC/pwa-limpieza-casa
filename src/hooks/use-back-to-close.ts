import { useEffect, useRef } from 'react'

/**
 * US-56 · Lo que se abre encima de «Qué toca» (el histórico, Ajustes, el menú de tres puntos de
 * una tarea) se cierra con el botón atrás de Android o del navegador, en lugar de salir de la
 * app.
 *
 * Cada cosa abierta es una «capa», y el historial del navegador tiene un paso por cada capa:
 * al abrir una, la app añade un paso (sin cambiar la dirección); con atrás, el navegador vuelve
 * al paso anterior y la app cierra la capa de arriba. Si una capa se cierra de otra forma (su
 * botón, Escape, tocar fuera, elegir una opción del menú, la pestaña «Qué toca»), la app quita
 * su paso, para que el siguiente atrás no se quede sin hacer nada. Así, en «Qué toca», atrás
 * siempre sale de la app.
 *
 * Los pasos se apuntan en `history.state` (`backLayers`, cuántas capas había abiertas). Al
 * recargar la página con algo abierto, lo abierto se cierra y la app vuelve atrás los pasos que
 * tenía, para que en «Qué toca» atrás siga saliendo de la app.
 */
export function useBackToClose(open: boolean, close: () => void) {
  const closeRef = useRef(close)
  useEffect(() => {
    closeRef.current = close
  })

  useEffect(start, [])

  useEffect(() => {
    if (!open) return
    const layer: Layer = { close: () => closeRef.current() }
    addLayer(layer)
    return () => removeLayer(layer)
  }, [open])
}

type Layer = { close: () => void }

/** Las capas abiertas, de abajo arriba. */
const layers: Layer[] = []
/** Cuántas capas tendrá apuntadas el historial cuando acabe el atrás que ha pedido la app. */
let pendingDepth: number | null = null
let started = false

function depthOf(state: unknown): number {
  if (typeof state !== 'object' || state === null) return 0
  const depth = (state as { backLayers?: unknown }).backLayers
  return typeof depth === 'number' ? depth : 0
}

function withDepth(depth: number): unknown {
  const state: unknown = window.history.state
  const base = typeof state === 'object' && state !== null ? state : {}
  return { ...base, backLayers: depth }
}

function start() {
  if (started) return
  started = true
  // Al volver, el sitio de la página lo pone la app (lo que se veía antes de abrir la capa), no
  // el navegador.
  window.history.scrollRestoration = 'manual'
  window.addEventListener('popstate', (event) => {
    const depth = depthOf(event.state)
    // El atrás que ha pedido la app: no cierra nada, ni las capas abiertas mientras llegaba.
    if (pendingDepth !== null && depth === pendingDepth) {
      pendingDepth = null
      sync()
      return
    }
    pendingDepth = null
    // Atrás: se cierran las capas que ya no tienen paso, empezando por la de arriba.
    while (layers.length > depth) layers.pop()?.close()
    sync()
  })
  // Tras recargar con algo abierto, nada está abierto: se vuelve al paso de «Qué toca».
  sync()
}

/**
 * Deja el historial con un paso por capa: añade los que faltan o vuelve atrás los que sobran
 * (de una vez, aunque se hayan cerrado varias capas a la vez). Mientras el navegador hace un
 * atrás pedido por la app, espera a que acabe (popstate).
 */
function sync() {
  if (pendingDepth !== null) return
  let current = depthOf(window.history.state)
  if (current > layers.length) {
    pendingDepth = layers.length
    window.history.go(layers.length - current)
    return
  }
  while (current < layers.length) {
    current += 1
    window.history.pushState(withDepth(current), '')
  }
}

let syncScheduled = false

/** Después de los cambios de este momento (cerrar una capa y abrir otra a la vez cuenta como uno). */
function scheduleSync() {
  if (syncScheduled) return
  syncScheduled = true
  queueMicrotask(() => {
    syncScheduled = false
    sync()
  })
}

function addLayer(layer: Layer) {
  start()
  layers.push(layer)
  scheduleSync()
}

function removeLayer(layer: Layer) {
  const index = layers.indexOf(layer)
  // Ya la ha quitado atrás.
  if (index === -1) return
  // Las de encima se cierran con ella (por ejemplo, un menú del histórico al salir de él).
  const above = layers.splice(index)
  for (const upper of above.slice(1).reverse()) upper.close()
  scheduleSync()
}
