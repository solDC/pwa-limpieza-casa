import { useState, type RefObject } from 'react'
import { useLanguage } from '../i18n/language-context'
import { signOut } from '../storage/auth'

/**
 * US-47 · «Volver a entrar», debajo del aviso de que la sesión ha caducado al cargar algo (el
 * hogar, la lista o el histórico): cierra la sesión en este dispositivo y la app pasa a la
 * pantalla de entrar. Si no se puede cerrar, queda «Cerrar sesión» en Ajustes. Con
 * `buttonRef`, la pantalla le pasa el foco cuando sustituye a «Volver a intentar» (#148).
 */
export function SignInAgainButton({ buttonRef }: { buttonRef?: RefObject<HTMLButtonElement | null> } = {}) {
  const { t } = useLanguage()
  const [busy, setBusy] = useState(false)
  return (
    <button
      ref={buttonRef}
      type="button"
      className="button-secondary retry"
      aria-disabled={busy || undefined}
      onClick={() => {
        if (busy) return
        setBusy(true)
        signOut().catch(() => setBusy(false))
      }}
    >
      {t.notice.signInAgain}
    </button>
  )
}
