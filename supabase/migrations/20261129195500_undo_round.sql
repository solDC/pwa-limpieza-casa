-- US-43 · Deshacer una tarea marcada como hecha
--
-- Una tarea marcada como hecha por error se deshace desde el histórico con la función
-- undo_round: borra su última vuelta completada (task_rounds) y las partes que se marcaron el
-- último día en que se marcó alguna (task_part_completions): normalmente, el día en que se
-- terminó; si se terminó al quitar partes (US-51), el día anterior en que se marcaron. Las de
-- días anteriores siguen hechas. Así la vuelta nunca se queda con todas sus partes hechas sin
-- estar terminada. La
-- tarea vuelve a estar como antes de marcarla: en «Qué toca», con su «Toca:» de antes; una
-- puntual vuelve a salir.
--
-- Solo la última vuelta de cada tarea: deshacer una anterior cambiaría cuándo tocan las
-- siguientes. No en una tarea cancelada (US-32): ya no sale en «Qué toca». Una puntual que vuelve
-- a la lista no puede llamarse como otra que ya está (US-54): si ya hay otra con su nombre, no se
-- deshace.
--
-- El día elegido para la próxima vez de una de cada N días (US-41) no vuelve: se borró al
-- marcarla (…_interval_next_due_on.sql). Toca otra vez según la última vez que se hizo.
--
-- La app sigue sin poder borrar directamente en task_rounds ni en task_part_completions: solo
-- con esta función, que comprueba el hogar. Compatible con la versión anterior de la app:
-- solo añade una función.

-- Deshace la última vuelta completada de una tarea del hogar del usuario: la que empieza
-- `round_starts_on` (vacío en una puntual).
-- Errores:
-- - 42501: la tarea no existe o es de otro hogar.
-- - 22023: la tarea está cancelada, o esa vuelta no está completada o no es la última (ha
--   cambiado en otro dispositivo).
-- - 23505: es una puntual y ya hay otra tarea en la lista con su nombre.
create function public.undo_round(target_task_id uuid, round_starts_on date)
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

-- Solo la app con sesión (comprueba ella misma que la tarea es del hogar del usuario).
revoke execute on function public.undo_round(uuid, date) from public, anon;
grant execute on function public.undo_round(uuid, date) to authenticated;
