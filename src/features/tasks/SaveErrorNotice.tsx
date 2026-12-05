import { useId, useRef } from 'react'
import { Notice } from '../../components/Notice'
import type { ErrorCode } from '../../domain/errors'
import { useLanguage } from '../../i18n/language-context'
import { signOut } from '../../storage/auth'

/** US-47 · Un fallo al marcar una tarea o sus partes, para el aviso. */
export type SaveError = {
  code: ErrorCode
  /** El nombre de la tarea, en el idioma elegido. */
  taskName: string
  /** El de la parte, si era solo una. */
  partName?: string
  /** Adónde vuelve el foco al cerrar el aviso, si el botón pulsado ya no está. */
  returnFocus?: () => HTMLElement | null | undefined
}

// US-47 · El aviso de un fallo al marcar una tarea o sus partes (con «Marcar», «Marcar todo
// como hecho», «Deshacer» o «Marcar en otro día»): una ventana en el centro, para que se vea
// aunque se haya bajado en la lista, con la tarea (y la parte, si es solo una) y el motivo.
// Se queda hasta «Cerrar». Vive en la lista, no en la tarjeta: así se ve aunque la tarea
// desaparezca al ponerse al día la lista (una puntual hecha en otro dispositivo).
export function SaveErrorNotice({
  error,
  onClose,
  fallbackFocus,
}: {
  error: SaveError | null
  onClose: () => void
  /** Adónde va el foco al cerrar, si tampoco está la tarea (por ejemplo, ha desaparecido). */
  fallbackFocus: () => HTMLElement | null | undefined
}) {
  const { t } = useLanguage()
  const id = useId()
  // El último fallo: al cerrar, `error` ya es null, y el foco vuelve según el que se cerró.
  const lastError = useRef(error)
  if (error) lastError.current = error

  // Si la sesión ha caducado, «Volver a entrar» la cierra en este dispositivo: la app pasa a
  // la pantalla de entrar. Si falla, el aviso se cierra igual (queda «Cerrar sesión» en Ajustes).
  async function signInAgain() {
    try {
      await signOut()
    } catch {
      // Sin hacer nada más: el aviso se cierra.
    } finally {
      onClose()
    }
  }

  return (
    <Notice
      open={error !== null}
      labelledBy={`${id}-title`}
      describedBy={`${id}-text`}
      onCancel={onClose}
      onClosedByBrowser={onClose}
      returnFocus={() => lastError.current?.returnFocus?.() ?? fallbackFocus()}
    >
      {error && (
        <>
          <p id={`${id}-title`} className="notice-title">
            {error.partName ? `${error.taskName} · ${error.partName}` : error.taskName}
          </p>
          <p id={`${id}-text`} className="notice-text">
            {t.errors[error.code]}
          </p>
          <div className="notice-actions">
            {error.code === 'sessionExpired' ? (
              <>
                <button type="button" className="button-secondary" onClick={onClose}>
                  {t.notice.close}
                </button>
                <button type="button" onClick={() => void signInAgain()}>
                  {t.notice.signInAgain}
                </button>
              </>
            ) : (
              <button type="button" onClick={onClose}>
                {t.notice.close}
              </button>
            )}
          </div>
        </>
      )}
    </Notice>
  )
}
