import { useState } from 'react'

/**
 * Pone al día un formulario abierto cuando cambia lo que muestra: si `key` (por ejemplo, las
 * partes de la tarea y el idioma) no es la de antes, llama a `reset()` en este mismo render,
 * antes de pintarlo. Pasa cuando la lista se vuelve a cargar con cambios de otro dispositivo:
 * con lo de antes, guardar volvería a fallar.
 */
export function useResetWhenChanged(key: string, reset: () => void) {
  const [shown, setShown] = useState(key)
  if (shown !== key) {
    setShown(key)
    reset()
  }
}
