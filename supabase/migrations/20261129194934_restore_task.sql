-- US-32 · Deshacer la cancelación de una tarea, desde el histórico
--
-- En el histórico, una tarea cancelada sale como «Cancelada» el día en que se canceló, con
-- «Deshacer»: la función restore_task la vuelve a poner en «Qué toca», como estaba, si su nombre
-- sigue libre (US-54). Va aparte de …_cancel_task.sql porque esa puede estar ya aplicada en el
-- proyecto de pruebas.
--
-- La app sigue sin poder escribir en tasks directamente. Compatible con la versión anterior de
-- la app: solo añade una función.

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
