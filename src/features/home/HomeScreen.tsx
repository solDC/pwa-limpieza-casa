import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import { LanguageSwitch } from '../../components/LanguageSwitch'
import { LineIcon } from '../../components/LineIcon'
import { RetryButton } from '../../components/RetryButton'
import { SignInAgainButton } from '../../components/SignInAgainButton'
import { Screen } from '../../components/Screen'
import type { AgendaSummary } from '../../domain/agenda'
import { errorCode, type ErrorCode } from '../../domain/errors'
import { useBackToClose } from '../../hooks/use-back-to-close'
import { useDismissable } from '../../hooks/use-dismissable'
import { useLanguage } from '../../i18n/language-context'
import { signOut, type Session } from '../../storage/auth'
import { getMyHousehold, type Household } from '../../storage/households'
import { HistoryScreen } from '../history/HistoryScreen'
import { TaskList } from '../tasks/TaskList'
import { DueSummary } from './DueSummary'

type HouseholdState =
  | { status: 'loading' }
  | { status: 'loaded'; household: Household | null }
  | { status: 'error'; error: ErrorCode }

// La pantalla de quien ha entrado: arriba, el nombre de la app y Ajustes (con qué email se ha
// entrado, US-01; el idioma, US-52; cerrar sesión, US-03), y las pestañas «Qué toca» (las
// tareas del hogar, US-02 y src/features/tasks/) e «Histórico» (US-31). «Qué toca» no se
// desmonta al ir al histórico, solo se oculta: al volver, sigue lo que se estaba escribiendo en
// un formulario, la lista no se vuelve a cargar y la página vuelve a donde estaba.
export function HomeScreen({ session }: { session: Session }) {
  const { t } = useLanguage()
  const [state, setState] = useState<HouseholdState>({ status: 'loading' })
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState<ErrorCode | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  // US-32 y US-43 · Cambia al deshacer algo en el histórico: «Qué toca» se vuelve a cargar.
  const [tasksVersion, setTasksVersion] = useState(0)
  const settingsArea = useRef<HTMLDivElement>(null)
  const settingsButton = useRef<HTMLButtonElement>(null)
  // Ajustes se cierra con Escape, al tocar fuera o al salir con Tab, como el menú de una tarea.
  const closeSettings = useCallback(() => setShowSettings(false), [])
  useDismissable(showSettings, closeSettings, settingsArea, settingsButton)
  // US-56 · Atrás cierra Ajustes.
  useBackToClose(showSettings, closeSettings)
  const dueTab = useRef<HTMLButtonElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  const scrollBeforeHistory = useRef<number | null>(null)

  useLayoutEffect(() => {
    if (showHistory) {
      window.scrollTo(0, 0)
    } else if (scrollBeforeHistory.current !== null) {
      const control = previousFocus.current
      if (control?.getClientRects().length && !control.matches(':disabled')) {
        control.focus({ preventScroll: true })
      } else {
        dueTab.current?.focus({ preventScroll: true })
      }
      window.scrollTo(0, scrollBeforeHistory.current)
      scrollBeforeHistory.current = null
    }
  }, [showHistory])

  function changeView(history: boolean) {
    if (showHistory === history) return
    setShowSettings(false)
    if (history) scrollBeforeHistory.current = window.scrollY
    setShowHistory(history)
  }
  // US-56 · Desde el histórico, atrás vuelve a «Qué toca», como su pestaña.
  useBackToClose(showHistory, () => changeView(false))

  async function handleSignOut() {
    setSigningOut(true)
    setSignOutError(null)
    try {
      // Si va bien, la sesión cambia y la app pasa sola a la pantalla de entrar.
      await signOut()
    } catch (error) {
      setSignOutError(errorCode(error, 'signOutFailed'))
      setSigningOut(false)
    }
  }

  // Carga el hogar. Si llega tarde (la pantalla ya no está, o se ha vuelto a pedir), no cuenta.
  const householdRequest = useRef(0)
  const mounted = useRef(true)
  const loadHousehold = useCallback(() => {
    const request = ++householdRequest.current
    const isCurrent = () => mounted.current && request === householdRequest.current
    setState({ status: 'loading' })
    getMyHousehold()
      .then((household) => isCurrent() && setState({ status: 'loaded', household }))
      .catch((error: unknown) => isCurrent() && setState({ status: 'error', error: errorCode(error, 'householdLoad') }))
  }, [])

  useEffect(() => {
    mounted.current = true
    loadHousehold()
    return () => {
      mounted.current = false
    }
  }, [loadHousehold])

  // US-62 · «Volver a intentar» del hogar: vuelve a cargar el hogar y, si había fallado, la
  // lista. Mientras, el botón sigue (con «Cargando…») y conserva el foco; si carga bien, el foco
  // pasa a «Añadir tarea» (o a la pestaña «Qué toca»).
  const [tasksRetry, setTasksRetry] = useState(0)
  const [householdRetrying, setHouseholdRetrying] = useState(false)
  // US-70 · El resumen de «Qué toca», que da la lista, para verlo también en el histórico.
  const [summary, setSummary] = useState<AgendaSummary | null>(null)
  const signInAgainRef = useRef<HTMLButtonElement>(null)
  function retryHousehold() {
    setHouseholdRetrying(true)
    loadHousehold()
    setTasksRetry((current) => current + 1)
  }
  useEffect(() => {
    if (!householdRetrying || state.status === 'loading') return
    setHouseholdRetrying(false)
    if (state.status === 'loaded') {
      // «Añadir tarea» sale en cuanto hay hogar: después de pintarse.
      requestAnimationFrame(() => (document.querySelector<HTMLButtonElement>('.add-task') ?? dueTab.current)?.focus())
    } else if (state.error === 'sessionExpiredLoad') {
      // Con la sesión caducada, «Volver a entrar» sale en lugar de «Volver a intentar»: el foco, a él.
      signInAgainRef.current?.focus()
    }
  }, [householdRetrying, state])

  // US-62 · Si no se pudo cargar el hogar, al volver a la app se reintenta solo, como la lista
  // (US-55).
  useEffect(() => {
    function onReturn() {
      if (document.visibilityState === 'visible' && state.status === 'error') loadHousehold()
    }
    document.addEventListener('visibilitychange', onReturn)
    return () => document.removeEventListener('visibilitychange', onReturn)
  }, [state.status, loadHousehold])

  return (
    <Screen variant="home">
      <div className="home-navigation">
        <div ref={settingsArea}>
          <header className="home-topbar">
            <h1 className="home-brand">{t.appName}</h1>
            <button
              ref={settingsButton}
              type="button"
              className="icon-button home-settings-toggle"
              aria-label={t.home.settings}
              aria-expanded={showSettings}
              aria-controls="home-settings"
              onClick={() => setShowSettings((value) => !value)}
            >
              <LineIcon name="settings" />
            </button>
          </header>
          <section id="home-settings" className="home-settings card" aria-label={t.home.settings} hidden={!showSettings}>
            {/* US-01 · Con qué email se ha entrado. */}
            <p className="muted home-account">{t.home.signedInAs(session.email)}</p>
            <LanguageSwitch />
            <button type="button" className="home-signout" onClick={handleSignOut} disabled={signingOut}>
              <LineIcon name="logout" />
              {signingOut ? t.home.signingOut : t.home.signOut}
            </button>
            {signOutError && <ErrorMessage>{t.errors[signOutError]}</ErrorMessage>}
          </section>
        </div>
        {summary && <DueSummary summary={summary} />}
        <nav className="home-tabs" aria-label={t.home.sections}>
          <button ref={dueTab} type="button" aria-current={!showHistory ? 'page' : undefined} onClick={() => changeView(false)}>
            {t.home.due}
          </button>
          <button type="button" aria-current={showHistory ? 'page' : undefined} onClick={() => changeView(true)}>
            {t.history.title}
          </button>
        </nav>
      </div>
      {showHistory && <HistoryScreen onTasksChanged={() => setTasksVersion((current) => current + 1)} />}
      <div hidden={showHistory} onFocusCapture={(event) => {
        if (event.target instanceof HTMLElement) previousFocus.current = event.target
      }}>
        {/* Siempre en la página, para que el lector anuncie que se está cargando (US-62). */}
        <p role="status" className="muted household-status">
          {state.status === 'loading' && t.home.loadingHousehold}
        </p>
        {state.status === 'error' && <ErrorMessage>{t.errors[state.error]}</ErrorMessage>}
        {state.status === 'error' && state.error === 'sessionExpiredLoad' ? (
          <SignInAgainButton buttonRef={signInAgainRef} />
        ) : (
          (state.status === 'error' || (householdRetrying && state.status === 'loading')) && (
            <RetryButton busy={state.status === 'loading'} onRetry={retryHousehold} />
          )
        )}
        <TaskList
          householdId={state.status === 'loaded' ? state.household?.id : undefined}
          active={!showHistory}
          version={tasksVersion}
          // Si el hogar no está, su «Volver a intentar» vuelve a cargar los dos: la lista no
          // tiene el suyo.
          showRetry={state.status === 'loaded'}
          retryVersion={tasksRetry}
          onSummary={setSummary}
        />
      </div>
    </Screen>
  )
}
