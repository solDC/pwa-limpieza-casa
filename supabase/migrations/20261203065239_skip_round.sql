-- US-49 · Saltarse una vuelta
--
-- Una vuelta se puede saltar a propósito («Saltar esta vez»), por ejemplo un finde que no se
-- está en casa: la tarea pasa a la vuelta siguiente, como si se hubiera hecho, y en el
-- histórico esa vuelta sale como «Saltada», no como «No completada».
--
-- Una vuelta saltada se guarda como una vuelta terminada más (task_rounds), con la columna
-- nueva skipped. Así funciona todo lo demás sin cambiarlo: la siguiente vuelta se cuenta desde
-- el día en que se salta (en las de cada N días), el día elegido para la próxima vez (US-41)
-- se vacía como al hacerla (clear_next_due_on_when_round_done), y el histórico ya no la cuenta
-- como no completada.
--
-- La salta la función skip_round, que comprueba el hogar, que la tarea no está cancelada ni
-- es puntual (una puntual se cancela, US-32) y que la vuelta ya toca o va con retraso. La app
-- no puede escribir skipped directamente (los permisos de insert de task_rounds son por
-- columna, sin ella).
--
-- Un salto se deshace con undo_round («No la salté» en el histórico, US-63): ahora, al
-- deshacer una vuelta saltada, no se borran las partes hechas antes de saltarla.
--
-- Compatible con la versión anterior de la app: la columna tiene valor por defecto, la
-- función es nueva y undo_round mantiene sus argumentos y permisos.

-- ---------------------------------------------------------------------------
-- Columna
-- ---------------------------------------------------------------------------

alter table public.task_rounds
  -- Si la vuelta se saltó a propósito (US-49) en lugar de hacerla.
  add column skipped boolean not null default false;

comment on column public.task_rounds.skipped is
  'US-49 · La vuelta se saltó a propósito («Saltada» en el histórico). La pone skip_round.';

-- ---------------------------------------------------------------------------
-- Saltar la vuelta
-- ---------------------------------------------------------------------------

-- Salta hoy (en Madrid) la vuelta que empieza `round_starts_on` y acaba `round_due_by` (vacío
-- en las de cada N días) de una tarea del hogar del usuario. Devuelve ese día.
-- Errores:
-- - 42501: la tarea no existe o es de otro hogar.
-- - 22023: la tarea está cancelada, es puntual o esa vuelta aún no toca (ha cambiado en otro
--   dispositivo), o la vuelta no tiene la forma de su frecuencia (con plazo las de fin de
--   semana, sin él las de cada N días; el sábado no se compara con su calendario, como al
--   marcarla).
-- - 23514: la vuelta de fin de semana no incluye hoy (la fecha del dispositivo va mal).
-- - 23505: esa vuelta ya está hecha o saltada, o ya hay otra vuelta de hoy.
create function public.skip_round(target_task_id uuid, round_starts_on date, round_due_by date)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Europe/Madrid')::date;
  target public.tasks;
  skipped_on date;
begin
  -- El mismo cerrojo que al marcar o deshacer.
  perform pg_advisory_xact_lock(hashtextextended(target_task_id::text, 0));

  select * into target from public.tasks t
  where t.id = target_task_id and public.is_household_member(t.household_id);
  if not found then
    raise exception using errcode = '42501', message = 'No existe esa tarea en tu hogar.';
  end if;

  if target.cancelled_on is not null then
    raise exception using errcode = '22023', message = 'Esa tarea está cancelada.';
  end if;

  if target.frequency = 'one_off' then
    raise exception using errcode = '22023', message = 'Una tarea puntual no se puede saltar: se cancela.';
  end if;

  -- La vuelta tiene la forma de su frecuencia: con plazo las de fin de semana, sin él las de
  -- cada N días.
  if round_starts_on is null
    or (target.frequency in ('weekend_weekly', 'weekend_biweekly')) <> (round_due_by is not null) then
    raise exception using errcode = '22023', message = 'Esa vuelta no es de esta frecuencia.';
  end if;

  -- Ya toca o va con retraso: la de fin de semana desde su sábado; la de cada N días desde el
  -- día en que toca (el elegido para la próxima vez, US-41, o el día en que empieza).
  if coalesce(case when target.frequency = 'interval' then target.next_due_on end, round_starts_on) > today then
    raise exception using errcode = '22023', message = 'Esa vuelta aún no toca.';
  end if;

  insert into public.task_rounds (household_id, task_id, starts_on, due_by, skipped)
  values (target.household_id, target_task_id, round_starts_on, round_due_by, true)
  returning completed_on into skipped_on;
  return skipped_on;
end;
$$;

-- Solo la app con sesión (comprueba ella misma que la tarea es del hogar del usuario).
revoke execute on function public.skip_round(uuid, date, date) from public, anon;
grant execute on function public.skip_round(uuid, date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Deshacer un salto
-- ---------------------------------------------------------------------------

-- Como en …_undo_round_within_a_week.sql (allí están las reglas y los errores), salvo que una
-- vuelta saltada no borra sus partes hechas.
create or replace function public.undo_round(target_task_id uuid, round_starts_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.tasks;
  round public.task_rounds;
begin
  -- El mismo cerrojo que al marcar o cancelar: mientras se deshace, nadie la cambia.
  perform pg_advisory_xact_lock(hashtextextended(target_task_id::text, 0));

  select * into target
  from public.tasks
  where id = target_task_id and public.is_household_member(household_id)
  for update;

  if not found then
    raise exception using errcode = '42501', message = 'No existe esa tarea en tu hogar.';
  end if;

  if target.cancelled_on is not null then
    raise exception using errcode = '22023', message = 'Esa tarea está cancelada.';
  end if;

  select * into round
  from public.task_rounds r
  where r.task_id = target_task_id and r.starts_on is not distinct from round_starts_on;

  if not found or exists (
    select 1 from public.task_rounds later
    where later.task_id = target_task_id and later.completed_on > round.completed_on
  ) then
    raise exception using errcode = '22023', message = 'Esa vuelta no es la última completada.';
  end if;

  -- US-63 · Solo hasta 7 días después del día en que se hizo (hoy en Madrid).
  if round.completed_on < (now() at time zone 'Europe/Madrid')::date - 7 then
    raise exception using errcode = '22023', message = 'Esa vuelta se hizo hace más de 7 días.';
  end if;

  -- Una puntual hecha deja libre su nombre: al volver a la lista, tiene que seguir libre.
  if target.frequency = 'one_off' and round.starts_on is null then
    perform public.check_task_name_free(target.household_id, target.name, target.id);
  end if;

  -- US-49 · Una vuelta saltada no marcó ninguna parte: las que se hicieron antes de saltarla
  -- siguen hechas en la vuelta, que vuelve a estar en curso.
  if not round.skipped then
    delete from public.task_part_completions c
    where c.task_id = target_task_id
      and c.starts_on is not distinct from round_starts_on
      and c.completed_on = (
        select max(done.completed_on) from public.task_part_completions done
        where done.task_id = target_task_id and done.starts_on is not distinct from round_starts_on
      );
  end if;

  delete from public.task_rounds where id = round.id;
end;
$$;

-- Los mismos permisos: solo la app con sesión.
revoke execute on function public.undo_round(uuid, date) from public, anon;
grant execute on function public.undo_round(uuid, date) to authenticated;
