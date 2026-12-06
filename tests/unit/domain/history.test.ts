import { describe, expect, it } from 'vitest'
import { addDays } from '../../../src/domain/dates'
import {
  describeHistoryDay,
  describeRoundDue,
  describeOutcome,
  describeWeekendDays,
  hasOlderHistory,
  historyDays,
  historyPage,
  type HistoryPart,
  type HistoryTask,
  type PartPeriod,
  withinUndoDays,
} from '../../../src/domain/history'

// US-31 · Histórico de cada vuelta (#40).
// Noviembre de 2026: el sábado 14, el viernes 20, el sábado 21, el lunes 23.

const weekly: HistoryTask = {
  id: 'weekly',
  name: 'Superficies',
  defaultKey: 'surfaces',
  frequency: { kind: 'weekendWeekly', startOn: null },
  createdOn: '2026-11-01',
  frequencySince: '2026-11-01',
  lastCompletedOn: null,
  cancelledOn: null,
}
const interval: HistoryTask = {
  id: 'interval',
  name: 'Cristales',
  defaultKey: null,
  frequency: { kind: 'interval', days: 3, nextDueOn: null },
  createdOn: '2026-11-01',
  frequencySince: '2026-11-01',
  lastCompletedOn: null,
  cancelledOn: null,
}
const oneOff: HistoryTask = {
  id: 'one-off',
  name: 'Horno',
  defaultKey: null,
  frequency: { kind: 'oneOff', dueOn: null },
  createdOn: '2026-11-01',
  frequencySince: '2026-11-01',
  lastCompletedOn: null,
  cancelledOn: null,
}
const today = '2026-11-23'
// Sin el detalle de cada vuelta (US-58), que se prueba aparte.
const days = (tasks: HistoryTask[], rounds = [] as Parameters<typeof historyDays>[1], parts = [] as Parameters<typeof historyDays>[2]) =>
  historyDays(tasks, rounds, parts, '2026-10-27', today, today).map((day) => ({
    ...day,
    entries: day.entries.map(({ detail: _detail, ...entry }) => entry),
  }))

describe('qué sale en el histórico', () => {
  it('una vuelta completada, el día en que se hizo (también las de cada N días y las puntuales)', () => {
    const result = days(
      [weekly, interval, oneOff],
      [
        { taskId: 'weekly', startsOn: '2026-11-21', dueBy: null, dueOn: null, completedOn: '2026-11-22' },
        { taskId: 'interval', startsOn: '2026-11-20', dueBy: null, dueOn: null, completedOn: '2026-11-22' },
        { taskId: 'one-off', startsOn: null, dueBy: null, dueOn: null, completedOn: '2026-11-23' },
      ],
    )
    expect(result.slice(0, 2)).toEqual([
      { day: '2026-11-23', entries: [{ task: oneOff, outcome: { status: 'completed' } }] },
      {
        day: '2026-11-22',
        entries: [
          { task: weekly, outcome: { status: 'completed' } },
          { task: interval, outcome: { status: 'completed' } },
        ],
      },
    ])
  })

  it('una vuelta de fin de semana a medias, el viernes de su plazo, con la suma de los pesos guardados', () => {
    const result = days(
      [weekly],
      [
        { taskId: 'weekly', startsOn: '2026-11-07', dueBy: null, dueOn: null, completedOn: '2026-11-07' },
        { taskId: 'weekly', startsOn: '2026-11-21', dueBy: null, dueOn: null, completedOn: '2026-11-21' },
      ],
      [
        { taskId: 'weekly', partId: 'part-6', startsOn: '2026-11-14', dueBy: '2026-11-20', weight: 40, removedOn: null, completedOn: '2026-11-14' },
        { taskId: 'weekly', partId: 'part-7', startsOn: '2026-11-14', dueBy: '2026-11-20', weight: 25, removedOn: null, completedOn: '2026-11-14' },
      ],
    )
    expect(result.find((day) => day.day === '2026-11-20')).toEqual({
      day: '2026-11-20',
      entries: [{ task: weekly, outcome: { status: 'partial', percent: 65, weekend: '2026-11-14' } }],
    })
  })

  it('una parte hecha y quitada en esa misma vuelta ya no cuenta, como en la lista', () => {
    const result = days(
      [weekly],
      [],
      [
        { taskId: 'weekly', partId: 'part-8', startsOn: '2026-11-14', dueBy: '2026-11-20', weight: 40, removedOn: '2026-11-15', completedOn: '2026-11-14' },
        { taskId: 'weekly', partId: 'part-9', startsOn: '2026-11-14', dueBy: '2026-11-20', weight: 30, removedOn: null, completedOn: '2026-11-14' },
        // Quitada después de la vuelta: en esa vuelta sí cuenta.
        { taskId: 'weekly', partId: 'part-10', startsOn: '2026-11-07', dueBy: '2026-11-13', weight: 20, removedOn: '2026-11-15', completedOn: '2026-11-07' },
      ],
    )
    expect(result.find((day) => day.day === '2026-11-20')?.entries[0].outcome).toEqual({
      status: 'partial',
      percent: 30,
      weekend: '2026-11-14',
    })
    expect(result.find((day) => day.day === '2026-11-13')?.entries[0].outcome).toEqual({
      status: 'partial',
      percent: 20,
      weekend: '2026-11-07',
    })
  })

  it('si se quitaron todas las partes hechas de la vuelta, sale como no completada', () => {
    const parts = [{ taskId: 'weekly', partId: 'part-11', startsOn: '2026-11-14', dueBy: '2026-11-20', weight: 40, removedOn: '2026-11-15', completedOn: '2026-11-14' }]
    expect(days([weekly], [], parts)[0]).toEqual({
      day: '2026-11-20',
      entries: [{ task: weekly, outcome: { status: 'notCompleted', weekend: '2026-11-14' } }],
    })
  })

  it('una vuelta de fin de semana sin nada hecho sale como no completada, el viernes de su plazo', () => {
    const result = days([weekly])
    // Desde la primera vuelta de la tarea (creada el domingo 1: la del sábado 31 de octubre).
    expect(result).toEqual([
      { day: '2026-11-20', entries: [{ task: weekly, outcome: { status: 'notCompleted', weekend: '2026-11-14' } }] },
      { day: '2026-11-13', entries: [{ task: weekly, outcome: { status: 'notCompleted', weekend: '2026-11-07' } }] },
      { day: '2026-11-06', entries: [{ task: weekly, outcome: { status: 'notCompleted', weekend: '2026-10-31' } }] },
    ])
  })

  it('la vuelta en curso no sale, aunque vaya con retraso: sigue en la lista hasta el viernes', () => {
    const friday = historyDays([weekly], [], [], '2026-10-27', '2026-11-20', '2026-11-20')
    expect(friday.map((day) => day.day)).toEqual(['2026-11-13', '2026-11-06'])
    const parts = [{ taskId: 'weekly', partId: 'part-12', startsOn: '2026-11-14', dueBy: '2026-11-20', weight: 50, removedOn: null, completedOn: '2026-11-14' }]
    expect(historyDays([weekly], [], parts, '2026-10-27', '2026-11-20', '2026-11-20')[0].day).toBe('2026-11-13')
  })

  it('las de cada N días y las puntuales a medias no salen: no tienen plazo, siguen en la lista', () => {
    const result = days(
      [interval, oneOff],
      [],
      [
        { taskId: 'interval', partId: 'part-13', startsOn: '2026-11-01', dueBy: null, weight: 50, removedOn: null, completedOn: '2026-11-01' },
        { taskId: 'one-off', partId: 'part-14', startsOn: null, dueBy: null, weight: 50, removedOn: null, completedOn: '2026-11-01' },
      ],
    )
    expect(result).toEqual([])
  })

  it('no hay vueltas anteriores a la tarea (US-48)', () => {
    // Creada en domingo: su primera vuelta es la de ese finde; en lunes, la del siguiente.
    const created = { ...weekly, createdOn: '2026-11-15', frequencySince: '2026-11-15' }
    expect(days([created])).toEqual([
      { day: '2026-11-20', entries: [{ task: created, outcome: { status: 'notCompleted', weekend: '2026-11-14' } }] },
    ])
    expect(days([{ ...weekly, createdOn: '2026-11-16', frequencySince: '2026-11-16' }])).toEqual([])
  })

  it('las de cada 15 días, solo los findes que tocan', () => {
    const biweekly: HistoryTask = {
      ...weekly,
      id: 'biweekly',
      frequency: { kind: 'weekendBiweekly', startOn: '2026-10-31' },
    }
    expect(days([biweekly]).map((day) => day.day)).toEqual(['2026-11-20', '2026-11-06'])
  })

  it('una semanal movida a otro finde (US-42): las no completadas, solo desde ese finde', () => {
    const moved: HistoryTask = { ...weekly, frequency: { kind: 'weekendWeekly', startOn: '2026-11-14' } }
    expect(days([moved]).map((day) => day.day)).toEqual(['2026-11-20'])
  })

  it('las vueltas a medias salen siempre, también las de antes de mover la tarea', () => {
    const moved: HistoryTask = { ...weekly, frequency: { kind: 'weekendWeekly', startOn: '2026-11-14' } }
    const parts = [{ taskId: 'weekly', partId: 'part-15', startsOn: '2026-11-07', dueBy: '2026-11-13', weight: 30, removedOn: null, completedOn: '2026-11-07' }]
    expect(days([moved], [], parts).map((day) => day.day)).toEqual(['2026-11-20', '2026-11-13'])
  })

  it('solo lo de los días que se piden: del primero al último, los dos incluidos', () => {
    const rounds = [
      { taskId: 'interval', startsOn: null, dueBy: null, dueOn: null, completedOn: '2026-11-10' },
      { taskId: 'interval', startsOn: null, dueBy: null, dueOn: null, completedOn: '2026-11-09' },
    ]
    const result = historyDays([interval], rounds, [], '2026-11-10', '2026-11-16', today)
    expect(result.map((day) => day.day)).toEqual(['2026-11-10'])
  })

  it('las tareas que no se pasan no salen', () => {
    const rounds = [{ taskId: 'cancelled', startsOn: null, dueBy: null, dueOn: null, completedOn: '2026-11-22' }]
    expect(days([interval], rounds)).toEqual([])
  })

  it('en un mismo día: primero las completadas, luego las parciales y luego las no completadas', () => {
    const other: HistoryTask = { ...weekly, id: 'other', name: 'Baño' }
    const third: HistoryTask = { ...interval, id: 'third', name: 'Juntas' }
    const result = days(
      [weekly, other, third],
      [{ taskId: 'third', startsOn: '2026-11-17', dueBy: null, dueOn: null, completedOn: '2026-11-20' }],
      [{ taskId: 'other', partId: 'part-20', startsOn: '2026-11-14', dueBy: '2026-11-20', weight: 50, removedOn: null, completedOn: '2026-11-14' }],
    )
    expect(result[0].entries.map((entry) => [entry.task.id, entry.outcome.status])).toEqual([
      ['third', 'completed'],
      ['other', 'partial'],
      ['weekly', 'notCompleted'],
    ])
  })
})

describe('US-43 · deshacer la última vuelta completada', () => {
  it('solo la última vuelta completada de cada tarea se puede deshacer, con su vuelta', () => {
    const done: HistoryTask = { ...interval, lastCompletedOn: '2026-11-22' }
    const oneOffDone: HistoryTask = { ...oneOff, lastCompletedOn: '2026-11-23' }
    const result = days(
      [done, oneOffDone],
      [
        { taskId: 'interval', startsOn: '2026-11-10', dueBy: null, dueOn: null, completedOn: '2026-11-12' },
        { taskId: 'interval', startsOn: '2026-11-20', dueBy: null, dueOn: null, completedOn: '2026-11-22' },
        { taskId: 'one-off', startsOn: null, dueBy: null, dueOn: null, completedOn: '2026-11-23' },
      ],
    )
    expect(result).toEqual([
      { day: '2026-11-23', entries: [{ task: oneOffDone, outcome: { status: 'completed' }, undo: { startsOn: null } }] },
      { day: '2026-11-22', entries: [{ task: done, outcome: { status: 'completed' }, undo: { startsOn: '2026-11-20' } }] },
      { day: '2026-11-12', entries: [{ task: done, outcome: { status: 'completed' } }] },
    ])
  })
})

// US-63 · «No la hice» y «Reactivar» en el menú del histórico, con plazo (#126). Hoy, el lunes 23.
describe('US-63 · qué se puede deshacer', () => {
  // Las completadas de ese día, sin las no completadas (de la otra tarea, de fin de semana).
  const undoOf = (result: ReturnType<typeof days>, day: string) =>
    result
      .find((entry) => entry.day === day)
      ?.entries.filter((entry) => entry.outcome.status === 'completed')
      .map((entry) => entry.undo)

  it('la última vuelta completada, solo si se hizo hace 7 días o menos', () => {
    const sevenDaysAgo: HistoryTask = { ...interval, lastCompletedOn: '2026-11-16' }
    const eightDaysAgo: HistoryTask = { ...weekly, lastCompletedOn: '2026-11-15' }
    const result = days(
      [sevenDaysAgo, eightDaysAgo],
      [
        { taskId: 'interval', startsOn: '2026-11-13', dueBy: null, dueOn: '2026-11-13', completedOn: '2026-11-16' },
        { taskId: 'weekly', startsOn: '2026-11-14', dueBy: '2026-11-20', dueOn: null, completedOn: '2026-11-15' },
      ],
    )
    expect(undoOf(result, '2026-11-16')).toEqual([{ startsOn: '2026-11-13' }])
    expect(undoOf(result, '2026-11-15')).toEqual([undefined])
  })

  it('con cualquier frecuencia: una de cada 15 días o una puntual de hace 8 días, tampoco', () => {
    const biweekly: HistoryTask = {
      ...weekly,
      id: 'biweekly',
      frequency: { kind: 'weekendBiweekly', startOn: '2026-11-14' },
      lastCompletedOn: '2026-11-15',
    }
    const oneOffDone: HistoryTask = { ...oneOff, lastCompletedOn: '2026-11-15' }
    const result = days(
      [biweekly, oneOffDone],
      [
        { taskId: 'biweekly', startsOn: '2026-11-14', dueBy: '2026-11-20', dueOn: null, completedOn: '2026-11-15' },
        { taskId: 'one-off', startsOn: null, dueBy: null, dueOn: null, completedOn: '2026-11-15' },
      ],
    )
    expect(undoOf(result, '2026-11-15')).toEqual([undefined, undefined])
  })

  it('una puntual, no si otra tarea de la lista tiene su nombre (sin distinguir mayúsculas ni espacios)', () => {
    const oneOffDone: HistoryTask = { ...oneOff, lastCompletedOn: '2026-11-20' }
    const sameName: HistoryTask = { ...interval, id: 'same-name', name: '  horno ' }
    const round = { taskId: 'one-off', startsOn: null, dueBy: null, dueOn: null, completedOn: '2026-11-20' }
    expect(undoOf(days([oneOffDone, sameName], [round]), '2026-11-20')).toEqual([undefined])
  })

  it('sí, si la otra con su nombre está cancelada o es una puntual ya hecha (no salen en la lista)', () => {
    const oneOffDone: HistoryTask = { ...oneOff, lastCompletedOn: '2026-11-20' }
    const cancelledSameName: HistoryTask = { ...interval, id: 'cancelled', name: 'Horno', cancelledOn: '2026-11-02' }
    const doneSameName: HistoryTask = { ...oneOff, id: 'old-one-off', lastCompletedOn: '2026-10-10' }
    const round = { taskId: 'one-off', startsOn: null, dueBy: null, dueOn: null, completedOn: '2026-11-20' }
    const result = days([oneOffDone, cancelledSameName, doneSameName], [round])
    expect(undoOf(result, '2026-11-20')).toEqual([{ startsOn: null }])
  })

  it('una tarea de la lista con el nombre de una que no es puntual no le quita «No la hice»', () => {
    const done: HistoryTask = { ...interval, lastCompletedOn: '2026-11-20' }
    const sameName: HistoryTask = { ...weekly, id: 'same-name', name: 'Cristales' }
    const round = { taskId: 'interval', startsOn: '2026-11-17', dueBy: null, dueOn: '2026-11-17', completedOn: '2026-11-20' }
    expect(undoOf(days([done, sameName], [round]), '2026-11-20')).toEqual([{ startsOn: '2026-11-17' }])
  })

  it('el plazo de 7 días, también entre meses y en un año bisiesto', () => {
    expect(withinUndoDays('2026-11-26', '2026-12-03')).toBe(true)
    expect(withinUndoDays('2026-11-25', '2026-12-03')).toBe(false)
    // 2028 es bisiesto: del 23 de febrero al 1 de marzo, 7 días.
    expect(withinUndoDays('2028-02-23', '2028-03-01')).toBe(true)
    expect(withinUndoDays('2028-02-22', '2028-03-01')).toBe(false)
    expect(withinUndoDays('2026-12-31', '2027-01-07')).toBe(true)
    expect(withinUndoDays('2026-12-30', '2027-01-07')).toBe(false)
  })

  it('la cancelación de una tarea se puede deshacer siempre, sin plazo', () => {
    const cancelled: HistoryTask = { ...interval, cancelledOn: '2026-10-28' }
    const result = days([cancelled])
    expect(result.find((entry) => entry.day === '2026-10-28')?.entries).toEqual([
      { task: cancelled, outcome: { status: 'cancelled' }, restore: true },
    ])
  })
})

describe('US-32 · las tareas canceladas', () => {
  it('siguen sus vueltas, hasta el día en que se cancelaron: después, ninguna no completada', () => {
    // Semanal creada el domingo 1 (su primer finde, el del 31 oct-1 nov, hecho) y cancelada el
    // martes 17: el finde del 7-8, sin hacer, sale el viernes 13; el del 14-15 aún tenía plazo al
    // cancelarla, y el del 21-22 ya no era suyo.
    const cancelled: HistoryTask = { ...weekly, cancelledOn: '2026-11-17' }
    const result = days([cancelled], [{ taskId: 'weekly', startsOn: '2026-10-31', dueBy: null, dueOn: null, completedOn: '2026-10-31' }])
    expect(result.map(({ day, entries }) => [day, entries[0].outcome.status])).toEqual([
      ['2026-11-17', 'cancelled'],
      ['2026-11-13', 'notCompleted'],
      ['2026-10-31', 'completed'],
    ])
  })
})

describe('US-43 · en una tarea cancelada', () => {
  it('su última vuelta completada no se puede deshacer (la cancelación sí)', () => {
    const cancelled: HistoryTask = { ...interval, lastCompletedOn: '2026-11-20', cancelledOn: '2026-11-22' }
    const result = days([cancelled], [{ taskId: 'interval', startsOn: '2026-11-18', dueBy: null, dueOn: null, completedOn: '2026-11-20' }])
    expect(result).toEqual([
      { day: '2026-11-22', entries: [{ task: cancelled, outcome: { status: 'cancelled' }, restore: true }] },
      { day: '2026-11-20', entries: [{ task: cancelled, outcome: { status: 'completed' } }] },
    ])
  })
})

describe('US-32 · el día en que se cancela una tarea', () => {
  it('sale como «Cancelada», y se puede deshacer', () => {
    const cancelled: HistoryTask = { ...interval, cancelledOn: '2026-11-22' }
    const result = days([cancelled, weekly], [{ taskId: 'weekly', startsOn: '2026-11-21', dueBy: null, dueOn: null, completedOn: '2026-11-22' }])
    expect(result[0]).toEqual({
      day: '2026-11-22',
      entries: [
        { task: weekly, outcome: { status: 'completed' } },
        { task: cancelled, outcome: { status: 'cancelled' }, restore: true },
      ],
    })
    expect(describeOutcome({ status: 'cancelled' }, 'es')).toBe('Cancelada')
    expect(describeOutcome({ status: 'cancelled' }, 'en')).toBe('Cancelled')
  })

  it('si se canceló fuera de los días que se piden, no sale', () => {
    const cancelled: HistoryTask = { ...interval, cancelledOn: '2026-10-01' }
    expect(days([cancelled])).toEqual([])
  })
})

describe('US-32 · las tareas canceladas, casos límite', () => {
  it('cancelada el viernes de plazo: esa vuelta aún tenía plazo, no sale como no completada', () => {
    const cancelled: HistoryTask = { ...weekly, cancelledOn: '2026-11-20' }
    const result = days([cancelled], [{ taskId: 'weekly', startsOn: '2026-10-31', dueBy: null, dueOn: null, completedOn: '2026-10-31' }])
    expect(result.map(({ day }) => day)).toEqual(['2026-11-20', '2026-11-13', '2026-10-31'])
  })

  it('la vuelta en curso a medias al cancelarla ya no sale como parcial al acabar su plazo: va en «Cancelada» (US-40)', () => {
    const cancelled: HistoryTask = { ...weekly, cancelledOn: '2026-11-15' }
    const result = days(
      [cancelled],
      [{ taskId: 'weekly', startsOn: '2026-10-31', dueBy: null, dueOn: null, completedOn: '2026-10-31' }],
      [{ taskId: 'weekly', partId: 'part-29', startsOn: '2026-11-14', dueBy: '2026-11-20', weight: 50, removedOn: null, completedOn: '2026-11-14' }],
    )
    expect(result.map(({ day, entries }) => [day, entries[0].outcome.status])).toEqual([
      ['2026-11-15', 'cancelled'],
      ['2026-11-13', 'notCompleted'],
      ['2026-10-31', 'completed'],
    ])
  })
})

// US-40 · Ver en el histórico las tareas canceladas (#58): la vuelta en curso se cierra con
// «Cancelada», el día en que se canceló, con su detalle (US-58). Hoy, el lunes 23.
describe('US-40 · la vuelta en curso de una tarea cancelada', () => {
  const part = (id: string, taskId: string, name: string, weight: number, position: number): HistoryPart => ({
    id,
    taskId,
    name,
    defaultKey: null,
    weight,
    position,
    createdOn: '2026-11-01',
    removedOn: null,
  })
  const surfaces = [part('kitchen', 'weekly', 'Cocina', 50, 1), part('living', 'weekly', 'Salón', 25, 2), part('bedroom', 'weekly', 'Dormitorio', 25, 3)]
  const windows = [part('glass', 'interval', 'Cristales', 60, 1), part('mirrors', 'interval', 'Espejos', 40, 2)]
  const cancelledDetail = (
    tasks: HistoryTask[],
    rounds: Parameters<typeof historyDays>[1] = [],
    done: Parameters<typeof historyDays>[2] = [],
  ) =>
    historyDays(tasks, rounds, done, '2026-10-27', today, today, [], { parts: [...surfaces, ...windows], periods: [] })
      .flatMap(({ day, entries }) => entries.map((entry) => ({ day, entry })))
      .filter(({ entry }) => entry.outcome.status === 'cancelled')
      .map(({ day, entry }) => ({ day, detail: entry.detail }))

  it('de fin de semana, a medias: «Cancelada» con su finde, su % y cada parte, hecha o no', () => {
    // Semanal, cancelada el domingo 15 con la cocina hecha el sábado 14.
    const cancelled: HistoryTask = {
      ...weekly,
      cancelledOn: '2026-11-15',
      partCompletions: [{ partId: 'kitchen', startsOn: '2026-11-14', completedOn: '2026-11-14' }],
    }
    expect(cancelledDetail([cancelled])).toEqual([
      {
        day: '2026-11-15',
        detail: {
          due: { kind: 'weekend', saturday: '2026-11-14' },
          doneOn: null,
          percent: 50,
          parts: [
            { id: 'kitchen', name: 'Cocina', defaultKey: null, weight: 50, done: true, doneOn: '2026-11-14' },
            { id: 'living', name: 'Salón', defaultKey: null, weight: 25, done: false, doneOn: null },
            { id: 'bedroom', name: 'Dormitorio', defaultKey: null, weight: 25, done: false, doneOn: null },
          ],
        },
      },
    ])
  })

  it('de fin de semana, empezada y sin nada hecho: «Cancelada» al 0 %', () => {
    const cancelled: HistoryTask = { ...weekly, cancelledOn: '2026-11-17', partCompletions: [] }
    const [{ detail }] = cancelledDetail([cancelled])
    expect(detail?.percent).toBe(0)
    expect(detail?.due).toEqual({ kind: 'weekend', saturday: '2026-11-14' })
    expect(detail?.parts.map((p) => p.done)).toEqual([false, false, false])
  })

  it('de cada N días, a medias: con la fecha en que tocaba y sus partes (antes no salían nunca)', () => {
    // Cada 3 días, hecha el lunes 16: tocaba el jueves 19. Cancelada el viernes 20 con los
    // cristales hechos.
    const cancelled: HistoryTask = {
      ...interval,
      lastCompletedOn: '2026-11-16',
      cancelledOn: '2026-11-20',
      partCompletions: [{ partId: 'glass', startsOn: '2026-11-19', completedOn: '2026-11-20' }],
    }
    const rounds = [{ taskId: 'interval', startsOn: '2026-11-13', dueBy: null, dueOn: '2026-11-13', completedOn: '2026-11-16' }]
    expect(cancelledDetail([cancelled], rounds)).toEqual([
      {
        day: '2026-11-20',
        detail: {
          due: { kind: 'date', day: '2026-11-19' },
          doneOn: null,
          percent: 60,
          parts: [
            { id: 'glass', name: 'Cristales', defaultKey: null, weight: 60, done: true, doneOn: '2026-11-20' },
            { id: 'mirrors', name: 'Espejos', defaultKey: null, weight: 40, done: false, doneOn: null },
          ],
        },
      },
    ])
  })

  it('de cada N días con el día elegido para la próxima vez (US-41): empieza a contar desde ese día', () => {
    // Tocaba el jueves 19, adelantada al miércoles 18: cancelada el 18, ya tocaba.
    const advanced: HistoryTask = {
      ...interval,
      frequency: { kind: 'interval', days: 3, nextDueOn: '2026-11-18' },
      lastCompletedOn: '2026-11-16',
      cancelledOn: '2026-11-18',
      partCompletions: [],
    }
    expect(cancelledDetail([advanced])[0]?.detail?.due).toEqual({ kind: 'date', day: '2026-11-18' })
    // Aplazada al sábado 21: cancelada el viernes 20, sin nada hecho, aún no tocaba.
    const postponed: HistoryTask = {
      ...advanced,
      frequency: { kind: 'interval', days: 3, nextDueOn: '2026-11-21' },
      cancelledOn: '2026-11-20',
    }
    expect(cancelledDetail([postponed])).toEqual([{ day: '2026-11-20', detail: undefined }])
  })

  it('una puntual sin partes: con su fecha, o «sin fecha» (siempre por hacer), y sin partes', () => {
    const dated: HistoryTask = { ...oneOff, frequency: { kind: 'oneOff', dueOn: '2026-11-20' }, cancelledOn: '2026-11-22', partCompletions: [] }
    expect(cancelledDetail([dated])).toEqual([
      { day: '2026-11-22', detail: { due: { kind: 'date', day: '2026-11-20' }, doneOn: null, percent: 0, parts: [] } },
    ])
    const undated: HistoryTask = { ...oneOff, cancelledOn: '2026-11-22', partCompletions: [] }
    expect(cancelledDetail([undated])[0]?.detail?.due).toEqual({ kind: 'none' })
  })

  it('una puntual con fecha futura y nada hecho: aún no tocaba, «Cancelada» sin detalle', () => {
    const future: HistoryTask = { ...oneOff, frequency: { kind: 'oneOff', dueOn: '2026-11-25' }, cancelledOn: '2026-11-22', partCompletions: [] }
    expect(cancelledDetail([future])).toEqual([{ day: '2026-11-22', detail: undefined }])
  })

  it('si la vuelta en curso aún no había empezado y no tenía nada hecho, «Cancelada» va sin detalle', () => {
    // Semanal hecha el sábado 21 y cancelada el domingo 22: la siguiente es la del finde 28-29.
    const cancelled: HistoryTask = { ...weekly, lastCompletedOn: '2026-11-21', cancelledOn: '2026-11-22', partCompletions: [] }
    const rounds = [{ taskId: 'weekly', startsOn: '2026-11-21', dueBy: '2026-11-27', dueOn: null, completedOn: '2026-11-21' }]
    expect(cancelledDetail([cancelled], rounds)).toEqual([{ day: '2026-11-22', detail: undefined }])
  })

  it('una de cada N días adelantada (con partes hechas antes de que tocara) sí lleva su detalle', () => {
    // Hecha el viernes 20: tocaba el lunes 23. El sábado 21 se hicieron los espejos, y se canceló.
    const cancelled: HistoryTask = {
      ...interval,
      lastCompletedOn: '2026-11-20',
      cancelledOn: '2026-11-21',
      partCompletions: [{ partId: 'mirrors', startsOn: '2026-11-23', completedOn: '2026-11-21' }],
    }
    const [{ detail }] = cancelledDetail([cancelled])
    expect(detail?.percent).toBe(40)
    expect(detail?.due).toEqual({ kind: 'date', day: '2026-11-23' })
  })
})

describe('US-53 · con la frecuencia cambiada', () => {
  it('las vueltas de antes del cambio salen con la frecuencia de antes; las de después, con la nueva', () => {
    // Semanal hasta el lunes 16, cuando pasó a cada 3 días.
    const changed: HistoryTask = { ...interval, id: 'weekly', frequencySince: '2026-11-16' }
    const periods = [
      {
        taskId: 'weekly',
        frequency: { kind: 'weekendWeekly', startOn: null } as const,
        startsOn: '2026-11-01',
        endsOn: '2026-11-16',
      },
    ]
    const result = historyDays([changed], [], [], '2026-10-27', today, today, periods)
    // El finde del 14-15 aún tenía plazo al cambiarla: no sale como no completado (se cambió a
    // propósito, como una vuelta movida, US-42).
    expect(result.map((day) => [day.day, day.entries[0].outcome.status])).toEqual([
      ['2026-11-13', 'notCompleted'],
      ['2026-11-06', 'notCompleted'],
    ])
  })

  it('un finde de la frecuencia de antes que también es de la nueva sale una sola vez', () => {
    // Semanal hasta el domingo 15, cuando pasó a cada 15 días desde ese mismo finde.
    const changed: HistoryTask = {
      ...weekly,
      frequency: { kind: 'weekendBiweekly', startOn: '2026-11-14' },
      frequencySince: '2026-11-15',
    }
    const periods = [
      { taskId: 'weekly', frequency: weekly.frequency, startsOn: '2026-11-01', endsOn: '2026-11-15' },
    ]
    const result = historyDays([changed], [], [], '2026-10-27', today, today, periods)
    expect(result.map((day) => day.day)).toEqual(['2026-11-20', '2026-11-13', '2026-11-06'])
    expect(result[0].entries).toHaveLength(1)
  })

  it('una vuelta que se hizo con la frecuencia de antes dentro de ese finde cuenta como hecha', () => {
    // Cada 3 días, hecha el sábado 14; el lunes 16 pasó a semanal desde ese día.
    const changed: HistoryTask = { ...weekly, frequencySince: '2026-11-14' }
    const rounds = [{ taskId: 'weekly', startsOn: '2026-11-11', dueBy: null, dueOn: null, completedOn: '2026-11-14' }]
    const result = historyDays([changed], rounds, [], '2026-11-10', today, today)
    expect(result.map((day) => [day.day, day.entries[0].outcome.status])).toEqual([['2026-11-14', 'completed']])
  })
})

describe('páginas de 4 semanas', () => {
  it('la primera, las últimas 4 semanas hasta hoy; «Ver más», las 4 anteriores', () => {
    expect(historyPage('2026-11-23', 0)).toEqual({ from: '2026-10-27', to: '2026-11-23' })
    expect(historyPage('2026-11-23', 1)).toEqual({ from: '2026-09-29', to: '2026-10-26' })
  })

  it('en un año bisiesto, el 29 de febrero cuenta', () => {
    expect(historyPage('2028-03-10', 0)).toEqual({ from: '2028-02-12', to: '2028-03-10' })
  })

  it('hay más si alguna tarea se creó antes de la página', () => {
    expect(hasOlderHistory([{ createdOn: '2026-10-26' }], '2026-10-27')).toBe(true)
    expect(hasOlderHistory([{ createdOn: '2026-10-27' }], '2026-10-27')).toBe(false)
  })
})

describe('textos', () => {
  it('el día: «Hoy», «Ayer» o la fecha larga', () => {
    expect(describeHistoryDay('2026-11-23', today, 'es')).toBe('Hoy')
    expect(describeHistoryDay('2026-11-22', today, 'es')).toBe('Ayer')
    expect(describeHistoryDay('2026-11-21', today, 'es')).toBe('Sábado 21 de noviembre')
    expect(describeHistoryDay('2026-11-23', today, 'en')).toBe('Today')
    expect(describeHistoryDay('2026-11-22', today, 'en')).toBe('Yesterday')
    expect(describeHistoryDay('2026-11-21', today, 'en')).toBe('Saturday 21 November')
  })

  it('ayer, también a fin de mes y de año', () => {
    expect(describeHistoryDay('2026-11-30', '2026-12-01', 'es')).toBe('Ayer')
    expect(describeHistoryDay('2026-12-31', '2027-01-01', 'es')).toBe('Ayer')
  })

  it('el estado', () => {
    expect(describeOutcome({ status: 'completed' }, 'es')).toBe('Completada')
    expect(describeOutcome({ status: 'partial', percent: 60, weekend: '2026-11-14' }, 'es')).toBe('Parcial')
    expect(describeOutcome({ status: 'notCompleted', weekend: '2026-11-14' }, 'es')).toBe('No completada')
    expect(describeOutcome({ status: 'completed' }, 'en')).toBe('Completed')
    expect(describeOutcome({ status: 'partial', percent: 60, weekend: '2026-11-14' }, 'en')).toBe('Partial')
    expect(describeOutcome({ status: 'notCompleted', weekend: '2026-11-14' }, 'en')).toBe('Not completed')
  })

  it('el finde, también entre dos meses', () => {
    expect(describeWeekendDays('2026-11-14', 'es')).toBe('Finde del 14-15 nov')
    expect(describeWeekendDays('2026-10-31', 'es')).toBe('Finde del 31 oct-1 nov')
    expect(describeWeekendDays('2026-11-14', 'en')).toBe('Weekend of 14-15 Nov')
    expect(describeWeekendDays('2027-01-30', 'en')).toBe('Weekend of 30-31 Jan')
  })
})

// US-58 · Detalle de cada vuelta en el histórico (#115).
describe('el detalle de cada vuelta', () => {
  // Superficies: Cocina 50, Salón 25, Dormitorio 25, desde el 1 de noviembre.
  const part = (id: string, name: string, weight: number, position: number, extra: Partial<HistoryPart> = {}): HistoryPart => ({
    id,
    taskId: 'weekly',
    name,
    defaultKey: null,
    weight,
    position,
    createdOn: '2026-11-01',
    removedOn: null,
    ...extra,
  })
  const kitchen = part('kitchen', 'Cocina', 50, 1)
  const living = part('living', 'Salón', 25, 2)
  const bedroom = part('bedroom', 'Dormitorio', 25, 3)
  const done = (partId: string, weight: number, startsOn = '2026-11-14', completedOn = addDays(startsOn, 1)) => ({
    taskId: 'weekly',
    partId,
    startsOn,
    dueBy: addDays(startsOn, 6),
    weight,
    removedOn: null,
    completedOn,
  })
  const detailOf = (
    tasks: HistoryTask[],
    rounds: Parameters<typeof historyDays>[1],
    doneParts: Parameters<typeof historyDays>[2],
    parts: HistoryPart[],
    periods: PartPeriod[] = [],
  ) =>
    historyDays(tasks, rounds, doneParts, '2026-10-27', today, today, [], { parts, periods }).map((day) => ({
      day: day.day,
      details: day.entries.map((entry) => entry.detail),
    }))

  it('una completada de fin de semana: su finde, el día en que se hizo y sus partes hechas, con su peso guardado', () => {
    const result = detailOf(
      [weekly],
      [{ taskId: 'weekly', startsOn: '2026-11-21', dueBy: '2026-11-27', dueOn: null, completedOn: '2026-11-22' }],
      [done('kitchen', 50, '2026-11-21'), done('living', 25, '2026-11-21'), done('bedroom', 25, '2026-11-21')],
      [bedroom, kitchen, living],
    )
    expect(result[0]).toEqual({
      day: '2026-11-22',
      details: [
        {
          due: { kind: 'weekend', saturday: '2026-11-21' },
          doneOn: '2026-11-22',
          percent: 100,
          parts: [
            { id: 'kitchen', name: 'Cocina', defaultKey: null, weight: 50, done: true, doneOn: '2026-11-22' },
            { id: 'living', name: 'Salón', defaultKey: null, weight: 25, done: true, doneOn: '2026-11-22' },
            { id: 'bedroom', name: 'Dormitorio', defaultKey: null, weight: 25, done: true, doneOn: '2026-11-22' },
          ],
        },
      ],
    })
  })

  it('US-59 · cada parte hecha, con el día en que se hizo, aunque sean días distintos', () => {
    const result = detailOf(
      [weekly],
      [{ taskId: 'weekly', startsOn: '2026-11-21', dueBy: '2026-11-27', dueOn: null, completedOn: '2026-11-23' }],
      [
        done('kitchen', 50, '2026-11-21', '2026-11-21'),
        done('living', 25, '2026-11-21', '2026-11-23'),
        done('bedroom', 25, '2026-11-21', '2026-11-22'),
      ],
      [kitchen, living, bedroom],
    )
    expect(result[0].details[0]?.parts.map((part) => [part.id, part.doneOn])).toEqual([
      ['kitchen', '2026-11-21'],
      ['living', '2026-11-23'],
      ['bedroom', '2026-11-22'],
    ])
  })

  it('US-59 · una completada sin partes guardadas (marcada entera antes de la US-39): hechas, sin día', () => {
    const result = detailOf(
      [weekly],
      [{ taskId: 'weekly', startsOn: '2026-11-21', dueBy: '2026-11-27', dueOn: null, completedOn: '2026-11-22' }],
      [],
      [kitchen, living, bedroom],
    )
    expect(result[0].details[0]?.parts.map((part) => [part.id, part.done, part.doneOn])).toEqual([
      ['kitchen', true, null],
      ['living', true, null],
      ['bedroom', true, null],
    ])
  })

  it('una de cada N días, para cuándo era; una puntual sin fecha, «sin fecha»; sin partes, ninguna', () => {
    const result = detailOf(
      [interval, oneOff],
      [
        { taskId: 'interval', startsOn: '2026-11-20', dueBy: null, dueOn: '2026-11-21', completedOn: '2026-11-22' },
        { taskId: 'one-off', startsOn: null, dueBy: null, dueOn: null, completedOn: '2026-11-23' },
      ],
      [],
      [],
    )
    expect(result).toEqual([
      { day: '2026-11-23', details: [{ due: { kind: 'none' }, doneOn: '2026-11-23', percent: 100, parts: [] }] },
      {
        day: '2026-11-22',
        details: [{ due: { kind: 'date', day: '2026-11-21' }, doneOn: '2026-11-22', percent: 100, parts: [] }],
      },
    ])
  })

  it('una parcial: cada parte con su peso y si se hizo, sin día en que se hizo', () => {
    const result = detailOf([weekly], [], [done('kitchen', 50)], [kitchen, living, bedroom])
    expect(result.find((day) => day.day === '2026-11-20')?.details).toEqual([
      {
        due: { kind: 'weekend', saturday: '2026-11-14' },
        doneOn: null,
        percent: 50,
        parts: [
          { id: 'kitchen', name: 'Cocina', defaultKey: null, weight: 50, done: true, doneOn: '2026-11-15' },
          { id: 'living', name: 'Salón', defaultKey: null, weight: 25, done: false, doneOn: null },
          { id: 'bedroom', name: 'Dormitorio', defaultKey: null, weight: 25, done: false, doneOn: null },
        ],
      },
    ])
  })

  it('una no completada: todas sus partes, sin hacer', () => {
    const result = detailOf([weekly], [], [], [kitchen, living])
    const detail = result.find((day) => day.day === '2026-11-20')?.details[0]
    expect(detail?.percent).toBe(0)
    expect(detail?.parts.map((p) => [p.name, p.done])).toEqual([
      ['Cocina', false],
      ['Salón', false],
    ])
  })

  it('con el nombre y el peso que tenían al acabar la vuelta, aunque se cambien después', () => {
    // El martes 24 (después del viernes 20) se renombró Cocina y se cambiaron los pesos; la
    // clave de las por defecto, también la de entonces.
    const periods: PartPeriod[] = [
      { partId: 'kitchen', name: 'Cocina', defaultKey: 'kitchen', weight: 50, endsOn: '2026-11-24' },
      { partId: 'living', name: 'Salón', defaultKey: null, weight: 25, endsOn: '2026-11-24' },
    ]
    const now = [part('kitchen', 'Cocina y despensa', 30, 1), part('living', 'Salón', 45, 2), bedroom]
    const result = detailOf([weekly], [], [done('bedroom', 25)], now, periods)
    expect(result.find((day) => day.day === '2026-11-20')?.details[0]?.parts).toEqual([
      { id: 'kitchen', name: 'Cocina', defaultKey: 'kitchen', weight: 50, done: false, doneOn: null },
      { id: 'living', name: 'Salón', defaultKey: null, weight: 25, done: false, doneOn: null },
      { id: 'bedroom', name: 'Dormitorio', defaultKey: null, weight: 25, done: true, doneOn: '2026-11-15' },
    ])
  })

  it('un cambio dentro de la vuelta sí cuenta: así se veía al acabar', () => {
    // Renombrada el miércoles 18, antes de que acabe el plazo (el viernes 20).
    const periods: PartPeriod[] = [{ partId: 'kitchen', name: 'Cocina', defaultKey: null, weight: 50, endsOn: '2026-11-18' }]
    const now = [part('kitchen', 'Cocina y despensa', 50, 1), living, bedroom]
    const result = detailOf([weekly], [], [], now, periods)
    expect(result.find((day) => day.day === '2026-11-20')?.details[0]?.parts[0]?.name).toBe('Cocina y despensa')
    // La vuelta anterior (plazo hasta el viernes 13), con el nombre de antes.
    expect(result.find((day) => day.day === '2026-11-13')?.details[0]?.parts[0]?.name).toBe('Cocina')
  })

  it('de varios cambios, lo que valía al acabar la vuelta', () => {
    const periods: PartPeriod[] = [
      { partId: 'kitchen', name: 'Cocina 2', defaultKey: null, weight: 50, endsOn: '2026-11-22' },
      { partId: 'kitchen', name: 'Cocina 1', defaultKey: null, weight: 50, endsOn: '2026-11-10' },
    ]
    const now = [part('kitchen', 'Cocina 3', 50, 1), living, bedroom]
    const result = detailOf([weekly], [], [], now, periods)
    expect(result.find((day) => day.day === '2026-11-20')?.details[0]?.parts[0]?.name).toBe('Cocina 2')
    expect(result.find((day) => day.day === '2026-11-06')?.details[0]?.parts[0]?.name).toBe('Cocina 1')
  })

  it('las partes añadidas después no salen; las quitadas después, sí; las quitadas en la vuelta, no', () => {
    const added = part('bath', 'Baño', 10, 4, { createdOn: '2026-11-21' })
    const removedLater = part('hall', 'Entrada', 10, 5, { removedOn: '2026-11-21' })
    const removedDuring = part('garage', 'Garaje', 10, 6, { removedOn: '2026-11-20' })
    const result = detailOf([weekly], [], [], [kitchen, added, removedLater, removedDuring])
    expect(result.find((day) => day.day === '2026-11-20')?.details[0]?.parts.map((p) => p.name)).toEqual([
      'Cocina',
      'Entrada',
    ])
  })

  it('una completada sin partes guardadas (marcada entera), con todas las de entonces como hechas', () => {
    const result = detailOf(
      [weekly],
      [{ taskId: 'weekly', startsOn: '2026-11-21', dueBy: '2026-11-27', dueOn: null, completedOn: '2026-11-21' }],
      [],
      [kitchen, living],
    )
    expect(result[0]?.details[0]?.parts.map((p) => [p.name, p.done])).toEqual([
      ['Cocina', true],
      ['Salón', true],
    ])
  })

  it('una completada en otro día (US-46) muestra también una parte hecha que se añadió después de ese día', () => {
    // El lunes 23 se añade la despensa y se marca la vuelta como hecha el domingo 22: la base
    // de datos apunta todas las partes, también la nueva.
    const pantry = part('pantry', 'Despensa', 10, 4, { createdOn: '2026-11-23' })
    const result = detailOf(
      [weekly],
      [{ taskId: 'weekly', startsOn: '2026-11-21', dueBy: '2026-11-27', dueOn: null, completedOn: '2026-11-22' }],
      [done('kitchen', 40, '2026-11-21'), done('living', 25, '2026-11-21'), done('bedroom', 25, '2026-11-21'), done('pantry', 10, '2026-11-21')],
      [kitchen, living, bedroom, pantry],
    )
    expect(result[0]?.details[0]?.parts.map((p) => [p.name, p.weight])).toEqual([
      ['Cocina', 40],
      ['Salón', 25],
      ['Dormitorio', 25],
      ['Despensa', 10],
    ])
  })

  it('la cancelación de una tarea lleva el detalle de la vuelta que se cerró (US-40)', () => {
    // Cada 3 días, nunca hecha: tocaba desde el día en que se creó.
    const cancelledTask: HistoryTask = { ...interval, cancelledOn: '2026-11-22' }
    expect(detailOf([cancelledTask], [], [], [])).toEqual([
      { day: '2026-11-22', details: [{ due: { kind: 'date', day: '2026-11-01' }, doneOn: null, percent: 0, parts: [] }] },
    ])
  })

  it('para cuándo era, en los dos idiomas', () => {
    expect(describeRoundDue({ kind: 'weekend', saturday: '2026-11-14' }, 'es')).toBe('Finde del 14-15 nov')
    expect(describeRoundDue({ kind: 'date', day: '2026-12-03' }, 'es')).toBe('jue 3 dic')
    expect(describeRoundDue({ kind: 'date', day: '2026-12-03' }, 'en')).toBe('Thu 3 Dec')
    expect(describeRoundDue({ kind: 'none' }, 'es')).toBe('Sin fecha')
    expect(describeRoundDue({ kind: 'none' }, 'en')).toBe('No date')
  })
})

// US-49 · Saltarse una vuelta (#72): la vuelta saltada sale como «Saltada». Hoy, el lunes 23.
describe('US-49 · las vueltas saltadas', () => {
  const surfaceParts: HistoryPart[] = [
    { id: 'kitchen', taskId: 'weekly', name: 'Cocina', defaultKey: null, weight: 50, position: 1, createdOn: '2026-11-01', removedOn: null },
    { id: 'living', taskId: 'weekly', name: 'Salón', defaultKey: null, weight: 50, position: 2, createdOn: '2026-11-01', removedOn: null },
  ]
  const withDetail = (tasks: HistoryTask[], rounds: Parameters<typeof historyDays>[1], parts: Parameters<typeof historyDays>[2] = []) =>
    historyDays(tasks, rounds, parts, '2026-10-27', today, today, [], { parts: surfaceParts, periods: [] })

  it('una de fin de semana saltada sale «Saltada» el día en que se saltó, con su finde, y se puede deshacer', () => {
    const skipped: HistoryTask = { ...weekly, lastCompletedOn: '2026-11-22' }
    const result = withDetail(
      [skipped],
      [{ taskId: 'weekly', startsOn: '2026-11-21', dueBy: '2026-11-27', dueOn: null, completedOn: '2026-11-22', skipped: true }],
    )
    expect(result[0]).toMatchObject({
      day: '2026-11-22',
      entries: [{ outcome: { status: 'skipped', weekend: '2026-11-21' }, undo: { startsOn: '2026-11-21' } }],
    })
    expect(result.some(({ entries }) => entries.some((entry) => entry.outcome.status === 'completed'))).toBe(false)
  })

  it('pasado su plazo, una saltada no sale como «No completada», ni como «Parcial» aunque tuviera partes hechas', () => {
    // El finde del 14-15, saltado el domingo 15; su plazo acabó el viernes 20.
    const round = { taskId: 'weekly', startsOn: '2026-11-14', dueBy: '2026-11-20', dueOn: null, completedOn: '2026-11-15', skipped: true }
    const kitchen = { taskId: 'weekly', partId: 'kitchen', startsOn: '2026-11-14', dueBy: '2026-11-20', weight: 50, removedOn: null, completedOn: '2026-11-14' }
    for (const parts of [[], [kitchen]]) {
      const result = withDetail([{ ...weekly, lastCompletedOn: '2026-11-15' }], [round], parts)
      const friday = result.find(({ day }) => day === '2026-11-20')
      expect(friday).toBeUndefined()
      expect(result.find(({ day }) => day === '2026-11-15')?.entries.map((entry) => entry.outcome.status)).toEqual(['skipped'])
    }
  })

  it('una de cada N días saltada, sin finde', () => {
    const skipped: HistoryTask = { ...interval, lastCompletedOn: '2026-11-20' }
    const result = withDetail(
      [skipped],
      [{ taskId: 'interval', startsOn: '2026-11-19', dueBy: null, dueOn: '2026-11-19', completedOn: '2026-11-20', skipped: true }],
    )
    expect(result[0]?.entries[0]?.outcome).toEqual({ status: 'skipped', weekend: null })
  })

  it('con partes hechas antes de saltarla: su detalle, con lo que se llevaba y sin «Hecha el»', () => {
    const skipped: HistoryTask = { ...weekly, lastCompletedOn: '2026-11-22' }
    const result = withDetail(
      [skipped],
      [{ taskId: 'weekly', startsOn: '2026-11-21', dueBy: '2026-11-27', dueOn: null, completedOn: '2026-11-22', skipped: true }],
      [{ taskId: 'weekly', partId: 'kitchen', startsOn: '2026-11-21', dueBy: '2026-11-27', weight: 50, removedOn: null, completedOn: '2026-11-21' }],
    )
    expect(result[0]?.entries[0]?.detail).toEqual({
      due: { kind: 'weekend', saturday: '2026-11-21' },
      doneOn: null,
      percent: 50,
      parts: [
        { id: 'kitchen', name: 'Cocina', defaultKey: null, weight: 50, done: true, doneOn: '2026-11-21' },
        { id: 'living', name: 'Salón', defaultKey: null, weight: 50, done: false, doneOn: null },
      ],
    })
  })

  it('«Saltada», en los dos idiomas', () => {
    expect(describeOutcome({ status: 'skipped', weekend: null }, 'es')).toBe('Saltada')
    expect(describeOutcome({ status: 'skipped', weekend: null }, 'en')).toBe('Skipped')
  })
})
