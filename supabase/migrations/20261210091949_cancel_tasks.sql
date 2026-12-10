-- US-71 · Cancelar varias tareas a la vez
--
-- Hace lo mismo que cancel_task (…_cancel_task.sql, US-32) con varias tareas, en una sola
-- transacción: se cancelan todas o ninguna. Cada tarea queda cancelada hoy (en Madrid), sin
-- borrarse: su histórico se conserva, su nombre queda libre y se reactiva una a una desde el
-- histórico con restore_task.
--
-- Una tarea de la lista que ya estaba cancelada (en otro dispositivo) no es un fallo: se queda
-- como estaba, con su día, y se cancelan las demás, porque lo que se pedía ya está hecho.
--
-- La app sigue sin poder escribir en tasks directamente: solo con funciones, que comprueban
-- el hogar. Compatible con la versión anterior de la app: solo añade una función.

-- Cancela hoy (en Madrid) las tareas no canceladas de la lista, todas del hogar del usuario.
-- Errores:
-- - 42501: alguna tarea no existe o es de otro hogar (no se cancela ninguna).
-- - 22023: la lista está vacía.
create function public.cancel_tasks(target_task_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  ids uuid[];
  target_id uuid;
begin
  -- Sin repetidas, y en orden, para tomar los cerrojos siempre en el mismo orden.
  select coalesce(array_agg(distinct id order by id), '{}') into ids
  from unnest(target_task_ids) as id
  where id is not null;

  if cardinality(ids) = 0 then
    raise exception using errcode = '22023', message = 'No hay ninguna tarea que cancelar.';
  end if;

  -- El mismo cerrojo que cancel_task y que al marcar una parte o cambiar la tarea: mientras se
  -- cancelan, nadie las cambia.
  foreach target_id in array ids loop
    perform pg_advisory_xact_lock(hashtextextended(target_id::text, 0));
  end loop;

  -- Se bloquean solo las del hogar del usuario (como cancel_task): las de otro hogar ni se
  -- tocan. Si falta alguna, no se cancela ninguna.
  if (
    select count(*)
    from (
      select id
      from public.tasks
      where id = any(ids) and public.is_household_member(household_id)
      for update
    ) as own_tasks
  ) <> cardinality(ids) then
    raise exception using errcode = '42501', message = 'Alguna de esas tareas no existe en tu hogar.';
  end if;

  update public.tasks
  set cancelled_on = (now() at time zone 'Europe/Madrid')::date
  where id = any(ids) and cancelled_on is null;
end;
$$;

-- Solo la app con sesión (comprueba ella misma que las tareas son del hogar del usuario).
revoke execute on function public.cancel_tasks(uuid[]) from public, anon;
grant execute on function public.cancel_tasks(uuid[]) to authenticated;
