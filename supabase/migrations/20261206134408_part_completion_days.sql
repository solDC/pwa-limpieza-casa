-- US-59 · Marcar una parte en un día anterior: el día de cada parte, en el histórico
--
-- Con la US-59, las partes de una vuelta se pueden marcar en días distintos, también en un día
-- anterior. Para que se vea, el detalle de cada vuelta del histórico (US-58) dice el día en que
-- se hizo cada parte. El histórico lee las partes hechas de la vista
-- history_part_completions, que no lo traía: se le añade al final la columna completed_on
-- (el día en que se hizo la parte), sin cambiar las demás.
--
-- Compatible con la versión anterior de la app: solo añade una columna a la vista.

create or replace view public.history_part_completions
with (security_invoker = true)
as
select
  c.household_id,
  c.task_id,
  c.part_id,
  c.starts_on,
  c.due_by,
  c.weight,
  p.archived_on,
  r.completed_on as round_completed_on,
  c.completed_on
from public.task_part_completions c
join public.task_parts p on p.id = c.part_id
left join public.task_rounds r on r.task_id = c.task_id and r.starts_on is not distinct from c.starts_on;

comment on view public.history_part_completions is
  'US-58 · Las partes hechas con el día en que se hicieron (US-59), el día en que se quitó la parte y el día en que se completó su vuelta (para el histórico).';

-- Los mismos permisos que antes: anon no puede leerla; authenticated, solo leerla.
revoke all on public.history_part_completions from anon, authenticated;
grant select on public.history_part_completions to authenticated;
