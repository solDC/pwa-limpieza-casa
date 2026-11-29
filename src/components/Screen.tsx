import type { ReactNode } from 'react'
import { useLanguage } from '../i18n/language-context'

/**
 * El marco de cada pantalla. Sin variante (cargando, falta configurar), con el nombre de la app
 * arriba; la de entrar (`login`, US-01) y la de quien ha entrado (`home`) ponen el suyo.
 */
export function Screen({ children, variant }: { children: ReactNode; variant?: 'login' | 'home' }) {
  const { t } = useLanguage()
  return (
    <main className={variant ? `app app-${variant}` : 'app'}>
      {!variant && <h1>{t.appName}</h1>}
      {children}
    </main>
  )
}
