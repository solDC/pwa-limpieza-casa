-- Revisión del proyecto · Quita dos funciones de un solo uso, que ya hicieron su trabajo:
-- - create_default_tasks_for_existing_households() (migración …_tasks.sql, US-27): dio las
--   tareas por defecto a los hogares que ya existían antes de esa migración;
-- - set_default_task_keys() (migración …_default_task_keys.sql, US-52): puso su clave a las
--   tareas por defecto de esos hogares.
-- Las dos se ejecutaron en su migración, y nadie podía volver a llamarlas (sin permiso de
-- ejecutar para public, anon ni authenticated). Los hogares nuevos reciben sus tareas, con su
-- clave, de create_default_tasks(), que se queda.

drop function public.create_default_tasks_for_existing_households();
drop function public.set_default_task_keys();
