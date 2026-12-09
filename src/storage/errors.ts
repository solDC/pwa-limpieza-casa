import { AppError, type ErrorCode } from '../domain/errors'

// Los fallos de la base de datos, como códigos de la app (`AppError`): la pantalla pone el
// texto en el idioma elegido.

/**
 * US-47 · Los fallos de una sesión caducada: el token ya no vale (PGRST301 y PGRST303, de
 * PostgREST) o la petición llega sin sesión y la base de datos no deja tocar el hogar (42501,
 * de las reglas RLS y de las funciones). Desde la app no hay otra forma de llegar a un 42501:
 * solo se ven y se marcan las tareas del propio hogar.
 */
const SESSION_EXPIRED_CODES = new Set(['PGRST301', 'PGRST303', '42501'])

function sessionExpired(error: { code?: string }): boolean {
  return error.code !== undefined && SESSION_EXPIRED_CODES.has(error.code)
}

/** Los fallos de la base de datos que tienen su propio aviso, por su código de PostgreSQL. */
export type ErrorsByCode = Partial<Record<'22023' | '23505' | '23514', () => AppError>>

/**
 * Al guardar: si la base de datos ha fallado, lanza el aviso de su código (`known`) o, si no
 * tiene uno, el general de esa operación (`fallback`). Con la sesión caducada, `sessionExpired`.
 * Qué significa cada código lo dice cada función.
 */
export function throwOnError(error: { code?: string } | null, known: ErrorsByCode, fallback: ErrorCode): void {
  if (!error) return
  if (sessionExpired(error)) throw new AppError('sessionExpired')
  const make = known[error.code as keyof ErrorsByCode]
  throw make ? make() : new AppError(fallback)
}

/**
 * Al leer: si la base de datos ha fallado, lanza el fallo general de lo que se leía
 * (`fallback`, como `tasksLoad`) o, con la sesión caducada, `sessionExpiredLoad`: volver a
 * intentarlo no serviría, hay que volver a entrar.
 */
export function throwOnLoadError(error: { code?: string } | null, fallback: ErrorCode): void {
  if (!error) return
  throw new AppError(sessionExpired(error) ? 'sessionExpiredLoad' : fallback)
}
