import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useBackToClose } from '../../hooks/use-back-to-close'
import { useDismissable } from '../../hooks/use-dismissable'
import { LineIcon } from '../../components/LineIcon'

/**
 * Un menú de tres puntos: el de cada tarea de «Qué toca» (`TaskMenu`). De la US-63 a la US-73
 * lo usaba también el histórico, que ahora tiene un icono en cada tarjeta. Sus opciones
 * (`children`) son botones con un icono y un texto; al pulsar una, el menú se cierra. Flota
 * sobre la lista, se abre hacia arriba si no cabe por debajo, y se cierra con Escape, al tocar fuera, al salir con Tab, con el
 * botón atrás (US-56) y al dejar de verse su pantalla (`active`).
 */
export function ActionMenu({
  label,
  active = true,
  disabled = false,
  buttonRef,
  children,
}: {
  /** El nombre del botón de los tres puntos: «Acciones de Baño». */
  label: string
  /** Si se ve la pantalla del menú: al pasar a otra, se cierra. */
  active?: boolean
  /** Mientras se guarda algo o hay un formulario abierto. */
  disabled?: boolean
  /** El botón de los tres puntos, si quien lo usa necesita devolverle el foco. */
  buttonRef?: RefObject<HTMLButtonElement | null>
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const ownButton = useRef<HTMLButtonElement>(null)
  const button = buttonRef ?? ownButton
  const menuId = useId()
  // Si no cabe por debajo (la última de la lista, en el escritorio), se abre hacia arriba, si
  // ahí hay más sitio: sin contar la cabecera fija, que lo taparía.
  const [up, setUp] = useState(false)
  useLayoutEffect(() => {
    if (!open || !menu.current || !button.current) {
      setUp(false)
      return
    }
    const height = menu.current.offsetHeight
    const rect = button.current.getBoundingClientRect()
    const header = document.querySelector('.home-navigation')?.getBoundingClientRect().bottom ?? 0
    const below = window.innerHeight - rect.bottom
    const above = rect.top - header
    setUp(below < height + 8 && above > below)
  }, [open, button])

  const close = useCallback(() => setOpen(false), [])
  useDismissable(active && open, close, area, button)
  // US-56 · También con el botón atrás.
  useBackToClose(active && open, close)
  useEffect(() => {
    if (!active) setOpen(false)
  }, [active])

  return (
    <div className="action-menu-area" ref={area}>
      <button
        ref={button}
        type="button"
        className="icon-button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={menuId}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <LineIcon name="more" />
      </button>
      <div
        ref={menu}
        id={menuId}
        className={up ? 'action-menu action-menu-up card' : 'action-menu card'}
        hidden={!open}
        // Al elegir una opción, el menú se cierra (la opción hace lo suyo en su onClick).
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest('button')) setOpen(false)
        }}
      >
        {children}
      </div>
    </div>
  )
}
