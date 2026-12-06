import { AppError, type ErrorCode } from '../domain/errors'
import type { Round } from '../domain/frequency'
import { MAX_PARTS, type NewTask } from '../domain/new-task'
import type { PartsChange } from '../domain/edit-parts'
import type { TaskRename } from '../domain/rename-task'
import type { Frequency, LocalDate, Task } from '../domain/task'
import { getSupabase } from './supabase-client'

// Tareas del hogar (US-27 y US-33) y sus vueltas terminadas (US-30).
// Las reglas RLS hacen que cada usuario solo vea y apunte las de su hogar.

type CompletionRow = { part_id: string; starts_on: string | null; completed_on: string }

type TaskRow = {
  id: string
  household_id: string
  name: string
  default_key: string | null
  frequency: 'weekend_weekly' | 'weekend_biweekly' | 'interval' | 'one_off'
  interval_days: number | null
  biweekly_start_on: string | null
  // Solo en las semanales: el sábado desde el que tocan, si se han movido (US-42).
  weekly_start_on: string | null
  // Solo en las puntuales, y opcional (US-38).
  due_on: string | null
  // Solo en las de cada N días: el día elegido para la próxima vez, si se ha cambiado (US-41).
  next_due_on: string | null
  created_on: string
  // Desde qué día cuenta la frecuencia, si se ha cambiado (US-53).
  frequency_changed_on: string | null
  cancelled_on: string | null
  task_parts: { id: string; name: string; default_key: string | null; weight: number; position: number }[]
  // Solo la última vuelta terminada.
  task_rounds: { completed_on: string; starts_on: string | null }[]
  // Las últimas partes hechas: como mucho, tantas como partes puede tener una tarea.
  task_part_completions: CompletionRow[]
  /** Las partes hechas como puntual (US-53), aunque no estén entre las más recientes. */
  one_off_completions: CompletionRow[]
}

/**
 * Tareas no canceladas del hogar, en orden y con sus partes. Con `includeCancelled`, también
 * las canceladas (US-32): el histórico sigue mostrando sus vueltas.
 */
export async function listTasks({ includeCancelled = false }: { includeCancelled?: boolean } = {}): Promise<Task[]> {
  let query = getSupabase()
    .from('tasks')
    .select(
      'id, household_id, name, default_key, frequency, interval_days, biweekly_start_on, weekly_start_on, due_on, next_due_on, created_on, frequency_changed_on, cancelled_on, task_parts (id, name, default_key, weight, position), task_rounds (completed_on, starts_on), task_part_completions (part_id, starts_on, completed_on), one_off_completions:task_part_completions (part_id, starts_on, completed_on)',
    )
  if (!includeCancelled) query = query.is('cancelled_on', null)
  const { data, error } = await query
    // Las partes quitadas (archivadas, US-51) ya no son de la tarea.
    .is('task_parts.archived_on', null)
    .order('position')
    .order('position', { referencedTable: 'task_parts' })
    .order('completed_on', { referencedTable: 'task_rounds', ascending: false })
    .limit(1, { referencedTable: 'task_rounds' })
    // Las partes hechas de la vuelta en curso son siempre las más recientes de la tarea. Puede
    // haber más que partes, si se han quitado algunas ya hechas en la vuelta (US-51): con el
    // doble de margen se ven siempre las de las partes que quedan.
    .order('created_at', { referencedTable: 'task_part_completions', ascending: false })
    .limit(MAX_PARTS * 2, { referencedTable: 'task_part_completions' })
    // US-53 · También las hechas como puntual (su vuelta sin fecha), aunque sean antiguas: con
    // ellas, la tarea no puede volver a ser puntual, y el formulario tiene que saberlo.
    .is('one_off_completions.starts_on', null)
    .limit(MAX_PARTS, { referencedTable: 'one_off_completions' })
  if (error) throw new AppError('tasksLoad')
  return (data as TaskRow[]).map(toTask)
}

/** La tarea ya estaba marcada como hecha (por ejemplo, desde otro dispositivo). */
export class AlreadyDoneError extends AppError {
  constructor() {
    super('alreadyDone')
    this.name = 'AlreadyDoneError'
  }
}

/**
 * Marca como hecha la vuelta de una tarea (US-30). La base de datos apunta el día:
 * hoy en Madrid. Devuelve ese día.
 * Si ya estaba hecha, lanza `AlreadyDoneError`, para que la pantalla se ponga al día.
 */
export async function completeTask(task: Task, round: Round): Promise<LocalDate> {
  const { data, error } = await getSupabase()
    .from('task_rounds')
    .insert({
      household_id: task.householdId,
      task_id: task.id,
      starts_on: round.startsOn,
      due_by: round.dueBy,
    })
    .select('completed_on')
    .single()
  // Códigos de error de PostgreSQL de las reglas de task_rounds.
  // 23505: ya hay una vuelta igual, o una del mismo día.
  // 23514: la vuelta no incluye el día de hoy, porque la fecha del dispositivo va mal.
  // 22023: la tarea se ha cancelado en otro dispositivo (US-32): hay que volver a cargar la lista.
  throwOnError(error, { '23505': alreadyDone, '23514': deviceDate, '22023': staleTask }, 'saveFailed')
  return (data as { completed_on: string }).completed_on
}

/**
 * US-46 · Marca como hecha la vuelta de una tarea un día anterior (o hoy), `doneOn`; en una
 * tarea con partes, también las que faltan. La base de datos comprueba que el día vale (ver
 * `earliestDoneOn()`). Devuelve ese día. La app la usa solo en las tareas sin partes; con
 * partes, `completePartsOn()` (US-59).
 */
export async function completeTaskOn(task: Task, round: Round, doneOn: LocalDate): Promise<LocalDate> {
  const { data, error } = await getSupabase().rpc('complete_task_on', {
    target_task_id: task.id,
    round_starts_on: round.startsOn,
    round_due_by: round.dueBy,
    done_on: doneOn,
  })
  // 23505: la vuelta ya está hecha, o hay otra hecha ese día (en otro dispositivo).
  // 23514: un día futuro, porque la fecha del dispositivo va mal, o fuera de su vuelta.
  // 22023: la tarea se ha cancelado, o el día ya no vale porque ha cambiado en otro
  // dispositivo (se ha hecho una parte, por ejemplo): hay que volver a cargar la lista.
  throwOnError(error, { '23505': alreadyDone, '23514': deviceDate, '22023': staleTask }, 'saveFailed')
  return data as LocalDate
}

/**
 * US-59 · Marca como hechas esas partes en la vuelta de una tarea un día anterior (o hoy),
 * `doneOn`. Si con ellas se terminan todas, la base de datos apunta la vuelta como terminada
 * el día de la última parte hecha. Comprueba que el día vale (ver `earliestPartDoneOn()`).
 * Devuelve ese día.
 */
export async function completePartsOn(task: Task, round: Round, partIds: string[], doneOn: LocalDate): Promise<LocalDate> {
  const { data, error } = await getSupabase().rpc('complete_parts_on', {
    target_task_id: task.id,
    round_starts_on: round.startsOn,
    round_due_by: round.dueBy,
    part_ids: partIds,
    done_on: doneOn,
  })
  // Los mismos códigos que en `completeTaskOn`: 23505, alguna parte o la vuelta ya está hecha
  // (en otro dispositivo); 23514, un día futuro (la fecha del dispositivo va mal) o fuera de
  // su vuelta; 22023, la tarea se ha cancelado, el día ya no vale o alguna parte se ha quitado
  // en otro dispositivo: hay que volver a cargar la lista.
  throwOnError(error, { '23505': alreadyDone, '23514': deviceDate, '22023': staleTask }, 'saveFailed')
  return data as LocalDate
}

/**
 * Marca como hechas esas partes en la vuelta de una tarea (US-39), todas o ninguna. La base
 * de datos apunta el día (hoy en Madrid) y el peso de cada parte y, si ya están todas, la
 * vuelta como terminada. Devuelve ese día.
 * Si alguna ya estaba hecha, lanza `AlreadyDoneError`, para que la pantalla se ponga al día.
 */
export async function completeParts(task: Task, round: Round, partIds: string[]): Promise<LocalDate> {
  const { data, error } = await getSupabase()
    .from('task_part_completions')
    .insert(
      partIds.map((partId) => ({
        household_id: task.householdId,
        task_id: task.id,
        part_id: partId,
        starts_on: round.startsOn,
        due_by: round.dueBy,
      })),
    )
    .select('completed_on')
  // Los mismos códigos que en `completeTask`: 23505, la parte ya estaba hecha en esta vuelta
  // (o la tarea ya se ha terminado hoy); 23514, la fecha del dispositivo va mal; 22023, la
  // tarea se ha cancelado en otro dispositivo (US-32).
  throwOnError(error, { '23505': alreadyDone, '23514': deviceDate, '22023': staleTask }, 'saveFailed')
  if (!data?.length) throw new AppError('saveFailed')
  return (data as { completed_on: string }[])[0].completed_on
}

/**
 * US-49 · Salta la vuelta de una tarea (la de `round`, que ya toca o va con retraso): se apunta
 * hoy como vuelta saltada, y la tarea pasa a la siguiente, como si se hubiera hecho. Devuelve
 * ese día (hoy en Madrid), que pone la base de datos.
 */
export async function skipRound(task: Task, round: Round): Promise<LocalDate> {
  const { data, error } = await getSupabase().rpc('skip_round', {
    target_task_id: task.id,
    round_starts_on: round.startsOn,
    round_due_by: round.dueBy,
  })
  // 22023: la tarea se ha cancelado, o la vuelta ya no es la que toca (ha cambiado en otro
  // dispositivo): hay que volver a cargar la lista. 23505: ya está hecha o saltada, o ya hay
  // otra vuelta de hoy. 23514: la fecha del dispositivo va mal.
  throwOnError(error, { '22023': staleTask, '23505': alreadyDone, '23514': deviceDate }, 'saveFailed')
  return data as LocalDate
}

/**
 * US-43 · Deshace la última vuelta completada de una tarea (la que empieza `startsOn`; `null`
 * en una puntual), con las partes marcadas el día en que se terminó. 22023: ya no es la última,
 * o la tarea se ha cancelado (en otro dispositivo): hay que volver a cargar. 23505: es una
 * puntual y ya hay otra tarea en la lista con su nombre.
 */
export async function undoRound(taskId: string, startsOn: LocalDate | null): Promise<void> {
  const { error } = await getSupabase().rpc('undo_round', { target_task_id: taskId, round_starts_on: startsOn })
  throwOnError(error, { '22023': staleTask, '23505': duplicateTaskName }, 'saveFailed')
}

/**
 * US-32 · Cancela una tarea: deja de salir en «Qué toca», sin borrarse (su histórico sigue).
 * 22023: ya estaba cancelada (en otro dispositivo): hay que volver a cargar la lista.
 */
export async function cancelTask(taskId: string): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_task', { target_task_id: taskId })
  throwOnError(error, { '22023': staleTask }, 'saveFailed')
}

/**
 * US-32 · Deshace la cancelación de una tarea: vuelve a salir en «Qué toca», como estaba.
 * 22023: ya no estaba cancelada (en otro dispositivo); 23505: ya hay otra tarea con su nombre.
 */
export async function restoreTask(taskId: string): Promise<void> {
  const { error } = await getSupabase().rpc('restore_task', { target_task_id: taskId })
  throwOnError(error, { '22023': staleTask, '23505': duplicateTaskName }, 'saveFailed')
}

/**
 * US-44 · Deshace una parte hecha en la vuelta que se muestra (abierta: sin terminar y con
 * plazo). 22023: ya no está hecha en una vuelta abierta (se ha cambiado en otro dispositivo):
 * hay que volver a cargar la lista.
 */
export async function undoPartCompletion(taskId: string, round: Round, partId: string): Promise<void> {
  const { error } = await getSupabase().rpc('undo_part_completion', {
    target_task_id: taskId,
    target_part_id: partId,
    round_starts_on: round.startsOn,
  })
  throwOnError(error, { '22023': staleParts }, 'saveFailed')
}

/**
 * Añade una tarea al hogar (US-33), con sus partes, de una vez: si falla, no se guarda
 * nada. La base de datos pone el día de creación (hoy en Madrid) y la pone al final.
 */
export async function createTask(householdId: string, task: NewTask): Promise<void> {
  const { frequency } = task
  const { error } = await getSupabase().rpc('create_task', {
    target_household_id: householdId,
    task_name: task.name,
    task_frequency: toFrequencyColumn(frequency),
    task_interval_days: frequency.kind === 'interval' ? frequency.days : null,
    task_biweekly_start_on: frequency.kind === 'weekendBiweekly' ? frequency.startOn : null,
    part_names: task.parts.map((part) => part.name),
    part_weights: task.parts.map((part) => part.weight),
    // El día en que toca: la fecha de una puntual (US-38) o la primera vez de una de cada N
    // días (US-50). Es el mismo argumento.
    task_due_on: dueOnOf(frequency),
  })
  // 23514 con fecha: ya ha pasado para la base de datos (hoy en Madrid), porque la fecha del
  // dispositivo va mal (US-38 y US-50). Sin fecha, 23514 es otra regla de la tabla (el
  // formulario ya la comprueba): un fallo general, no uno de la fecha.
  // 23505: ya hay otra tarea con ese nombre (US-54). El formulario ya lo comprueba con la
  // lista; llega aquí si se ha añadido en otro dispositivo.
  const hasDueOn = dueOnOf(frequency) !== null
  throwOnError(
    error,
    { '23505': duplicateTaskName, ...(hasDueOn ? { '23514': deviceDate } : {}) },
    'taskSaveFailed',
  )
}

/**
 * US-54 · Cambia el nombre de una tarea (`rename.name`, si no es `null`) y el de algunas de
 * sus partes. Lo renombrado deja de traducirse: la base de datos le quita la clave.
 * Si alguna parte ya no es de la tarea (se ha quitado en otro dispositivo), lanza
 * `StalePartsError`, para que la pantalla se ponga al día.
 */
export async function renameTask(taskId: string, rename: TaskRename): Promise<void> {
  const { error } = await getSupabase().rpc('rename_task', {
    target_task_id: taskId,
    new_name: rename.name,
    part_ids: rename.parts.map((part) => part.id),
    part_names: rename.parts.map((part) => part.name),
  })
  // 23505: ya hay otra tarea con ese nombre (añadida o renombrada en otro dispositivo).
  // 22023: alguna parte ya no es de la tarea (se ha quitado en otro dispositivo, US-51), o
  // la tarea se ha cancelado: hay que volver a cargarla.
  throwOnError(error, { '23505': duplicateTaskName, '22023': staleParts }, 'saveFailed')
}

/**
 * US-53 · La base de datos no deja cambiar así la frecuencia, aunque el formulario lo dejaba: la
 * tarea ha cambiado en otro dispositivo (cancelada, puntual ya hecha, ya tiene esa frecuencia o
 * ya no puede volver a puntual). Hay que volver a cargar la lista. (22023 también es una
 * frecuencia que no existe o a la que le falta algo, pero eso ya lo impide el formulario.)
 */
export class StaleTaskError extends AppError {
  constructor() {
    super('staleTask')
    this.name = 'StaleTaskError'
  }
}

/** Las partes de la tarea han cambiado en otro dispositivo (US-51): hay que volver a cargarla. */
export class StalePartsError extends AppError {
  constructor() {
    super('staleParts')
    this.name = 'StalePartsError'
  }
}

/**
 * US-51 · Cambia las partes de una tarea de una vez: los pesos de las que siguen, las nuevas
 * al final y las demás se quitan (se archivan). `round` es la vuelta que se muestra: si con
 * el cambio ya están hechas todas las que quedan, la base de datos la da por terminada.
 * `shownPartIds` son las partes que se veían en el formulario: si ya no son las de la tarea
 * (se han cambiado en otro dispositivo), no se guarda nada y lanza `StalePartsError`.
 * Devuelve los ids de las partes nuevas, en su orden, y el día en que se ha terminado la
 * vuelta (`null` si no).
 */
export async function setTaskParts(
  taskId: string,
  shownPartIds: string[],
  round: Round,
  change: PartsChange,
): Promise<{ newPartIds: string[]; completedOn: LocalDate | null }> {
  const { data, error } = await getSupabase().rpc('set_task_parts', {
    target_task_id: taskId,
    shown_part_ids: shownPartIds,
    kept_part_ids: change.kept.map((part) => part.id),
    kept_weights: change.kept.map((part) => part.weight),
    // El nombre nuevo de las renombradas; las demás, vacío (no cambia y se sigue traduciendo).
    kept_names: change.kept.map((part) => part.name),
    new_part_names: change.added.map((part) => part.name),
    new_part_weights: change.added.map((part) => part.weight),
    round_starts_on: round.startsOn,
    round_due_by: round.dueBy,
  })
  // Los códigos de set_task_parts: 22023, las partes ya no son las que se veían (se han
  // cambiado en otro dispositivo); 23505, la tarea ya se ha terminado hoy (en otro dispositivo);
  // 23514, al terminar la vuelta, la fecha del dispositivo no es la de la vuelta (los pesos
  // que no suman 100 también lo dan, pero el formulario ya lo comprueba).
  throwOnError(error, { '22023': staleParts, '23505': alreadyDone, '23514': deviceDate }, 'saveFailed')
  if (!data) throw new AppError('saveFailed')
  const result = data as { new_part_ids: string[]; completed_on: string | null }
  return { newPartIds: result.new_part_ids, completedOn: result.completed_on }
}

/**
 * US-38 · Pone la fecha de una tarea puntual, la cambia o, con `null`, la quita.
 * Si ya estaba hecha (por ejemplo, desde otro dispositivo), lanza `AlreadyDoneError`, para
 * que la pantalla se ponga al día.
 */
export async function setTaskDueOn(taskId: string, dueOn: LocalDate | null): Promise<void> {
  const { error } = await getSupabase().rpc('set_task_due_on', {
    target_task_id: taskId,
    new_due_on: dueOn,
  })
  // Los códigos de set_task_due_on: 23505, ya está hecha; 23514, la fecha ya ha pasado
  // para la base de datos (hoy en Madrid), porque la fecha del dispositivo va mal.
  // 22023: la tarea se ha cancelado o ya no es de esa frecuencia (en otro dispositivo).
  throwOnError(error, { '23505': alreadyDone, '23514': deviceDate, '22023': staleTask }, 'saveFailed')
}

/**
 * US-41 · Cambia el día en que toca la próxima vez una tarea de cada N días. Al terminar la
 * vuelta, la base de datos lo olvida y la siguiente se cuenta desde el día en que se hizo.
 * Si ya se ha hecho hoy en otro dispositivo y se elige hoy, lanza `AlreadyDoneError`, para
 * que la pantalla se ponga al día.
 */
export async function setTaskNextDueOn(taskId: string, nextDueOn: LocalDate): Promise<void> {
  const { error } = await getSupabase().rpc('set_task_next_due_on', {
    target_task_id: taskId,
    new_next_due_on: nextDueOn,
  })
  // Los códigos de set_task_next_due_on: 23505, ya se ha hecho hoy (en otro dispositivo,
  // porque el formulario no deja elegir hoy si se ha hecho en este) y se ha elegido hoy;
  // 23514, el día ya ha pasado para la base de datos (hoy en Madrid), porque la fecha del
  // dispositivo va mal.
  // 22023: la tarea se ha cancelado o ya no es de esa frecuencia (en otro dispositivo).
  throwOnError(error, { '23505': alreadyDone, '23514': deviceDate, '22023': staleTask }, 'saveFailed')
}

/**
 * US-42 · Mueve una tarea de fin de semana al finde que empieza ese sábado. En las semanales
 * solo se mueve la vuelta; en las de cada 15 días, todo el calendario.
 */
export async function moveWeekendTask(taskId: string, saturday: LocalDate): Promise<void> {
  const { error } = await getSupabase().rpc('move_weekend_task', {
    target_task_id: taskId,
    new_saturday: saturday,
  })
  // 23514: el finde ya ha pasado para la base de datos (hoy en Madrid), porque la fecha del
  // dispositivo va mal.
  // 22023: la tarea se ha cancelado o ya no es de fin de semana (en otro dispositivo).
  throwOnError(error, { '23514': deviceDate, '22023': staleTask }, 'saveFailed')
}

/**
 * US-53 · Cambia la frecuencia de una tarea, con la vuelta que se muestra (`round`). La base
 * de datos pone desde qué día cuenta y, en las de cada N días, si toca hoy (`nextDueOn`). Si
 * la vuelta estaba a medias, sus partes hechas pasan a la vuelta nueva cuando se puede
 * (`carriedTo`: el día en que empieza, `null` en una puntual); si no, se quedan en la de
 * antes (`carriedTo` sin definir). Y el último día en que se hizo, con cualquier frecuencia.
 * Lo devuelve para poner la tarea al día sin volver a cargarla.
 */
export async function changeTaskFrequency(
  taskId: string,
  frequency: Frequency,
  round: Round,
): Promise<{
  frequencySince: LocalDate
  nextDueOn: LocalDate | null
  lastCompletedOn: LocalDate | null
  carriedTo?: LocalDate | null
}> {
  const { data, error } = await getSupabase().rpc('change_task_frequency', {
    target_task_id: taskId,
    task_frequency: toFrequencyColumn(frequency),
    task_interval_days: frequency.kind === 'interval' ? frequency.days : null,
    task_biweekly_start_on: frequency.kind === 'weekendBiweekly' ? frequency.startOn : null,
    task_due_on: frequency.kind === 'oneOff' ? frequency.dueOn : null,
    round_starts_on: round.startsOn,
  })
  // 23514 con fecha (el primer finde o la de una puntual): ya ha pasado para la base de datos
  // (hoy en Madrid), porque la fecha del dispositivo va mal. Lo demás lo comprueba el formulario.
  // 22023: la tarea ha cambiado en otro dispositivo y ya no se le puede cambiar así.
  const hasDate = frequency.kind === 'weekendBiweekly' || (frequency.kind === 'oneOff' && frequency.dueOn !== null)
  throwOnError(error, { '22023': staleTask, ...(hasDate ? { '23514': deviceDate } : {}) }, 'saveFailed')
  if (!data) throw new AppError('saveFailed')
  const saved = data as {
    frequency_changed_on: string
    next_due_on: string | null
    carried: boolean
    round_starts_on: string | null
    last_completed_on: string | null
  }
  return {
    frequencySince: saved.frequency_changed_on,
    nextDueOn: saved.next_due_on,
    lastCompletedOn: saved.last_completed_on,
    ...(saved.carried ? { carriedTo: saved.round_starts_on } : {}),
  }
}

/** El día en que toca al crear la tarea, si se ha elegido (`null` si no). */
function dueOnOf(frequency: Frequency): LocalDate | null {
  if (frequency.kind === 'oneOff') return frequency.dueOn
  if (frequency.kind === 'interval') return frequency.nextDueOn
  return null
}

function toFrequencyColumn(frequency: Frequency): TaskRow['frequency'] {
  switch (frequency.kind) {
    case 'weekendWeekly':
      return 'weekend_weekly'
    case 'weekendBiweekly':
      return 'weekend_biweekly'
    case 'interval':
      return 'interval'
    case 'oneOff':
      return 'one_off'
  }
}

/**
 * El día en que se terminó la última vuelta. En una puntual, solo si se hizo como puntual (su
 * vuelta no tiene fecha): si antes tenía otra frecuencia (US-53), las vueltas de aquella no la
 * dan por hecha.
 */
function lastCompletedOn(row: TaskRow): LocalDate | null {
  const last = row.task_rounds[0]
  if (!last) return null
  return row.frequency === 'one_off' && last.starts_on !== null ? null : last.completed_on
}

/** Las partes hechas recientes y las hechas como puntual, sin repetir ninguna. */
function partCompletionsOf(row: TaskRow): Task['partCompletions'] {
  const recent = row.task_part_completions
  const seen = new Set(recent.map((completion) => `${completion.part_id}|${completion.starts_on}`))
  const oneOff = row.one_off_completions.filter((completion) => !seen.has(`${completion.part_id}|${completion.starts_on}`))
  return [...recent, ...oneOff].map((completion) => ({
    partId: completion.part_id,
    startsOn: completion.starts_on,
    completedOn: completion.completed_on,
  }))
}

function toTask(row: TaskRow): Task {
  return {
    id: row.id,
    householdId: row.household_id,
    name: row.name,
    defaultKey: row.default_key,
    frequency: toFrequency(row),
    parts: row.task_parts.map((part) => ({
      id: part.id,
      name: part.name,
      defaultKey: part.default_key,
      weight: part.weight,
    })),
    createdOn: row.created_on,
    frequencySince: row.frequency_changed_on ?? row.created_on,
    cancelledOn: row.cancelled_on,
    lastCompletedOn: lastCompletedOn(row),
    lastRoundOn: row.task_rounds[0]?.completed_on ?? null,
    partCompletions: partCompletionsOf(row),
  }
}

/**
 * Las columnas de la frecuencia, en `tasks` y en `task_frequency_periods` (US-53; esta no tiene
 * la fecha de la puntual ni el día elegido para la próxima vez, que no le hacen falta).
 */
export type FrequencyColumns = Pick<TaskRow, 'frequency' | 'interval_days' | 'biweekly_start_on' | 'weekly_start_on'> &
  Partial<Pick<TaskRow, 'due_on' | 'next_due_on'>>

export function toFrequency(row: FrequencyColumns): Frequency {
  switch (row.frequency) {
    case 'weekend_weekly':
      return { kind: 'weekendWeekly', startOn: row.weekly_start_on }
    case 'weekend_biweekly':
      return { kind: 'weekendBiweekly', startOn: required(row.biweekly_start_on, row) }
    case 'interval':
      return { kind: 'interval', days: required(row.interval_days, row), nextDueOn: row.next_due_on ?? null }
    case 'one_off':
      return { kind: 'oneOff', dueOn: row.due_on ?? null }
  }
}

// Programación defensiva: las reglas (check) de la tabla tasks impiden que falte este dato,
// así que no debería pasar nunca. Si pasara, mejor avisar que inventarse una frecuencia (la
// pantalla dice que no se ha podido cargar, con su propio aviso).
function required<T>(value: T | null, row: FrequencyColumns): T {
  if (value === null) {
    throw new Error(`Una frecuencia «${row.frequency}» está incompleta en la base de datos.`)
  }
  return value
}

/**
 * US-47 · Los fallos de una sesión caducada: el token ya no vale (PGRST301 y PGRST303, de
 * PostgREST) o la petición llega sin sesión y la base de datos no deja tocar el hogar (42501,
 * de las reglas RLS y de las funciones). Desde la app no hay otra forma de llegar a un 42501:
 * solo se ven y se marcan las tareas del propio hogar.
 */
const SESSION_EXPIRED_CODES = new Set(['PGRST301', 'PGRST303', '42501'])

/** Los fallos de la base de datos que tienen su propio aviso, por su código de PostgreSQL. */
type ErrorsByCode = Partial<Record<'22023' | '23505' | '23514', () => AppError>>

/**
 * Si la base de datos ha fallado, lanza el aviso de su código (`known`) o, si no tiene uno, el
 * general de esa operación (`fallback`). Qué significa cada código lo dice cada función.
 */
function throwOnError(error: { code?: string } | null, known: ErrorsByCode, fallback: ErrorCode): void {
  if (!error) return
  if (error.code && SESSION_EXPIRED_CODES.has(error.code)) throw new AppError('sessionExpired')
  const make = known[error.code as keyof ErrorsByCode]
  throw make ? make() : new AppError(fallback)
}

const alreadyDone = () => new AlreadyDoneError()
const deviceDate = () => new AppError('deviceDate')
const duplicateTaskName = () => new AppError('duplicateTaskName')
const staleParts = () => new StalePartsError()
const staleTask = () => new StaleTaskError()
