-- US-53 · Cambiar la frecuencia con la vuelta a medias: la vuelta sigue, con sus partes hechas
--
-- Hasta ahora (…_change_task_frequency.sql), si la vuelta en curso estaba a medias, la
-- frecuencia nueva empezaba después de ella, con todas las partes por hacer. Al probarlo, Sol
-- decidió lo contrario: las partes hechas no se pierden. Con la vuelta a medias, la frecuencia
-- nueva empieza con esa misma vuelta, y sus partes hechas pasan a ella:
-- - A una de fin de semana (semanal o cada 15 días): la vuelta de este finde (el sábado de esta
--   semana, de sábado a viernes), si todas sus partes se hicieron desde ese sábado. En las de
--   cada 15 días, si se elige ese finde como el primero; si se elige uno posterior, es como
--   moverla (US-42): las partes se quedan en la vuelta de antes.
-- - A una de cada N días: la vuelta de ahora, que empieza cuando toca (la última vez más N
--   días, u hoy), y desde que se termine se cuentan los N días.
-- - A una puntual: su vuelta, sin fecha.
-- Si no se puede (las partes se hicieron antes de este finde, o este finde ya se hizo), como
-- antes: la vuelta nueva empieza después, y las partes se quedan en la de antes.
--
-- Para saber cuál es la vuelta en curso, la función recibe ahora la que muestra la app
-- (round_starts_on), como set_task_parts (US-51). Sin ella, la busca como antes.
--
-- La función de …_change_task_frequency.sql aún no está en producción (la US-53 no se ha
-- fusionado), así que se puede sustituir por la nueva con un argumento más.

drop function public.change_task_frequency(uuid, text, integer, date, date);

-- Los argumentos, los errores y lo que pone son los de …_change_task_frequency.sql, más:
-- - round_starts_on: el día en que empieza la vuelta que muestra la app (opcional; en una
--   puntual, se ignora: su vuelta no tiene fecha).
-- - Con la vuelta a medias, pasa sus partes hechas a la vuelta nueva cuando se puede (ver
--   arriba), y lo dice en lo que devuelve: { frequency_changed_on, next_due_on, carried,
--   round_starts_on, last_completed_on } (la vuelta a la que han pasado, vacía en una puntual,
--   y el último día en que se hizo, con cualquier frecuencia).
-- - El primer finde de una de cada 15 días puede ser el de esta semana (de sábado a viernes),
--   aunque hoy sea entre semana: es el de la vuelta de ahora.
create function public.change_task_frequency(
  target_task_id uuid,
  task_frequency text,
  task_interval_days integer default null,
  task_biweekly_start_on date default null,
  task_due_on date default null,
  round_starts_on date default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.tasks;
  today date := (now() at time zone 'Europe/Madrid')::date;
  since date := (now() at time zone 'Europe/Madrid')::date;
  -- El sábado de esta semana (de sábado a viernes): el de la vuelta de fin de semana de ahora.
  week_start date;
  -- La vuelta en curso: cuándo empieza, cuántas partes tiene hechas y el día de la primera.
  round_start date;
  half_done_count integer;
  first_done date;
  -- La vuelta a la que pasan las partes hechas, si pasan.
  carried boolean := false;
  carry_start date;
  carry_due date;
  last_done date;
  next_due date;
begin
  -- El mismo cerrojo que al marcar una parte: mientras se cambia, nadie marca partes.
  perform pg_advisory_xact_lock(hashtextextended(target_task_id::text, 0));

  select * into target
  from public.tasks
  where id = target_task_id and public.is_household_member(household_id)
  for update;

  if not found then
    raise exception using errcode = '42501', message = 'No existe esa tarea en tu hogar.';
  end if;

  if target.cancelled_on is not null then
    raise exception using errcode = '22023', message = 'No se puede cambiar una tarea cancelada.';
  end if;

  -- Una puntual ya hecha ya no está en la lista: no hay nada que cambiar.
  if target.frequency = 'one_off' and exists (
    select 1 from public.task_rounds r where r.task_id = target_task_id and r.starts_on is null
  ) then
    raise exception using errcode = '22023', message = 'Esa puntual ya está hecha.';
  end if;

  -- Una vuelta de puntual no tiene fecha (starts_on vacío): si la tarea ya tiene partes hechas
  -- como puntual, al volver a puntual la vuelta nueva se quedaría con ellas.
  if task_frequency = 'one_off' and target.frequency <> 'one_off' and exists (
    select 1 from public.task_part_completions c where c.task_id = target_task_id and c.starts_on is null
  ) then
    raise exception using errcode = '22023', message = 'Ya tiene partes hechas como puntual.';
  end if;

  if task_frequency is null or task_frequency not in ('weekend_weekly', 'weekend_biweekly', 'interval', 'one_off') then
    raise exception using errcode = '22023', message = 'Esa frecuencia no existe.';
  end if;

  if (task_frequency = 'interval') <> (task_interval_days is not null)
    or (task_frequency = 'weekend_biweekly') <> (task_biweekly_start_on is not null)
    or (task_frequency <> 'one_off' and task_due_on is not null) then
    raise exception using errcode = '22023', message = 'Falta lo que pide la frecuencia, o sobra algo.';
  end if;

  if task_biweekly_start_on is not null and extract(isodow from task_biweekly_start_on) <> 6 then
    raise exception using errcode = '22023', message = 'El finde empieza en sábado.';
  end if;

  perform public.check_due_on_not_past(task_due_on);

  if task_frequency = target.frequency
    and task_interval_days is not distinct from target.interval_days
    and task_biweekly_start_on is not distinct from target.biweekly_start_on then
    -- (La fecha de una puntual se cambia con set_task_due_on, US-38.)
    raise exception using errcode = '22023', message = 'La tarea ya tiene esa frecuencia.';
  end if;

  -- La vuelta en curso: la que muestra la app (en una puntual, la suya, sin fecha) o, si no la
  -- dice (la versión anterior de la app), la última con partes hechas sin terminar.
  if target.frequency = 'one_off' then
    round_start := null;
  elsif round_starts_on is not null then
    round_start := round_starts_on;
  else
    select max(c.starts_on) into round_start
    from public.task_part_completions c
    where c.task_id = target_task_id
      and c.starts_on is not null
      and (c.due_by is null or c.due_by >= today)
      and not exists (
        select 1 from public.task_rounds r
        where r.task_id = c.task_id and r.starts_on = c.starts_on
      );
  end if;

  -- Está a medias si tiene partes hechas, sin terminar y con el plazo sin acabar.
  select count(*), min(c.completed_on) into half_done_count, first_done
  from public.task_part_completions c
  where c.task_id = target_task_id
    and c.starts_on is not distinct from round_start
    and (c.due_by is null or c.due_by >= today)
    and not exists (
      select 1 from public.task_rounds r
      where r.task_id = c.task_id and r.starts_on is not distinct from round_start
    );

  week_start := today - ((extract(isodow from today)::integer + 1) % 7);

  if half_done_count > 0 then
    if task_frequency in ('weekend_weekly', 'weekend_biweekly') then
      -- La vuelta de este finde, si todas sus partes se hicieron desde su sábado, la tarea ya
      -- existía ese finde, este finde no se ha hecho ya (sería la vuelta siguiente), ninguna de
      -- sus partes está ya hecha en la vuelta de este finde (de un cambio anterior) y, en las de
      -- cada 15 días, se ha elegido este finde como el primero.
      if first_done >= week_start
        and target.created_on <= week_start + 1
        and not exists (
          select 1 from public.task_rounds r
          where r.task_id = target_task_id
            and (r.completed_on between week_start and week_start + 6 or r.starts_on = week_start)
        )
        and not exists (
          select 1
          from public.task_part_completions c
          join public.task_part_completions other
            on other.part_id = c.part_id and other.starts_on = week_start
          where c.task_id = target_task_id
            and c.starts_on is not distinct from round_start
            and other.starts_on is distinct from round_start
        )
        and (task_frequency = 'weekend_weekly' or task_biweekly_start_on = week_start) then
        carried := true;
        carry_start := week_start;
        carry_due := week_start + 6;
        since := greatest(week_start, target.created_on);
      else
        -- Si no, como antes: dos días después de su sábado (el lunes), así que el primer finde
        -- es el siguiente.
        since := greatest(since, round_start + 2);
      end if;
    elsif task_frequency = 'interval' then
      -- La vuelta empieza cuando toca: la última vez más N días, u hoy si ya ha pasado.
      select max(completed_on) into last_done from public.task_rounds where task_id = target_task_id;
      carry_start := greatest(coalesce(last_done + task_interval_days, since), since);
      -- Si alguna de sus partes ya está hecha en una vuelta que empieza ese día, no se puede.
      if exists (
        select 1
        from public.task_part_completions c
        join public.task_part_completions other
          on other.part_id = c.part_id and other.starts_on = carry_start
        where c.task_id = target_task_id
          and c.starts_on is not distinct from round_start
          and other.starts_on is distinct from round_start
      ) then
        since := greatest(since, round_start + 1);
      else
        carried := true;
      end if;
    else
      -- A puntual: su vuelta, sin fecha (ya se ha comprobado que no tiene partes hechas así).
      carried := true;
      carry_start := null;
    end if;
  end if;

  -- El primer finde de una de cada 15 días: el de esta semana (de sábado a viernes: el de la
  -- vuelta de ahora, aunque hoy sea entre semana) o uno posterior.
  if task_biweekly_start_on is not null and task_biweekly_start_on < week_start then
    raise exception using errcode = '23514', message = 'Elige el finde actual o uno posterior.';
  end if;

  -- La última vez que se hizo (en una puntual, la app no la tiene: solo cuenta la hecha como
  -- puntual). En las de cada N días, si la próxima vez ya ha pasado, toca hoy.
  select max(completed_on) into last_done from public.task_rounds where task_id = target_task_id;
  if task_frequency = 'interval' then
    if last_done is not null and last_done + task_interval_days < today then
      next_due := today;
    end if;
  end if;

  insert into public.task_frequency_periods (
    household_id, task_id, frequency, interval_days, biweekly_start_on, weekly_start_on, starts_on, ends_on
  )
  values (
    target.household_id,
    target_task_id,
    target.frequency,
    target.interval_days,
    target.biweekly_start_on,
    target.weekly_start_on,
    coalesce(target.frequency_changed_on, target.created_on),
    greatest(today, coalesce(target.frequency_changed_on, target.created_on))
  );

  -- Las partes hechas pasan a la vuelta nueva. En el histórico, la vuelta sale una vez, con la
  -- frecuencia nueva.
  if carried then
    update public.task_part_completions c
    set starts_on = carry_start, due_by = carry_due
    where c.task_id = target_task_id
      and c.starts_on is not distinct from round_start
      and (c.due_by is null or c.due_by >= today)
      and not exists (
        select 1 from public.task_rounds r
        where r.task_id = c.task_id and r.starts_on is not distinct from round_start
      );
  end if;

  update public.tasks
  set frequency = task_frequency,
    interval_days = task_interval_days,
    biweekly_start_on = task_biweekly_start_on,
    weekly_start_on = null,
    due_on = task_due_on,
    next_due_on = next_due,
    frequency_changed_on = since
  where id = target_task_id;

  return jsonb_build_object(
    'frequency_changed_on', since,
    'next_due_on', next_due,
    'carried', carried,
    'round_starts_on', carry_start,
    'last_completed_on', last_done
  );
end;
$$;

-- Solo la app con sesión (comprueba ella misma que la tarea es del hogar del usuario).
revoke execute on function public.change_task_frequency(uuid, text, integer, date, date, date) from public, anon;
grant execute on function public.change_task_frequency(uuid, text, integer, date, date, date) to authenticated;
