-- US-32 · Cancelar una tarea
--
-- Una tarea que ya no se hace se cancela con la función cancel_task: deja de salir en «Qué
-- toca», pero no se borra (tasks.cancelled_on, que existe desde …_tasks.sql), para conservar
-- su histórico: sus vueltas pasadas siguen en el histórico, hasta el día en que se canceló.
-- Su nombre queda libre para otra tarea (lo comprueba check_task_name_free, US-54).
--
-- La app sigue sin poder escribir en tasks directamente: solo con esta función, que comprueba
-- el hogar. Una tarea cancelada ya no se marca como hecha (ni entera ni por partes), aunque
-- otro dispositivo tenga la lista sin poner al día: lo rechaza la base de datos.
--
-- La cancelación se deshace desde el histórico con restore_task, que la vuelve a poner en «Qué
-- toca» como estaba (si su nombre sigue libre).
--
-- Compatible con la versión anterior de la app: añade funciones y la comprobación al marcar,
-- que solo rechaza lo que ya no debería pasar.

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

-- Deshace la cancelación de una tarea del hogar del usuario: vuelve a salir en «Qué toca», como
-- estaba. Las vueltas que no se hicieron mientras estuvo cancelada cuentan como no hechas.
-- Errores:
-- - 42501: la tarea no existe o es de otro hogar.
-- - 22023: no está cancelada (ya se ha recuperado en otro dispositivo).
-- - 23505: ya hay otra tarea en la lista con ese nombre (US-54).
create function public.restore_task(target_task_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.tasks;
begin
  perform pg_advisory_xact_lock(hashtextextended(target_task_id::text, 0));

  select * into target
  from public.tasks
  where id = target_task_id and public.is_household_member(household_id)
  for update;

  if not found then
    raise exception using errcode = '42501', message = 'No existe esa tarea en tu hogar.';
  end if;

  if target.cancelled_on is null then
    raise exception using errcode = '22023', message = 'Esa tarea no está cancelada.';
  end if;

  perform public.check_task_name_free(target.household_id, target.name, target.id);

  update public.tasks set cancelled_on = null where id = target_task_id;
end;
$$;

revoke execute on function public.restore_task(uuid) from public, anon;
grant execute on function public.restore_task(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Una tarea cancelada ya no se marca
-- ---------------------------------------------------------------------------

-- Antes de apuntar una vuelta o una parte hecha: si la tarea está cancelada, se rechaza (22023),
-- para que nada nuevo llegue al histórico después de cancelarla. Toma el mismo cerrojo que
-- cancel_task, para que una cancelación y una marca a la vez no se crucen.
create function public.reject_cancelled_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.task_id::text, 0));
  if exists (select 1 from public.tasks t where t.id = new.task_id and t.cancelled_on is not null) then
    raise exception using errcode = '22023', message = 'Esa tarea está cancelada.';
  end if;
  return new;
end;
$$;

revoke execute on function public.reject_cancelled_task() from public, anon, authenticated;

create trigger reject_cancelled_task
  before insert on public.task_rounds
  for each row execute function public.reject_cancelled_task();

create trigger reject_cancelled_task
  before insert on public.task_part_completions
  for each row execute function public.reject_cancelled_task();
