-- US-59 · Marcar una parte en un día anterior
--
-- Hasta ahora, el día en que se hace una parte lo pone siempre la base de datos: hoy en
-- Madrid. Con la función complete_parts_on, la app puede apuntar algunas partes de la vuelta
-- en curso como hechas un día anterior, desde «Marcar en otro día» (US-46), como ya se hacía
-- con la tarea entera (complete_task_on).
--
-- El día se comprueba aquí, con los mismos límites que complete_task_on, para que no pise
-- otras vueltas:
-- - Nunca un día futuro.
-- - Las de fin de semana, solo la vuelta de ahora, y dentro de ella (ya lo comprueba
--   task_part_completions_completed_on_check).
-- - Todas, después de la última vez que se hizo y no antes del día desde el que cuenta su
--   frecuencia (el día en que se creó o en que se cambió, US-53).
-- A diferencia de complete_task_on, el día sí puede ser anterior al de otra parte ya hecha:
-- las partes de una vuelta se hacen en cualquier orden.
--
-- Cuando con esas partes se terminan todas, la vuelta queda terminada el día de la última
-- parte hecha, que puede no ser hoy ni el día elegido: así la próxima vez se cuenta desde ese
-- día. Para eso cambia el trigger complete_round_when_all_parts_done, que hasta ahora apuntaba
-- la vuelta hoy. Al marcar una parte hoy no cambia nada (la última es la de hoy), y
-- complete_task_on apunta la vuelta antes que las partes, con su día, así que tampoco.
--
-- La app sigue sin poder escribir completed_on directamente: solo con esta función, que
-- comprueba el hogar, la tarea y el día.
--
-- Compatible con la versión anterior de la app: añade una función y la vuelta que apunta el
-- trigger sigue siendo de hoy mientras nadie marque partes en un día anterior.

-- ---------------------------------------------------------------------------
-- Con todas las partes hechas, la vuelta queda terminada el día de la última
-- ---------------------------------------------------------------------------

-- La misma función que en …_edit_task_parts.sql, con el día de la última parte hecha (de las
-- que siguen en la tarea) en lugar del de hoy. Como la app no puede escribir ese día en
-- task_rounds, ahora se ejecuta con los permisos de su dueño (security definer): solo apunta
-- la vuelta de la parte que se acaba de guardar, que ya ha pasado las reglas RLS y los
-- permisos de task_part_completions (es del hogar del usuario).
create or replace function public.complete_round_when_all_parts_done()
returns trigger
language plpgsql
security definer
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
  ) then
    -- Al marcar varias partes de una vez, la vuelta se apunta con la primera y las demás
    -- no hacen nada. Si ya hay otra vuelta ese día (task_rounds_task_id_completed_on_key),
    -- sí falla, y no se guarda ninguna parte.
    insert into public.task_rounds (household_id, task_id, starts_on, due_by, completed_on)
    values (new.household_id, new.task_id, new.starts_on, new.due_by, (
      select max(c.completed_on)
      from public.task_part_completions c
      join public.task_parts p on p.id = c.part_id
      where c.task_id = new.task_id
        and c.starts_on is not distinct from new.starts_on
        and p.archived_on is null
    ))
    on conflict on constraint task_rounds_task_id_starts_on_key do nothing;
  end if;
  return null;
end;
$$;

revoke execute on function public.complete_round_when_all_parts_done() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Marcar partes en un día anterior
-- ---------------------------------------------------------------------------

-- Apunta como hechas, el día `done_on`, las partes `part_ids` de la vuelta que empieza
-- `round_starts_on` (vacío en una puntual) y acaba `round_due_by` (vacío si no tiene plazo) de
-- una tarea del hogar del usuario. Devuelve ese día.
-- Errores:
-- - 42501: la tarea no existe o es de otro hogar.
-- - 23514: el día es futuro (la fecha del dispositivo va mal) o no es de esa vuelta.
-- - 22023: la tarea está cancelada, la vuelta de fin de semana ya no es la de ahora, el día es
--   anterior al primero que vale (ha cambiado en otro dispositivo), no hay partes, o alguna ya
--   no es de la tarea.
-- - 23505: alguna parte ya está hecha en esa vuelta, o la vuelta ya está hecha.
create function public.complete_parts_on(
  target_task_id uuid,
  round_starts_on date,
  round_due_by date,
  part_ids uuid[],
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

  -- Una vuelta con plazo (las de fin de semana) solo si es la de ahora: con el plazo sin acabar.
  if round_due_by is not null and round_due_by < today then
    raise exception using errcode = '22023', message = 'Esa vuelta ya no es la de ahora.';
  end if;

  -- La vuelta ya está hecha: no se le añaden partes.
  if exists (
    select 1 from public.task_rounds r
    where r.task_id = target.id and r.starts_on is not distinct from round_starts_on
  ) then
    raise exception using errcode = '23505', message = 'Esa vuelta ya está hecha.';
  end if;

  -- Las partes, de esta tarea y sin repetir (una parte archivada la rechaza
  -- set_task_part_completion_weight, y una ya hecha, la restricción única).
  if coalesce(cardinality(part_ids), 0) = 0
    or (select count(distinct p.id) from public.task_parts p where p.task_id = target.id and p.id = any (part_ids))
      <> cardinality(part_ids)
  then
    raise exception using errcode = '22023', message = 'Esas partes no son de la tarea.';
  end if;

  -- El primer día que vale: desde el que cuenta la frecuencia y el siguiente a la última vez
  -- que se hizo.
  earliest := coalesce(target.frequency_changed_on, target.created_on);
  earliest := greatest(earliest, (
    select max(r.completed_on) + 1 from public.task_rounds r where r.task_id = target.id
  ));
  if done_on < earliest then
    raise exception using errcode = '22023', message = 'Ese día es anterior al primero que vale.';
  end if;

  -- Si con ellas se terminan todas, el trigger complete_round_when_all_parts_done apunta la
  -- vuelta con el día de la última parte hecha.
  insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by, completed_on)
  select target.household_id, target.id, p.id, round_starts_on, round_due_by, done_on
  from unnest(part_ids) as p (id);

  return done_on;
end;
$$;

-- Solo la app con sesión (comprueba ella misma que la tarea es del hogar del usuario).
revoke execute on function public.complete_parts_on(uuid, date, date, uuid[], date) from public, anon;
grant execute on function public.complete_parts_on(uuid, date, date, uuid[], date) to authenticated;
