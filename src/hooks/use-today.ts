import { useEffect, useState } from 'react'
import { localDateIn } from '../domain/dates'
import type { LocalDate } from '../domain/task'

/** «Hoy» es siempre el día de Madrid, como en la base de datos. */
const TIME_ZONE = 'Europe/Madrid'

/** US-47 · El aviso para que `useToday()` vuelva a mirar el día ya (`checkToday()`). */
const CHECK_TODAY_EVENT = 'app:check-today'

/** El día de hoy en Madrid, en este momento. */
export function todayNow(): LocalDate {
  return localDateIn(TIME_ZONE, new Date())
}

/**
 * US-47 · Pide a `useToday()` que vuelva a mirar el día ya, sin esperar a su minuto: por
 * ejemplo, cuando la base de datos rechaza algo porque acaba de cambiar el día.
 */
export function checkToday(): void {
  window.dispatchEvent(new Event(CHECK_TODAY_EVENT))
}

/**
 * El día de hoy en Madrid, al día: en el móvil la app puede quedarse en segundo plano
 * de un día para otro, así que se vuelve a calcular al volver a ella y, mientras está
 * abierta, una vez por minuto (y cuando se pide con `checkToday()`).
 */
export function useToday(): LocalDate {
  const [today, setToday] = useState(todayNow)

  useEffect(() => {
    const update = () => setToday(todayNow())
    document.addEventListener('visibilitychange', update)
    window.addEventListener('focus', update)
    window.addEventListener(CHECK_TODAY_EVENT, update)
    const timer = window.setInterval(update, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', update)
      window.removeEventListener('focus', update)
      window.removeEventListener(CHECK_TODAY_EVENT, update)
      window.clearInterval(timer)
    }
  }, [])

  return today
}
