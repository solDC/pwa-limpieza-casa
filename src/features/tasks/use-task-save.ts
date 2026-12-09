import { useState } from 'react'
import { saveErrorCode, type ErrorCode } from '../../domain/errors'
import { useFocusAfterSaveError } from '../../hooks/use-focus-after-save-error'
import type { LocalDate } from '../../domain/task'
import { checkToday, todayNow } from '../../hooks/use-today'
import { AlreadyDoneError, StalePartsError, StaleTaskError } from '../../storage/tasks'

/**
 * Guardar desde un formulario de una tarea (los del menú de tres puntos y «Añadir tarea»): lo
 * común a todos.
 * - Mientras se guarda, `saving`; si falla, `saveError` con el código del fallo, y el foco
 *   vuelve a `focusTarget(code)` (#148).
 * - Si la lista no está al día (la tarea ha cambiado en otro dispositivo), `onStale()`, para
 *   volver a cargarla.
 * - Si la base de datos rechaza el día porque acaba de cambiar, lo dice (`dayChangedForm`) y
 *   la lista se pone al día con el día nuevo (US-47), en lugar de decir que va mal la fecha del
 *   dispositivo.
 *
 * `run(save)` guarda: si va bien, el formulario se cierra (lo hace `save` o, en «Añadir tarea»,
 * `onSaved`), así que `saving` se queda; si falla, devuelve `false`.
 */
export function useTaskSave({
  today,
  fallback = 'saveFailed',
  onStale,
  focusTarget,
}: {
  /**
   * El día que muestra la lista (el de `TaskList`), no uno propio: así, justo a medianoche,
   * «acaba de cambiar el día» se compara con lo que se ve.
   */
  today: LocalDate
  /** El fallo general de lo que se guarda, si no es uno de los conocidos. */
  fallback?: ErrorCode
  onStale?: () => void
  focusTarget: (code: ErrorCode) => HTMLElement | null | undefined
}) {
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<ErrorCode | null>(null)
  useFocusAfterSaveError(saving, saveError, () => (saveError ? focusTarget(saveError) : null))

  async function run(save: () => Promise<void>): Promise<boolean> {
    setSaving(true)
    setSaveError(null)
    try {
      await save()
      return true
    } catch (error) {
      const code = saveErrorCode(error, fallback, today, todayNow())
      setSaveError(code)
      setSaving(false)
      if (code === 'dayChangedForm') {
        checkToday()
        onStale?.()
      } else if (
        error instanceof StaleTaskError ||
        error instanceof AlreadyDoneError ||
        error instanceof StalePartsError
      ) {
        onStale?.()
      }
      return false
    }
  }

  return { saving, saveError, setSaveError, run }
}
