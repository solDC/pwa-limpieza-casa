import { useEffect, useRef, type ReactNode } from 'react'

/**
 * Un aviso en una ventana en el centro de la pantalla, con el fondo oscurecido: el de versión
 * nueva de la app (#76) y los de los fallos al guardar (US-47). Se ve aunque se haya bajado en
 * la página, y se queda hasta que se cierra con uno de sus botones (o con Escape, `onCancel`).
 *
 * `showModal()` oscurece el fondo, no deja usar lo de detrás y hace que los lectores de
 * pantalla (VoiceOver) anuncien la ventana, con el texto de `labelledBy` como nombre. Los
 * navegadores sin <dialog> (iOS anterior a 15.4) no lo tienen: allí no sale.
 *
 * Al cerrarse, el foco vuelve a donde estaba al abrirse o, si eso ya no se puede usar (un botón
 * que ha desaparecido), a lo que diga `returnFocus`.
 */
export function Notice({
  open,
  labelledBy,
  describedBy,
  onCancel,
  onClosedByBrowser,
  returnFocus,
  reopenKey,
  children,
}: {
  open: boolean
  /** El id del texto que da nombre a la ventana. */
  labelledBy: string
  describedBy?: string
  /** Escape. Si no se quiere cerrar (por ejemplo, mientras se actualiza), `preventDefault()`. */
  onCancel: (event: React.SyntheticEvent<HTMLDialogElement>) => void
  /**
   * El navegador la ha cerrado por su cuenta, sin `onCancel` (un segundo Escape seguido o el
   * gesto atrás de Android): para que la app la dé por cerrada.
   */
  onClosedByBrowser?: () => void
  /** Adónde va el foco al cerrarse, si no puede volver a donde estaba. */
  returnFocus?: () => HTMLElement | null | undefined
  /**
   * Si cambia con la ventana abierta, se vuelve a abrir aunque el navegador la haya cerrado por
   * su cuenta (el segundo Escape de Chrome de escritorio).
   */
  reopenKey?: unknown
  children: ReactNode
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  // `returnFocus` se lee al cerrarse, no al abrirse: lo que haya entonces en la página.
  const returnFocusRef = useRef(returnFocus)
  returnFocusRef.current = returnFocus
  const openRef = useRef(open)
  openRef.current = open

  // Si se ha abierto (para devolver el foco al cerrarse, también con Escape, que la cierra sola).
  const shown = useRef(false)
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || typeof dialog.showModal !== 'function') return
    if (open) {
      if (!shown.current) {
        const active = document.activeElement
        previousFocus.current = active instanceof HTMLElement && active !== document.body ? active : null
        shown.current = true
      }
      if (!dialog.open) dialog.showModal()
      return
    }
    if (dialog.open) dialog.close()
    if (!shown.current) return
    shown.current = false
    const previous = previousFocus.current
    previousFocus.current = null
    const target = previous && usable(previous) ? previous : returnFocusRef.current?.()
    target?.focus()
  }, [open, reopenKey])

  return (
    <dialog
      ref={dialogRef}
      className="notice-dialog"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onCancel={onCancel}
      onClose={() => {
        if (openRef.current) onClosedByBrowser?.()
      }}
    >
      {children}
    </dialog>
  )
}

/** Si el foco puede volver a ese elemento: sigue en la página y no está desactivado. */
function usable(element: HTMLElement): boolean {
  return element.isConnected && !(element as HTMLButtonElement).disabled
}
