import type { RefObject } from 'react'
import { useLanguage } from '../i18n/language-context'

/**
 * US-62 · «Volver a intentar», debajo del aviso de que algo no se ha podido cargar (el hogar o
 * la lista). Mientras reintenta (`busy`), dice «Cargando…» y no hace nada al pulsarlo, pero no
 * se desactiva ni desaparece: así conserva el foco, y si vuelve a fallar, sigue en él.
 */
export function RetryButton({
  busy,
  onRetry,
  buttonRef,
}: {
  busy: boolean
  onRetry: () => void
  buttonRef?: RefObject<HTMLButtonElement | null>
}) {
  const { t } = useLanguage()
  return (
    <button
      ref={buttonRef}
      type="button"
      className="button-secondary retry"
      aria-disabled={busy || undefined}
      onClick={() => {
        if (!busy) onRetry()
      }}
    >
      {busy ? t.loading : t.tasks.retry}
    </button>
  )
}
