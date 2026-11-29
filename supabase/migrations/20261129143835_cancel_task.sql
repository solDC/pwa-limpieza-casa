-- US-32 · Cancelar una tarea
--
-- Una tarea que ya no se hace se cancela con la función cancel_task: deja de salir en «Qué
-- toca», pero no se borra (tasks.cancelled_on, que existe desde …_tasks.sql), para conservar
-- su histórico: sus vueltas pasadas siguen en el histórico, hasta el día en que se canceló.
-- Su nombre queda libre para otra tarea (lo comprueba check_task_name_free, US-54).
--
-- La app sigue sin poder escribir en tasks directamente: solo con esta función, que comprueba
-- el hogar. Compatible con la versión anterior de la app: solo añade una función.

-- Cancela hoy (en Madrid) una tarea no cancelada del hogar del usuario.
-- Errores:
-- - 42501: la tarea no existe o es de otro hogar.
-- - 22023: ya está cancelada (en otro dispositivo).
create function public.cancel_task(target_task_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.tasks;
begin
  -- El mismo cerrojo que al marcar una parte o cambiar la tarea: mientras se cancela, nadie la cambia.
  perform pg_advisory_xact_lock(hashtextextended(target_task_id::text, 0));

  select * into target
  from public.tasks
  where id = target_task_id and public.is_household_member(household_id)
  for update;

  if not found then
    raise exception using errcode = '42501', message = 'No existe esa tarea en tu hogar.';
  end if;

  if target.cancelled_on is not null then
    raise exception using errcode = '22023', message = 'Esa tarea ya está cancelada.';
  end if;

  update public.tasks
  set cancelled_on = (now() at time zone 'Europe/Madrid')::date
  where id = target_task_id;
end;
$$;

-- Solo la app con sesión (comprueba ella misma que la tarea es del hogar del usuario).
revoke execute on function public.cancel_task(uuid) from public, anon;
grant execute on function public.cancel_task(uuid) to authenticated;
