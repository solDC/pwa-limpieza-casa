import { useState } from 'react'
import { useLanguage } from '../i18n/language-context'
import { signOut } from '../storage/auth'

/**
 * US-47 · «Volver a entrar», debajo del aviso de que la sesión ha caducado al cargar algo (el
 * hogar, la lista o el histórico): cierra la sesión en este dispositivo y la app pasa a la
 * pantalla de entrar. Si no se puede cerrar, queda «Cerrar sesión» en Ajustes.
 */
export function SignInAgainButton() {
  const { t } = useLanguage()
  const [busy, setBusy] = useState(false)
  return (
    <button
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
