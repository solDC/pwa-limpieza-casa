// Los fallos al leer o guardar, como códigos: la pantalla pone el texto en el idioma
// elegido (US-52). TypeScript puro.

export type ErrorCode =
  // Entrar
  | 'emailRateLimit'
  | 'emailNetwork'
  | 'emailFailed'
  | 'codeServer'
  | 'codeNetwork'
  | 'codeRateLimit'
  | 'codeWrong'
  | 'linkExpired'
  | 'linkFailed'
  // Cerrar sesión
  | 'signOutNetwork'
  | 'signOutFailed'
  // Hogar y tareas
  | 'householdLoad'
  | 'tasksLoad'
  | 'alreadyDone'
  | 'deviceDate'
  // US-47: la base de datos rechaza el día porque acaba de cambiar (la lista era de ayer).
  | 'dayChanged'
  // Lo mismo en un formulario del menú (saltar, mover, cambiar fecha o frecuencia…).
  | 'dayChangedForm'
  // US-47: la sesión ha caducado; hay que volver a entrar.
  | 'sessionExpired'
  // Lo mismo al cargar el hogar, la lista o el histórico: volver a intentarlo no serviría.
  | 'sessionExpiredLoad'
  | 'saveFailed'
  | 'taskSaveFailed'
  // US-33 y US-54: el hogar ya tiene otra tarea con ese nombre (guardada en otro dispositivo).
  | 'duplicateTaskName'
  // US-51: las partes de la tarea han cambiado en otro dispositivo.
  | 'staleParts'
  // US-53: la tarea ha cambiado en otro dispositivo y ya no se le puede cambiar así la
  // frecuencia (cancelada, puntual ya hecha, ya tiene esa frecuencia…).
  | 'staleTask'
  // US-31: el histórico.
  | 'historyLoad'

/** Un fallo con su código, para que la pantalla lo explique en el idioma elegido. */
export class AppError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode) {
    super(code)
    this.name = 'AppError'
    this.code = code
  }
}

/**
 * El código de un fallo cualquiera. Si no es de los conocidos (algo inesperado), el de
 * `fallback`: el fallo general de lo que se estaba haciendo.
 */
export function errorCode(error: unknown, fallback: ErrorCode): ErrorCode {
  return error instanceof AppError ? error.code : fallback
}

/**
 * US-47 · Si la base de datos rechaza el día al guardar: si el día de la lista (`shownToday`)
 * ya no es el de ahora en Madrid (`nowToday`), es que acaba de cambiar el día (por ejemplo,
 * el viernes justo a medianoche); si es el mismo, la fecha del dispositivo va mal.
 */
export function dateErrorCode(shownToday: string, nowToday: string): 'dayChanged' | 'deviceDate' {
  return shownToday === nowToday ? 'deviceDate' : 'dayChanged'
}

/**
 * El código de un fallo al guardar un formulario: como `errorCode()`, pero si la base de datos
 * rechaza el día, `dateErrorCode()` dice si va mal la fecha del dispositivo o acaba de cambiar
 * el día (`dayChangedForm`).
 */
export function saveErrorCode(error: unknown, fallback: ErrorCode, shownToday: string, nowToday: string): ErrorCode {
  const code = errorCode(error, fallback)
  if (code !== 'deviceDate') return code
  return dateErrorCode(shownToday, nowToday) === 'dayChanged' ? 'dayChangedForm' : 'deviceDate'
}
