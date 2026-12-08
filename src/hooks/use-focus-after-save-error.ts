import { useEffect, useRef } from 'react'

/**
 * #148 · Mientras se guarda (o se comprueba el código para entrar), los formularios desactivan
 * sus campos y sus botones, y el que tenía el foco lo pierde (se va a la página). Si falla, al
 * volver a activarse, este hook devuelve el foco a `target()`: el campo que hay que corregir
 * (por ejemplo, el nombre repetido o el código incorrecto) o el botón pulsado, para
 * reintentarlo. Así no se pierde el sitio, también con lector de pantalla.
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
    if (!saving && saveError) latestTarget.current()?.focus()
  }, [saving, saveError])
}
