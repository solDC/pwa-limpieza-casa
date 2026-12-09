import { describe, expect, it } from 'vitest'
import { AppError, dateErrorCode, errorCode, saveErrorCode } from '../../../src/domain/errors'

// Los fallos al leer o guardar, como códigos (US-52).

describe('errorCode: qué fallo se muestra', () => {
  it('un fallo conocido, el suyo; uno inesperado, el general de lo que se estaba haciendo', () => {
    expect(errorCode(new AppError('alreadyDone'), 'saveFailed')).toBe('alreadyDone')
    expect(errorCode(new Error('algo raro'), 'householdLoad')).toBe('householdLoad')
    expect(errorCode(undefined, 'emailFailed')).toBe('emailFailed')
  })
})

// US-47 · La base de datos rechaza el día: ¿ha cambiado el día o va mal la fecha del dispositivo?
describe('dateErrorCode: si la base de datos rechaza el día', () => {
  it('si el día de la lista ya no es el de ahora, ha cambiado el día', () => {
    // El viernes justo a medianoche: la lista era del viernes y ahora es sábado.
    expect(dateErrorCode('2026-12-04', '2026-12-05')).toBe('dayChanged')
  })

  it('si es el mismo día, va mal la fecha del dispositivo', () => {
    expect(dateErrorCode('2026-12-05', '2026-12-05')).toBe('deviceDate')
  })

  it('también al cambiar de mes y de año, y en la noche del cambio de hora', () => {
    expect(dateErrorCode('2026-12-31', '2027-01-01')).toBe('dayChanged')
    expect(dateErrorCode('2026-02-28', '2026-03-01')).toBe('dayChanged')
    expect(dateErrorCode('2026-10-24', '2026-10-25')).toBe('dayChanged')
    expect(dateErrorCode('2026-10-25', '2026-10-25')).toBe('deviceDate')
  })
})

describe('saveErrorCode: el fallo al guardar un formulario', () => {
  it('si la base de datos rechaza el día y acaba de cambiar, dice que ha cambiado el día', () => {
    expect(saveErrorCode(new AppError('deviceDate'), 'saveFailed', '2026-12-31', '2027-01-01')).toBe('dayChangedForm')
  })

  it('si rechaza el día y no ha cambiado, que va mal la fecha del dispositivo', () => {
    expect(saveErrorCode(new AppError('deviceDate'), 'saveFailed', '2026-12-04', '2026-12-04')).toBe('deviceDate')
  })

  it('los demás fallos, como errorCode()', () => {
    expect(saveErrorCode(new AppError('staleTask'), 'saveFailed', '2026-12-04', '2026-12-05')).toBe('staleTask')
    expect(saveErrorCode(new Error('algo raro'), 'taskSaveFailed', '2026-12-04', '2026-12-04')).toBe('taskSaveFailed')
  })
})
