import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Único punto de la app que crea el cliente de Supabase.
// La URL y la clave anon son públicas: la seguridad la ponen las reglas RLS de la base de datos.

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const isSupabaseConfigured = Boolean(url && anonKey)

let client: SupabaseClient | null = null
let sessionFromUrl: Promise<void> | null = null

export function getSupabase(): SupabaseClient {
  if (!url || !anonKey) {
    throw new Error('Faltan VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (ver .env.example).')
  }
  if (!client) {
    // Antes de crear el cliente, para que no vea la sesión de la URL.
    const tokens = takeSessionTokensFromUrl()
    client = createClient(url, anonKey, {
      auth: {
        flowType: 'implicit',
        // El enlace mágico vuelve a la app con la sesión en la URL. No la recoge el cliente,
        // sino takeSessionTokensFromUrl(): el cliente la borraría de la URL con un paso más en el
        // historial, y el primer atrás volvería a la dirección con la sesión en lugar de salir
        // de la app (US-56).
        detectSessionInUrl: false,
        persistSession: true,
        autoRefreshToken: true,
      },
    })
    if (tokens) {
      // La guarda en el navegador y la renueva sola, como si la hubiera recogido el cliente.
      sessionFromUrl = client.auth.setSession(tokens).then(() => undefined)
    }
  }
  return client
}

/**
 * Hasta que se guarda la sesión del enlace del email, si se ha abierto uno: mientras, la
 * sesión de antes (o ninguna) aún no es la buena. Si no se puede guardar (sin conexión), sigue
 * la de antes, o ninguna. Un enlace caducado o ya usado no trae sesión, sino un error, que lee
 * takeSignInErrorFromUrl().
 */
export function sessionFromUrlReady(): Promise<void> {
  getSupabase()
  return sessionFromUrl?.catch(() => undefined) ?? Promise.resolve()
}

/** Lee la sesión del enlace del email de la URL y la quita de ella, sin añadir un paso al historial. */
function takeSessionTokensFromUrl(): { access_token: string; refresh_token: string } | null {
  const params = new URLSearchParams(window.location.hash.slice(1))
  const accessToken = params.get('access_token')
  const refreshToken = params.get('refresh_token')
  if (!accessToken || !refreshToken) return null
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
  return { access_token: accessToken, refresh_token: refreshToken }
}
