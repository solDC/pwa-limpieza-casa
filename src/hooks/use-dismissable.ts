import { useEffect, type RefObject } from 'react'

/**
 * Un panel que se abre con un botón (el menú de una tarea, Ajustes) se cierra al pulsar
 * Escape, al tocar fuera o al salir de él con el teclado (Tab). Con Escape, y al tocar fuera
 * si el foco estaba dentro, el foco vuelve al botón que lo abre: así no se pierde (teclado y
 * lectores de pantalla).
 *
 * `area` es lo que cuenta como «dentro»: el botón y el panel.
 */
export function useDismissable(
  open: boolean,
  close: () => void,
  area: RefObject<HTMLElement | null>,
  button: RefObject<HTMLButtonElement | null>,
) {
  useEffect(() => {
    if (!open) return
    const inside = (target: EventTarget | null) => target instanceof Node && Boolean(area.current?.contains(target))

    function onPointerDown(event: PointerEvent) {
      if (inside(event.target)) return
      if (inside(document.activeElement)) button.current?.focus()
      close()
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      close()
      button.current?.focus()
    }
    // Al salir con Tab: el foco pasa a algo de fuera (si pasa a nada, como al tocar fuera, ya
    // lo cierra onPointerDown).
    function onFocusOut(event: FocusEvent) {
      if (event.relatedTarget !== null && !inside(event.relatedTarget)) close()
    }

    const areaElement = area.current
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    areaElement?.addEventListener('focusout', onFocusOut)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      areaElement?.removeEventListener('focusout', onFocusOut)
    }
  }, [open, close, area, button])
}
