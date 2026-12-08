import { useEffect, useRef } from 'react'

/**
 * #148 · Mientras se guarda (o se comprueba el código para entrar), los formularios desactivan
 * sus campos y sus botones, y el que tenía el foco lo pierde (se va a la página). Si falla, al
 * volver a activarse, este hook devuelve el foco a `target()`: el campo que hay que corregir
 * (por ejemplo, el nombre repetido o el código incorrecto) o el botón pulsado, para
 * reintentarlo. Así no se pierde el sitio, también con lector de pantalla.
 *
 * Solo si el foco se ha perdido (está en la página) o sigue en el formulario: mientras se
 * guarda, el resto de la página sigue activo, y si se ha llevado el foco a otro sitio (otra
 * tarjeta, otra pestaña), el fallo no se lo quita.
 *
 * `saving` es si se está guardando y `saveError`, el fallo del último intento (vacío si no hay).
 */
export function useFocusAfterSaveError(
  saving: boolean,
  saveError: unknown,
  target: () => HTMLElement | null | undefined,
) {
  const latestTarget = useRef(target)
  useEffect(() => {
    latestTarget.current = target
  })
  useEffect(() => {
    if (saving || !saveError) return
    const target = latestTarget.current()
    if (!target) return
    const active = document.activeElement
    const lost = active === null || active === document.body
    const form = target.closest('form')
    if (lost || (form !== null && form.contains(active))) target.focus()
  }, [saving, saveError])
}
