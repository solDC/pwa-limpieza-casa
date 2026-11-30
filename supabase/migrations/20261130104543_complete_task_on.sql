-- US-46 · Marcar como hecha en un día anterior
--
-- Hasta ahora, el día en que se hace una tarea lo pone siempre la base de datos: hoy en
-- Madrid. Con la función complete_task_on, la app puede apuntar una vuelta como hecha un día
-- anterior, por ejemplo si se acuerda de marcarla tarde. La próxima vez que toca se cuenta
-- desde ese día, porque la última vez es la de la vuelta (lastCompletedOn en la app).
--
-- El día se comprueba aquí, para que no pise otras vueltas:
-- - Nunca un día futuro.
-- - Las de fin de semana, dentro de su vuelta: del sábado al viernes siguiente (ya lo
--   comprueba task_rounds_completed_on_check).
-- - Las de cada N días, después de la última vez que se hizo.
-- - Todas, no antes del día desde el que cuenta su frecuencia: el día en que se creó o en que
--   se cambió (US-53).
-- - Con partes ya hechas en la vuelta, no antes del último día en que se hizo una: la vuelta
--   no acaba antes que sus partes.
-- En una tarea con partes, las que faltan quedan hechas ese día, y la vuelta, terminada.
--
-- La app sigue sin poder escribir completed_on directamente: solo con esta función, que
-- comprueba el hogar, la tarea y el día.
--
-- Compatible con la versión anterior de la app: añade una función y cambia el trigger que
-- termina la vuelta, que con la app anterior sigue haciendo lo mismo.

-- Con todas las partes (no archivadas) hechas, la vuelta queda terminada. La misma función
-- que en …_edit_task_parts.sql, pero sin intentarlo si la vuelta ya está apuntada: con un día
-- anterior, complete_task_on la apunta antes que sus partes, y el intento con el día de hoy
-- fallaría por task_rounds_completed_on_check (que se comprueba antes que el «on conflict»)
-- si su plazo ya ha acabado.
create or replace function public.complete_round_when_all_parts_done()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.task_parts p
    where p.task_id = new.task_id
      and p.archived_on is null
      and not exists (
        select 1
        from public.task_part_completions c
        where c.part_id = p.id and c.starts_on is not distinct from new.starts_on
      )
  ) and not exists (
    select 1
    from public.task_rounds r
    where r.task_id = new.task_id and r.starts_on is not distinct from new.starts_on
  ) then
    -- Al marcar varias partes de una vez, la vuelta se apunta con la primera y las demás
    -- no hacen nada. Si ya hay otra vuelta de hoy (task_rounds_task_id_completed_on_key),
    -- sí falla, y no se guarda ninguna parte.
    insert into public.task_rounds (household_id, task_id, starts_on, due_by)
    values (new.household_id, new.task_id, new.starts_on, new.due_by)
    on conflict on constraint task_rounds_task_id_starts_on_key do nothing;
  end if;
  return null;
end;
$$;

revoke execute on function public.complete_round_when_all_parts_done() from public, anon, authenticated;

-- Apunta como hecha, el día `done_on`, la vuelta que empieza `round_starts_on` (vacío en una
-- puntual) y acaba `round_due_by` (vacío si no tiene plazo) de una tarea del hogar del usuario.
-- Devuelve ese día.
-- Errores:
-- - 42501: la tarea no existe o es de otro hogar.
-- - 23514: el día es futuro (la fecha del dispositivo va mal) o no es de esa vuelta.
-- - 22023: la tarea está cancelada, o el día es anterior al primero que vale: ha cambiado en
--   otro dispositivo (por ejemplo, se ha hecho una parte o la vuelta anterior).
-- - 23505: esa vuelta ya está hecha, o ya hay otra hecha ese día.
create function public.complete_task_on(
  target_task_id uuid,
  round_starts_on date,
  round_due_by date,
  done_on date
)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Europe/Madrid')::date;
  target public.tasks;
  earliest date;
begin
  -- El mismo cerrojo que al marcar o deshacer: mientras se apunta, nadie marca otra parte.
  perform pg_advisory_xact_lock(hashtextextended(target_task_id::text, 0));

  select * into target from public.tasks t
  where t.id = target_task_id and public.is_household_member(t.household_id);
  if not found then
    raise exception using errcode = '42501', message = 'No existe esa tarea en tu hogar.';
  end if;

  if target.cancelled_on is not null then
    raise exception using errcode = '22023', message = 'Esa tarea está cancelada.';
  end if;

  if done_on is null or done_on > today then
    raise exception using errcode = '23514', message = 'No puede ser un día futuro.';
  end if;

  -- El primer día que vale: desde el que cuenta la frecuencia y, en las de cada N días, el
  -- siguiente a la última vez; con partes hechas en esta vuelta, el último en que se hizo una.
  earliest := coalesce(target.frequency_changed_on, target.created_on);
  if target.frequency = 'interval' then
    earliest := greatest(earliest, (
      select max(r.completed_on) + 1 from public.task_rounds r where r.task_id = target.id
    ));
  end if;
  earliest := greatest(earliest, (
    select max(c.completed_on) from public.task_part_completions c
    where c.task_id = target.id and c.starts_on is not distinct from round_starts_on
  ));
  if done_on < earliest then
    raise exception using errcode = '22023', message = 'Ese día es anterior al primero que vale.';
  end if;

  -- Primero la vuelta, con su día: así, al apuntar las partes que faltan, el trigger
  -- complete_round_when_all_parts_done no la apunta otra vez con el día de hoy.
  insert into public.task_rounds (household_id, task_id, starts_on, due_by, completed_on)
  values (target.household_id, target.id, round_starts_on, round_due_by, done_on);

  insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by, completed_on)
  select target.household_id, target.id, p.id, round_starts_on, round_due_by, done_on
  from public.task_parts p
  where p.task_id = target.id
    and p.archived_on is null
    and not exists (
      select 1 from public.task_part_completions c
      where c.part_id = p.id and c.starts_on is not distinct from round_starts_on
    );

  return done_on;
end;
$$;

-- Solo la app con sesión (comprueba ella misma que la tarea es del hogar del usuario).
revoke execute on function public.complete_task_on(uuid, date, date, date) from public, anon;
grant execute on function public.complete_task_on(uuid, date, date, date) to authenticated;
