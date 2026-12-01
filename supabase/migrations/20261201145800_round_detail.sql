-- US-58 · Detalle de cada vuelta en el histórico
--
-- El histórico muestra de cada vuelta para cuándo era, el día en que se hizo y sus partes, con
-- el nombre y el peso que tenían al acabar la vuelta, también las que no se hicieron. Para eso
-- hacen falta dos cosas que hasta ahora no se guardaban:
--
-- 1. task_part_periods: el nombre y el peso que tuvo cada parte antes de cambiarlos (US-51 y
--    US-54), con el día en que dejaron de valer, como task_frequency_periods con las
--    frecuencias (US-53). Los guarda un trigger de task_parts: así valen para rename_task,
--    set_task_parts y cualquier función futura. Una vuelta que acaba el día E muestra cada
--    parte con lo que tenía ese día: lo del primer periodo que acaba después de E o, si no
--    hay, lo que tiene ahora. Un cambio vale desde el mismo día en que se hace. Lo cambiado
--    antes de esta migración no se sabe: esas vueltas salen con los nombres y pesos de ahora.
--
-- 2. task_rounds.due_on: para cuándo era una vuelta de cada N días o puntual, que se perdía al
--    hacerla (el día elegido para la próxima vez, US-41, se vacía al apuntar la vuelta) o al
--    cambiar la frecuencia (la fecha de una puntual, US-38). La pone siempre la base de datos.
--    Las de fin de semana no la necesitan: eran para su finde (starts_on).
--
-- Compatible con la versión anterior de la app: la tabla es nueva, la columna admite vacío y
-- la app no la escribe.

-- ---------------------------------------------------------------------------
-- Nombre y peso de antes de las partes
-- ---------------------------------------------------------------------------

create table public.task_part_periods (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  task_id uuid not null,
  part_id uuid not null,
  -- Lo que tenía la parte, como en task_parts.
  name text not null,
  default_key text,
  weight integer not null,
  -- El día (en Madrid) en que se cambió: valió hasta el día antes.
  ends_on date not null,
  created_at timestamptz not null default now(),

  constraint task_part_periods_task_fkey
    foreign key (task_id, household_id) references public.tasks (id, household_id) on delete cascade,
  constraint task_part_periods_part_fkey
    foreign key (part_id, task_id) references public.task_parts (id, task_id) on delete cascade,
  -- Si se cambia dos veces el mismo día, vale lo que tenía antes del primer cambio.
  constraint task_part_periods_part_id_ends_on_key unique (part_id, ends_on)
);

comment on table public.task_part_periods is
  'US-58 · El nombre y el peso que tuvo cada parte antes de cambiarlos, hasta el día antes de ends_on (para el histórico).';

create index task_part_periods_household_id_idx on public.task_part_periods (household_id);
create index task_part_periods_task_id_idx on public.task_part_periods (task_id);

-- Seguridad: los miembros del hogar ven lo de antes de las partes de sus tareas. Nadie lo
-- escribe directamente: lo guarda el trigger de task_parts.
alter table public.task_part_periods enable row level security;

create policy "Los miembros ven los nombres y pesos de antes de las partes de su hogar"
  on public.task_part_periods for select
  to authenticated
  using (public.is_household_member(household_id));

-- Permisos por rol (defensa en profundidad):
-- - anon (sin sesión) no puede tocar esta tabla.
-- - authenticated solo puede leerla.
revoke all on public.task_part_periods from anon, authenticated;
grant select on public.task_part_periods to authenticated;

-- Al cambiar el nombre, la clave o el peso de una parte, guarda lo que tenía. Es security
-- definer porque nadie puede escribir en task_part_periods; la parte ya ha pasado las
-- comprobaciones de la función que la cambia (rename_task o set_task_parts).
create function public.keep_task_part_period()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.task_part_periods (household_id, task_id, part_id, name, default_key, weight, ends_on)
  values (old.household_id, old.task_id, old.id, old.name, old.default_key, old.weight,
    (now() at time zone 'Europe/Madrid')::date)
  on conflict on constraint task_part_periods_part_id_ends_on_key do nothing;
  return null;
end;
$$;

revoke execute on function public.keep_task_part_period() from public, anon, authenticated;

create trigger keep_task_part_period
  after update of name, default_key, weight on public.task_parts
  for each row
  when (
    old.name is distinct from new.name
    or old.default_key is distinct from new.default_key
    or old.weight is distinct from new.weight
  )
  execute function public.keep_task_part_period();

-- ---------------------------------------------------------------------------
-- Para cuándo era una vuelta de cada N días o puntual
-- ---------------------------------------------------------------------------

alter table public.task_rounds
  -- Para cuándo era: en las de cada N días, el día elegido para la próxima vez (US-41 y
  -- US-50) o, si no, el día en que tocaba (starts_on); en las puntuales, su fecha (US-38), o
  -- vacío si no tenía. Vacío en las de fin de semana, que eran para su finde.
  add column due_on date;

comment on column public.task_rounds.due_on is
  'US-58 · Para cuándo era la vuelta (las de cada N días y las puntuales). La pone la base de datos.';

-- La pone antes de guardar la vuelta, con lo que tiene la tarea en ese momento: después,
-- clear_next_due_on_when_round_done vacía el día elegido. Es security definer porque quien
-- marca la tarea no ve siempre sus columnas (lee la tarea con su id, de la vuelta, que ya pasa
-- las reglas RLS de task_rounds).
create function public.set_task_round_due_on()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.due_by is not null then
    new.due_on := null;
  elsif new.starts_on is null then
    new.due_on := (select t.due_on from public.tasks t where t.id = new.task_id);
  else
    new.due_on := coalesce(
      (select t.next_due_on from public.tasks t where t.id = new.task_id),
      new.starts_on
    );
  end if;
  return new;
end;
$$;

revoke execute on function public.set_task_round_due_on() from public, anon, authenticated;

create trigger set_task_round_due_on
  before insert on public.task_rounds
  for each row execute function public.set_task_round_due_on();

-- Las vueltas que ya hay, con lo que se sabe: las de cada N días, el día en que tocaban; las
-- puntuales, la fecha de la tarea, si sigue siendo puntual.
update public.task_rounds
set due_on = starts_on
where starts_on is not null and due_by is null;

update public.task_rounds r
set due_on = t.due_on
from public.tasks t
where r.task_id = t.id and r.starts_on is null and t.frequency = 'one_off';

-- ---------------------------------------------------------------------------
-- Las partes hechas con su vuelta, para el histórico
-- ---------------------------------------------------------------------------

-- Cada parte hecha con el día en que se quitó la parte (US-51), si se quitó, y el día en que
-- se completó su vuelta, si se completó. Así el histórico pide de una vez, a la vez que las
-- vueltas, las partes de las vueltas de fin de semana cuyo plazo acaba esos días y las de las
-- vueltas completadas esos días (las de una puntual o de cada N días pueden haberse hecho
-- mucho antes de completar la vuelta). Con security_invoker, la vista se consulta con los
-- permisos de quien la lee: valen las reglas RLS de las tres tablas, y cada usuario solo ve
-- lo de su hogar.
create view public.history_part_completions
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
  r.completed_on as round_completed_on
from public.task_part_completions c
join public.task_parts p on p.id = c.part_id
left join public.task_rounds r on r.task_id = c.task_id and r.starts_on is not distinct from c.starts_on;

comment on view public.history_part_completions is
  'US-58 · Las partes hechas con el día en que se quitó la parte y el día en que se completó su vuelta (para el histórico).';

-- Permisos por rol: anon no puede leerla; authenticated, solo leerla.
revoke all on public.history_part_completions from anon, authenticated;
grant select on public.history_part_completions to authenticated;
