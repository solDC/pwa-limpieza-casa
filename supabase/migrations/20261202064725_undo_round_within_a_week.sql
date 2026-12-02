-- US-63 · «No la hice» y «Reactivar» en el menú del histórico, con plazo
--
-- Una vuelta completada solo se deshace hasta 7 días después del día en que se hizo (hecha el
-- sábado 5, hasta el sábado 12, incluido), con cualquier frecuencia: un error al marcar se
-- nota pronto, y así el histórico no ofrece deshacer cosas antiguas. La app ya no lo ofrece
-- después; la base de datos lo comprueba también, por si el histórico lleva abierto desde
-- antes de que acabara el plazo.
--
-- Pasado el plazo, el error es el mismo que cuando la vuelta ha cambiado en otro dispositivo
-- (22023): la app dice que ha cambiado y pone el histórico al día. La cancelación de una tarea
-- (restore_task) sigue sin plazo.
--
-- Todo lo demás es como en …_undo_round.sql (allí están las reglas y los errores). Mismos
-- argumentos y permisos, así que es compatible con la versión anterior de la app.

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

  delete from public.task_part_completions c
  where c.task_id = target_task_id
    and c.starts_on is not distinct from round_starts_on
    and c.completed_on = (
      select max(done.completed_on) from public.task_part_completions done
      where done.task_id = target_task_id and done.starts_on is not distinct from round_starts_on
    );

  delete from public.task_rounds where id = round.id;
end;
$$;

-- Los mismos permisos: solo la app con sesión.
revoke execute on function public.undo_round(uuid, date) from public, anon;
grant execute on function public.undo_round(uuid, date) to authenticated;
