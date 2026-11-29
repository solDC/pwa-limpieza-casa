-- US-44 · Deshacer una parte marcada como hecha
--
-- Una parte marcada por error se deshace con la función undo_part_completion, que borra esa
-- parte hecha de la vuelta en curso. Así el progreso de la vuelta vuelve a ser el real.
--
-- Solo en una vuelta abierta: sin terminar y con el plazo sin acabar. Las vueltas pasadas
-- conservan sus partes hechas y su porcentaje (US-31), y una vuelta completada se deshace
-- entera desde el histórico (US-43): en «Qué toca», al completarse, la tarjeta ya muestra la
-- vuelta siguiente.
--
-- La app sigue sin poder borrar directamente en task_part_completions: solo con esta función,
-- que comprueba el hogar y la vuelta.
--
-- Compatible con la versión anterior de la app: solo añade una función.

-- Deshace una parte hecha en la vuelta que empieza `round_starts_on` (vacío en una puntual)
-- de una tarea del hogar del usuario.
-- Errores:
-- - 42501: la tarea no existe o es de otro hogar.
-- - 22023: esa parte no está hecha en esa vuelta, se ha quitado de la tarea (US-51), o la
--   vuelta ya no está abierta (terminada o con el plazo acabado): ha cambiado en otro
--   dispositivo.
create function public.undo_part_completion(
  target_task_id uuid,
  target_part_id uuid,
  round_starts_on date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Europe/Madrid')::date;
  removed integer;
begin
  -- El mismo cerrojo que al marcar una parte: mientras se deshace, nadie marca otra (ni se
  -- termina la vuelta con ella).
  perform pg_advisory_xact_lock(hashtextextended(target_task_id::text, 0));

  if not exists (
    select 1 from public.tasks t
    where t.id = target_task_id and public.is_household_member(t.household_id)
  ) then
    raise exception using errcode = '42501', message = 'No existe esa tarea en tu hogar.';
  end if;

  delete from public.task_part_completions c
  where c.task_id = target_task_id
    and c.part_id = target_part_id
    and c.starts_on is not distinct from round_starts_on
    and (c.due_by is null or c.due_by >= today)
    -- Una parte quitada (US-51) ya no se marca ni se deshace: su parte hecha se queda.
    and exists (select 1 from public.task_parts p where p.id = c.part_id and p.archived_on is null)
    and not exists (
      select 1 from public.task_rounds r
      where r.task_id = c.task_id and r.starts_on is not distinct from round_starts_on
    );
  get diagnostics removed = row_count;

  if removed = 0 then
    raise exception using errcode = '22023', message = 'Esa parte no está hecha en una vuelta abierta.';
  end if;
end;
$$;

-- Solo la app con sesión (comprueba ella misma que la tarea es del hogar del usuario).
revoke execute on function public.undo_part_completion(uuid, uuid, date) from public, anon;
grant execute on function public.undo_part_completion(uuid, uuid, date) to authenticated;
