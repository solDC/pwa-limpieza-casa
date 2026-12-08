# CLAUDE.md

Contexto para la IA que trabaja en este repositorio. Léelo antes de cambiar nada.

## Qué es

PWA para organizar las tareas de mantenimiento del hogar: qué toca hoy, qué se ha retrasado y cuánto llevas de cada tarea. El detalle del producto y del modelo de tareas está en el `README.md`; las historias, por *milestone* (MVP, MMP, MLP, Multicasa y próximas versiones) y con su estado, en `docs/user-stories.md`.

**Estado:** MVP y MMP terminados (versión 1.0.0); el rediseño de la interfaz (US-35, «Hogar tranquilo»; su encargo, en `docs/design/hogar-tranquilo.md`) y el icono de la app (US-57), también. Qué historias están hechas y cuáles quedan lo dice **solo** la columna «Estado» de las tablas de `docs/user-stories.md`: no se repite aquí, para que no se desfase.

**Nombre de la app:** «My House Cleaning» en ambos idiomas, también en el email para entrar y en la app instalada (`name` y `short_name` del manifiesto; el corto es el que propone el iPhone al instalarla, porque la etiqueta `apple-mobile-web-app-title` no le sirve).

## Arquitectura

- **Frontend:** React 19 + TypeScript (estricto) + Vite. Es una SPA: no hay servidor propio.
- **PWA:** vite-plugin-pwa. Es instalable, pero **necesita conexión**: no hay modo sin conexión en el MVP.
- **Datos y usuarios:** Supabase (PostgreSQL + Auth). La app habla directamente con Supabase desde el navegador.
- **Seguridad de los datos:** Row Level Security (RLS) en **todas** las tablas. Un usuario solo ve y modifica los datos de los hogares de los que es miembro. Una tabla sin RLS es un fallo de seguridad.
- **Inicio de sesión:** por email, sin contraseña. El email trae un código (también en el asunto) y un enlace: el código sirve en cualquier dispositivo, también en la app instalada del iPhone (iOS abre el enlace en Safari, que no comparte la sesión con la app); el enlace es un atajo para entrar desde el dispositivo donde se pulsa. La sesión que trae el enlace en la dirección la recoge `src/storage/supabase-client.ts`, no supabase-js (`detectSessionInUrl: false`), para quitarla de la dirección sin añadir un paso al historial (US-56). La plantilla del email está en `supabase/templates/sign-in.html` y en la nube hay que copiarla a mano (ver README).
- **Despliegue:** Vercel (compila con `npm run build` y publica `dist/`).
- **Desarrollo:** dev container (requisito de la clase), que construye el mismo `Dockerfile` que `docker-compose.yml`, con la misma versión de Node que Vercel. Supabase local con la CLI de Supabase.

### Carpetas

```
src/
├── domain/      Modelo de tareas, motor de frecuencias y progreso. TypeScript puro.
├── storage/     Acceso a Supabase. Única carpeta que importa @supabase/supabase-js.
├── features/    Una carpeta por pantalla (home, tasks, history, auth) o por función de toda
│                la app (app-update, el aviso de versión nueva). Cada una con sus
│                componentes propios (SignInScreen.tsx…) y sus hooks (use-session.ts…).
├── components/  Componentes visuales comunes a varias pantallas (botones, tarjetas, avisos).
├── hooks/       Hooks comunes a varias pantallas (useToday, useDismissable, useBackToClose).
├── assets/      Imágenes que importa la app (el logo).
└── i18n/        Los textos de las pantallas en castellano y en inglés, y el idioma elegido.

tests/
├── unit/        Vitest. Lógica pura de src/domain/. Misma ruta que el código.
├── integration/ Vitest. Base de datos: tablas y reglas RLS, contra Supabase local.
└── e2e/         Playwright. La app en un navegador: criterios de aceptación de cada historia.
```

### Reglas de dependencias

- `domain/` **no importa** React, Supabase, `storage/`, `features/` ni APIs del navegador. Recibe datos y devuelve datos. Así se prueba de forma aislada.
- `features/` usa `domain/` para la lógica, `storage/` para leer y guardar y `components/` y `hooks/` para las piezas comunes. No llama a Supabase directamente.
- Un componente va en `components/` cuando lo usan **dos o más pantallas**, y un hook, en `hooks/`; si solo lo usa una, se queda en su carpeta de `features/`.
- `storage/` traduce entre las filas de la base de datos (`snake_case`) y los tipos de `domain/` (`camelCase`). Los fallos los lanza como `AppError` con un código (`src/domain/errors.ts`), no con una frase: el texto lo pone la pantalla en el idioma elegido. Para un fallo inesperado, cada pantalla dice cuál es el suyo (`errorCode(error, 'tasksLoad')`). Al guardar, los de una sesión caducada (PGRST301 y PGRST303 de PostgREST, o 42501, sin sesión) son siempre `sessionExpired`, en `throwOnError()` de `src/storage/errors.ts` (US-47); al cargar (el hogar, la lista o el histórico), `throwOnLoadError()` los da como `sessionExpiredLoad`, que sale con «Volver a entrar» (`src/components/SignInAgainButton.tsx`) en lugar de «Volver a intentar».

### Idiomas (US-52)

- La app está en **castellano e inglés**. La primera vez sale en el idioma del dispositivo (castellano si es castellano; si no, inglés); después, en el que se elija, que se guarda en el dispositivo.
- **Ningún texto que ve el usuario se escribe directamente en un componente.** Los de las pantallas van en `src/i18n/messages.ts`, en los dos idiomas, y se leen con `useLanguage()`. Los que dependen de la lógica (cuándo toca, frecuencias, fechas, avisos del formulario) los da `src/domain/`, que recibe el idioma como parámetro, siempre obligatorio: sin idioma por defecto, para que no se quede ningún texto en castellano por un olvido.
- **Las tareas por defecto** y sus partes llevan una clave (`default_key`); `taskDisplayName()` las muestra en el idioma elegido. Las que añade el usuario se ven como las escribió, y también las que renombra (US-54), que pierden la clave.
- **El email para entrar** sale en el idioma guardado en la cuenta (`lang` en los datos del usuario de Supabase Auth), que la app pone al día al entrar. La plantilla es una sola, con las dos versiones.

### Modelo de datos

Los conceptos (tarea, partes, vuelta, frecuencias) están en «Conceptos» de `docs/user-stories.md`.

- `households`: el hogar. `household_members`: qué usuarios pertenecen a cada hogar. Hoy cada usuario tiene un único hogar, pero **todo cuelga del hogar, no del usuario**, para poder compartirlo en el futuro (ver «Visión» en `docs/user-stories.md`).
- `tasks`: las tareas del hogar, con su tipo de frecuencia (`weekend_weekly`, `weekend_biweekly`, `interval`, `one_off`), los días del intervalo, la fecha de inicio de las de cada 15 días (`biweekly_start_on`) y de las semanales movidas (`weekly_start_on`, US-42), la fecha de las puntuales (`due_on`, opcional, US-38), el día elegido para la próxima vez en las de cada N días (`next_due_on`, US-41 y US-50) y desde qué día cuenta la frecuencia si se ha cambiado (`frequency_changed_on`, US-53). Las **canceladas** se marcan con su fecha (`cancelled_on`), **no se borran**, para conservar el histórico: lo hace la función `cancel_task` (US-32, migración `…_cancel_task.sql`), y lo deshace `restore_task` (si su nombre sigue libre, sin plazo, migración `…_restore_task.sql`), desde el histórico, donde sale «Cancelada» el día en que se canceló, con «Reactivar» en su menú de tres puntos (US-63); una tarea cancelada ya no se marca, ni entera ni por partes: lo rechaza el trigger `reject_cancelled_task` (22023), aunque otro dispositivo tenga la lista sin poner al día; en el histórico salen sus vueltas hasta ese día (`listTasks({ includeCancelled: true })` y `historyDays()`).
- `task_parts`: las partes, cada una con su **peso** en %; los de una tarea suman 100. Las **quitadas** (US-51) se marcan con su fecha (`archived_on`), **no se borran**: dejan de salir y de contar (para la suma de 100 y para dar la vuelta por terminada), y conservan sus partes hechas.
- `task_rounds`: las **vueltas** terminadas. Cada una tiene cuándo empieza (vacío en las puntuales), cuándo se acaba el plazo (vacío en las de «cada N días» y las puntuales), para cuándo era (`due_on`, US-58: en las de cada N días, el día elegido para la próxima vez o, si no, el que tocaba; en las puntuales, su fecha; vacío en las de fin de semana; lo pone el trigger `set_task_round_due_on` al apuntarla, migración `…_round_detail.sql`), si se saltó a propósito (`skipped`, US-49) y el día en que se completó, que pone siempre la base de datos: hoy; con «Marcar en otro día» (US-46), el día elegido, con la función `complete_task_on`, que comprueba que no pise otras vueltas (los mismos límites que `earliestDoneOn()` de `src/domain/done-on.ts`) y apunta también las partes que faltan (migración `…_complete_task_on.sql`); o, en una tarea con partes, el de la última parte hecha (US-59, ver `task_part_completions`). Las vueltas que nadie marca no tienen fila. **Saltar una vuelta** (US-49, «Saltar esta vez») lo hace la función `skip_round`: la apunta hoy como una vuelta terminada más, con `skipped`, así que la siguiente se cuenta como si se hubiera hecho (y se vacía `next_due_on`); solo si ya toca o va con retraso, no en una puntual (se cancela) ni en una cancelada (22023); la app no puede escribir `skipped` directamente (migración `…_skip_round.sql`). En la app, `canSkip()` y `nextDueAfterSkip()` de `src/domain/skip.ts`, y en el histórico sale como «Saltada». La última vuelta completada de una tarea se deshace desde el histórico (US-43, «No la hice» en el menú de tres puntos de la entrada, US-63) con la función `undo_round`, que la borra con sus partes marcadas ese día (el último día en que se hizo una de las que siguen en la tarea: las de una parte quitada se conservan; migraciones `…_undo_round.sql` y `…_complete_parts_on.sql`), solo hasta 7 días después del día en que se hizo (si no, 22023, como si hubiera cambiado en otro dispositivo; migración `…_undo_round_within_a_week.sql`); una vuelta saltada se deshace igual («No la salté»), pero sin borrar sus partes hechas (migración `…_skip_round.sql`); en `src/domain/history.ts`, la entrada que se puede deshacer lleva `undo`: la última de su tarea (por `lastCompletedOn`), de hace 7 días o menos (`UNDO_DAYS` y `withinUndoDays()`, que la pantalla vuelve a mirar con el día de hoy al día) y, en una puntual, si ninguna otra tarea de la lista tiene su nombre. El menú de tres puntos es `src/components/ActionMenu.tsx`, el mismo de «Qué toca» (`TaskMenu`).
- `task_part_completions`: las **partes hechas** de cada vuelta (US-39), con la vuelta (cuándo empieza y su plazo, como en `task_rounds`), el día en que se hicieron y el peso de la parte al acabar la vuelta (el que tenía al hacerse o, si se cambian los pesos en esa misma vuelta, el nuevo, US-31); el día y el peso los pone siempre la base de datos. Cuando están hechas todas las partes de una tarea, la base de datos apunta sola la vuelta en `task_rounds`, con el día de la última parte hecha (US-59: el trigger `complete_round_when_all_parts_done`, `security definer` porque la app no puede escribir ese día; migración `…_complete_parts_on.sql`). Con «Marcar en otro día» (US-46), en una tarea sin partes, `complete_task_on` apunta la vuelta con el día elegido (y, si se le llama con partes, también las que faltan; migración `…_complete_task_on.sql`); en una con partes (US-59), la app usa `complete_parts_on`, que apunta las partes elegidas (al menos una) ese día, con los mismos límites menos uno: puede ser anterior al de otra parte ya hecha (`earliestPartDoneOn()` de `src/domain/done-on.ts`). La app solo puede leer y apuntar (migración `…_task_part_completions.sql`); deshacer una parte hecha de la vuelta en curso (US-44) lo hace la función `undo_part_completion`, solo en una vuelta abierta (sin terminar y con plazo) y de una tarea no cancelada (22023; migraciones `…_undo_part_completion.sql` y `…_code_review_fixes.sql`). Una parte (`task_parts`) que se ha hecho alguna vez no se puede borrar, ni como administrador: quitar una parte es archivarla, no borrarla (migración `…_keep_part_completions.sql`).
- `task_part_periods` (US-58): el **nombre y el peso de antes** de cada parte, con el día en que dejaron de valer (`ends_on`), como `task_frequency_periods` con las frecuencias. Los guarda el trigger `keep_task_part_period` de `task_parts` al cambiar el nombre, la clave o el peso (con `rename_task`, `set_task_parts` o lo que sea); si se cambia dos veces el mismo día, vale lo de antes del primero. La app solo puede leerla (migración `…_round_detail.sql`). El histórico lee las partes hechas de la vista `history_part_completions` (con `security_invoker`, así que valen las reglas RLS de sus tablas), que da cada una con el día en que se quitó la parte, el día en que se completó su vuelta y el día en que se hizo (US-59, migración `…_part_completion_days.sql`): así las vueltas y sus partes llegan en una sola consulta.
- **El estado de una vuelta** (completada, parcial con su %, no completada, saltada) **se calcula en `src/domain/`** (el progreso de la vuelta en curso, en `progress.ts`), no se guarda: así el cierre de la vuelta (el sábado, para las de fin de semana) no necesita ningún proceso automático. **El histórico** (US-31) lo da `historyDays()` de `src/domain/history.ts`: las completadas, las saltadas (el día en que se saltaron, US-49) y las parciales salen de lo guardado (`task_rounds` y `task_part_completions`), cada vuelta como se veía en la lista al acabar: con el peso de sus partes hechas al acabar y sin las que se quitaron en esa vuelta (`archived_on`); las no completadas, de las vueltas de fin de semana ya pasadas según el calendario de la tarea (`pastWeekendRounds()` de `frequency.ts`): el que tiene ahora y el de cada frecuencia que tuvo antes, en los días en que valió (`task_frequency_periods`, US-53). **El detalle de cada vuelta** (US-58, `detail` de cada entrada) también: para cuándo era, el día en que se hizo y sus partes como eran el día en que acabó la vuelta (el día en que se terminó o el último de su plazo): las que existían ese día (`created_at` en Madrid y `archived_on`), con el nombre y el peso de ese día (`task_part_periods`) o, si se hicieron, el peso guardado al hacerlas, y el día en que se hizo cada una (US-59; también en las partes de «Qué toca», `roundProgress()`; el histórico lo muestra con `src/features/history/PartDone.tsx`, «✓ sáb 5 dic», y «Qué toca», debajo del nombre de la parte, junto a su círculo verde, US-65). En una completada salen solo sus partes hechas (si no tiene ninguna guardada, porque se marcó entera antes de la US-39, todas, como hechas). **La vuelta en curso de una tarea cancelada** (US-40) se cierra en la entrada «Cancelada» del día en que se canceló, con su detalle: la de `currentRound()` ese día, si había empezado o tenía partes hechas (las de `partCompletions` de la tarea, de `listTasks()`); ya no sale como parcial al acabar su plazo.
- Las tareas por defecto (US-27) las crea la base de datos al crear el hogar, como el hogar mismo, con su clave `default_key` (migración `…_default_task_keys.sql`, US-52).
- **Las tareas nuevas** (US-33) se crean con la función `create_task`, que guarda la tarea y sus partes de una vez. La app no puede insertar directamente en `tasks` ni en `task_parts`. Los pesos de las partes de una tarea **suman 100**: lo comprueba la base de datos al final de cada transacción (migración `…_create_tasks.sql`).
- **Renombrar una tarea y sus partes** (US-54) lo hace la función `rename_task`, que quita la clave `default_key` a lo renombrado (deja de traducirse); la app no puede escribir los nombres directamente. Renombrar es escribir algo distinto de lo que se ve en el idioma elegido (`validateRename()` de `src/domain/rename-task.ts`). **No hay dos tareas con el mismo nombre** en un hogar: lo comprueban `create_task` y `rename_task` (sin distinguir mayúsculas ni espacios, solo entre las que salen en la lista, sin las canceladas ni las puntuales ya hechas como puntuales, con su vuelta sin fecha, y con el nombre guardado, no el traducido), y la app antes de guardar (`taskNameError()`); no un índice único, para no fallar con las repetidas de antes. Las partes sí pueden repetirse (migración `…_rename_task.sql`).
- **Cambiar las partes de una tarea** (US-51) lo hace la función `set_task_parts`, de una vez: los pesos de las que siguen y el nombre de las renombradas (que pierden la clave `default_key`, como con `rename_task`), las nuevas al final y las demás se archivan; la app no puede escribir en `task_parts` directamente. Recibe la vuelta en curso, como al marcar una parte: si al quitar partes ya están hechas todas las que quedan (al menos una), apunta la vuelta como terminada hoy; si se quitan todas, no. Recibe también las partes que veía el formulario: si se han cambiado en otro dispositivo, no guarda nada (así no se quita sin avisar una parte añadida en el otro). Pone también el peso nuevo a las partes ya hechas en la vuelta en curso, para el histórico, si sigue abierta: sin terminar y con el plazo sin acabar, porque la vuelta la manda la app (US-31, migración `…_round_part_weights.sql`). Una parte archivada no se puede marcar ni renombrar (migraciones `…_edit_task_parts.sql` y `…_edit_task_part_names.sql`). En la app, las partes de los dos formularios (tarea nueva y «Cambiar partes») son el componente `PartsFields.tsx`, y su lógica, `validateParts()` de `src/domain/new-task.ts` y `validatePartsChange()` de `src/domain/edit-parts.ts`.
- **La fecha de una puntual** (US-38) se pone al crearla (`create_task`) o después con la función `set_task_due_on`, que también la cambia o la quita; la app no puede escribir la columna directamente. Siempre hoy (en Madrid) o un día futuro: lo comprueban las dos funciones, no un `check` de la tabla, porque una fecha ya pasada es justo la de una puntual retrasada (migración `…_one_off_due_on.sql`). La vuelta de una puntual sigue sin fecha (`starts_on` vacío): así, al cambiar la fecha, no se pierden sus partes hechas. `set_task_due_on` solo la da por hecha si tiene esa vuelta sin fecha: las de la frecuencia de antes (US-53) no cuentan (migración `…_code_review_fixes.sql`). Cuándo toca lo da `dueDate()` de `src/domain/frequency.ts`.
- **Cuándo toca la próxima vez una de cada N días** (US-41) se cambia con la función `set_task_next_due_on` (hoy o un día futuro, como la fecha de una puntual; si ya se ha hecho hoy, desde mañana), que lo guarda en `next_due_on`; la app no puede escribir la columna directamente. Vale solo para la vuelta en curso: al apuntarse una vuelta en `task_rounds`, un trigger la vacía, y la siguiente se cuenta otra vez desde el día en que se hizo. La vuelta sigue empezando el día que le tocaba (la última vez más N días, o el día en que se creó), para no perder sus partes hechas; el día elegido lo da `dueDate()` (migración `…_interval_next_due_on.sql`). Al crear una tarea de cada N días (US-50), `create_task` guarda en esa misma columna el día en que toca la primera vez, con el argumento de la fecha de las puntuales, `task_due_on` (migración `…_interval_first_due_on.sql`).
- **Cambiar la frecuencia** (US-53) lo hace la función `change_task_frequency`, que guarda la de antes en `task_frequency_periods` (con los días en que valió, para el histórico; la app solo puede leerla) y pone desde qué día cuenta la nueva en `frequency_changed_on` (hoy, pero nunca en un día que ya tiene vuelta guardada, como una de cada N días hecha antes de tiempo: como pronto, el siguiente, migración `…_code_review_fixes.sql`; si la vuelta en curso estaba a medias, el sábado de este finde cuando sus partes pasan a una de fin de semana, o después de ella cuando no pueden pasar), quitando lo de la de antes (el finde movido, US-42, la fecha de la puntual y el día elegido para la próxima vez, US-41): en `src/domain/frequency.ts`, la frecuencia cuenta desde ese día (`frequencySince`) en lugar de desde el día en que se creó, así que empieza sin retraso, como una tarea nueva (US-48). Si la vuelta en curso estaba a medias, la frecuencia nueva empieza con ella y sus partes hechas: la función recibe la vuelta que muestra la app (como `set_task_parts`) y pasa sus partes hechas a la vuelta nueva (la de este finde, la de ahora en las de cada N días o la sin fecha de una puntual), con la misma regla que `weekendCarryStart()` de `src/domain/change-frequency.ts`; si no se puede (a fin de semana, con partes hechas antes de este finde, este finde ya hecho o una de esas partes ya hecha en la vuelta de este finde; a cada N días, si ya está hecha en la vuelta a la que pasaría), la nueva empieza después y las partes se quedan en la de antes (migración `…_keep_half_done_round_on_frequency_change.sql`). La función devuelve también la última vez que se hizo, porque de una puntual la app no la tiene. En las de cada N días, si la próxima desde la última vez ya ha pasado, toca hoy (`next_due_on`). Una puntual ya hecha no se cambia, y en una puntual `lastCompletedOn` es el día en que se hizo como puntual (su vuelta sin fecha): la lee así `storage/`, para que una tarea hecha con otra frecuencia y pasada a puntual siga en la lista. La última vuelta con cualquier frecuencia está en `lastRoundOn` (`src/domain/task.ts`): con ella, `canMarkDone()` y `earliestDoneOn()` no ofrecen un día que ya tiene vuelta guardada, aunque sea de la frecuencia de antes. En el histórico, de una frecuencia que dejó de valer solo salen como no completadas las vueltas que ya habían pasado de plazo. La app no puede escribir esas columnas directamente (migración `…_change_task_frequency.sql`). En la app, las frecuencias de los dos formularios (tarea nueva y «Cambiar frecuencia») son el componente `FrequencyFields.tsx`, y su lógica, `validateFrequency()` de `src/domain/new-task.ts` y `validateFrequencyChange()` de `src/domain/change-frequency.ts`.
- **Mover una tarea de fin de semana** (US-42) lo hace la función `move_weekend_task`, a un sábado del finde actual o posterior: en las semanales guarda ese sábado en `weekly_start_on` (desde él vuelven a tocar cada finde); en las de cada 15 días, en `biweekly_start_on`, que mueve todo su calendario. Como el primer finde de una tarea nueva (US-48), en `src/domain/frequency.ts` la vuelta no empieza antes de ese sábado. La vuelta movida es otra, así que empieza con todas sus partes por hacer (migración `…_move_weekend_task.sql`).
- `tasks` y `task_parts` existen desde la migración `…_tasks.sql` (US-27), `task_rounds` desde `…_task_rounds.sql` (US-30), `task_part_completions` desde `…_task_part_completions.sql` (US-39), `task_frequency_periods` desde `…_change_task_frequency.sql` (US-53) y `task_part_periods` desde `…_round_detail.sql` (US-58).
- **«Hoy» es el día de Madrid**, en la base de datos (`(now() at time zone 'Europe/Madrid')::date`) y en la app (`useToday()` de `src/hooks/use-today.ts`, que se actualiza al volver a la app, cada minuto y con `checkToday()`, cuando la base de datos rechaza un día porque acaba de cambiar, US-47; al volver, también se vuelven a pedir la lista y el histórico, US-55, en `use-tasks.ts` y `use-history.ts`, y, si no se pudo cargar, el hogar, US-62, en `HomeScreen.tsx`), aunque el dispositivo esté en otra zona horaria. La app es para la casa de Sol; si algún día hay usuarios en otras zonas, se revisa.
- **El usuario nunca ve horas.** Si alguna vez se muestra una (por ejemplo, de `created_at`), se convierte a la hora de Madrid.
- **El motor de frecuencias** está en `src/domain/frequency.ts`: `currentRound()` da la vuelta actual o la siguiente de una tarea (desde cuándo toca y hasta cuándo hay plazo), `dueStatus()` si va retrasada (y cuántos días), toca hoy o más adelante, y `dueBadge()` la etiqueta de color de cada tarjeta (US-64): «42 días de retraso» (con «Tocaba el …» al lado), «Toca hoy», «Toca este finde», «Mié 9 dic · En 3 días» o «Sin fecha». El orden de la lista (US-29) está en `src/domain/agenda.ts`.
- Los días se guardan como **fecha local sin hora** (`date` en PostgreSQL, `'YYYY-MM-DD'` en TypeScript), nunca como `Date` con hora. «Hoy», «ayer» y «cada 30 días» son días, y así se evitan errores de zona horaria y cambio de hora.
- Llegar a la fecha prevista **nunca** marca una tarea como hecha.

### Base de datos

- **Todo cambio en la base de datos es una migración** en `supabase/migrations/` (`npx supabase migration new <nombre-en-ingles>`). Nunca se cambian tablas a mano en el panel de Supabase.
- **Una migración ya fusionada en `main` no se edita:** se corrige con otra nueva.
- Cada migración que crea tablas incluye su RLS, sus políticas y los permisos de cada rol (`anon`, `authenticated`) en el mismo archivo, con comentarios en español.
- Las funciones `security definer` llevan `set search_path = ''` y nombres de tabla con esquema (`public.households`).
- En local: `npx supabase db reset` aplica todas las migraciones desde cero. En la nube hay dos proyectos de Supabase, **producción** y **pruebas** (el de los despliegues de prueba de Vercel), y las aplica Sol desde la rama del PR: `npm run db:push:pruebas` al abrirlo y `npm run db:push:produccion` justo antes de fusionar (ver README, «Puesta en producción»). Avísale en el pull request cuando haya una migración nueva. Para preparar datos de una prueba a mano, `docs/test-data.md`.

## Cómo trabajar con Sol

*`AGENTS.md` (para Codex) copia este apartado y remite a este archivo: si cambia uno, hay que cambiar el otro.*

- **Con Sol se habla siempre en castellano:** respuestas, resúmenes, propuestas y preguntas, aunque el entorno o las herramientas den el texto en inglés.
- **Nada se ejecuta sin la confirmación explícita de Sol.** Antes de cambiar archivos, se propone qué se va a hacer y se espera a que diga que sí.
- **Borradores:** Claude puede hacer commit y subir los cambios a la **rama de trabajo** en cualquier momento, para no perderlos si la sesión se reinicia. Esos commits son borradores: se pueden corregir o deshacer.
- **Nunca sin el ok de Sol:** subir a `main`, abrir, cambiar o fusionar pull requests, tocar issues, Supabase o Vercel, ni empezar una rama nueva para algo que Sol no ha pedido.
- Antes de abrir el pull request, Sol ve el resumen y lo que entra (✋), como hasta ahora.
- El aviso automático del entorno que pide hacer commit no cuenta como confirmación de nada.
- **Si Sol pide opinión, una propuesta o una explicación, se responde solo con eso.** No se implementa nada aunque la respuesta parezca obvia.
- Una confirmación vale para lo que se propuso, no para lo siguiente: cada paso nuevo necesita la suya.

## Flujo de trabajo de una historia

Cada historia sigue este orden, con las skills y los agentes de `.claude/`. Los puntos marcados con ✋ **esperan la confirmación de Sol** antes de seguir.

1. **`implement-story`**: leer la historia y sus criterios, y presentar un **plan breve**: qué cambia en la base de datos, en `domain/`, en `storage/` y en las pantallas, qué prueba cubre cada criterio y qué queda fuera. ✋
2. **Rama** `feature/us-xx-…` desde `main`.
3. **`new-migration`**, si cambia la base de datos: la migración, su RLS y su prueba de integración.
4. **`write-tests`**: las pruebas de cada criterio, **antes** del código, y comprobar que fallan.
5. **El código**, por capas: `domain/`, luego `storage/`, luego `features/`.
6. **Comprobar:** `npm test`, `npm run test:integration`, `npm run build` y `npm run test:e2e`.
7. **Dos revisiones independientes de la rama**, con dos agentes: **`code-reviewer`** (el código, las pruebas y la base de datos) y **`docs-reviewer`** (que la documentación cuente lo mismo que el código). Se arreglan los bloqueantes y los importantes de los dos; las sugerencias se comentan con Sol.
8. **Resumen para Sol** de lo hecho y de lo que encontró cada revisor, por separado. ✋
9. **`open-pr`**: commit, subir la rama y abrir el pull request con «Cómo probarlo a mano». Usa **`release-check`** para la sección «⚠️ Antes de fusionar»: lo que Sol tiene que hacer en Supabase o Vercel.
10. **Sol** lo prueba a mano y lo fusiona. Claude nunca fusiona.

Para un cambio pequeño fuera de una historia, como un texto o un arreglo, el mismo principio: proponer, esperar el sí, hacer, comprobar y pedir confirmación antes del commit y el pull request.

**Otras skills:**
- **`new-story`**: cuando Sol describe algo que quiere en la app, para convertirlo en una historia de usuario de `docs/user-stories.md` que cumpla **INVEST**, con su ok antes de escribirla.
- **`sync-issues`**: cuando cambian las historias de `docs/user-stories.md`, para que los issues de GitHub digan lo mismo.
- **`release-check`**: antes de fusionar, o cuando Sol pregunta qué hay que configurar fuera del código.
- **`create-skill`**: para proponer, crear o mejorar skills y agentes. Se registran aquí, no en el CHANGELOG.

## Convenciones

- **Nombres técnicos en inglés:** carpetas, archivos, variables, funciones, tipos, tablas, columnas y variables CSS. Carpetas y archivos que no son componentes, en `kebab-case` (`task-form`, `api-client`). Componentes React en `PascalCase.tsx`.
- **En español:** la documentación (README, CHANGELOG, este archivo) y los comentarios. Los textos que ve el usuario, en castellano y en inglés (ver «Idiomas»).
- **Commits:** [Conventional Commits](https://www.conventionalcommits.org/) con el tipo en inglés y la descripción en español: `feat: marcar una parte como hecha`, `fix: …`, `docs: …`, `refactor: …`, `chore: …`, `test: …`.

## Pruebas

El detalle está en `tests/README.md`. Lo esencial:

- **Una historia no está terminada sin pruebas automáticas** que cubran sus criterios de aceptación. Las historias están en `docs/user-stories.md`, y su issue de GitHub está enlazado en la tabla de resumen de ese archivo.
- **E2E:** un archivo por historia con su ID (`tests/e2e/us-01-sign-in.spec.ts`), una prueba por criterio de aceptación como mínimo, con el nombre en español.
- **Unitarias:** toda la lógica de `src/domain/` lleva pruebas, en la misma ruta (`src/domain/frequency.ts` → `tests/unit/domain/frequency.test.ts`). Las fechas, con casos límite: fin de mes, años bisiestos, cambio de hora.
- **Integración:** cada tabla nueva lleva una prueba de que un usuario **no** puede leer ni modificar los datos de otro hogar.
- **Fallos:** primero la prueba que reproduce el fallo, luego el arreglo.
- Las pruebas e2e se ejecutan contra la versión compilada (`npm run preview`, puerto 4173), no contra el servidor de desarrollo.
- La CI (`.github/workflows/ci.yml`) arranca Supabase en local y lo ejecuta todo en cada pull request. Un pull request en rojo no se fusiona.

### Prueba manual de aceptación

Además de las automáticas, Sol prueba cada historia a mano en el despliegue de prueba de Vercel del pull request (sobre todo en el móvil) antes de fusionarlo. Por eso **cada pull request de una historia incluye una sección «Cómo probarlo a mano»**, con pasos concretos y numerados, y qué debería verse en cada uno. Si encuentra un fallo, primero la prueba automática que lo reproduce y luego el arreglo.

## Comandos

El entorno de desarrollo es el **dev container** (`.devcontainer/`), que construye el mismo `Dockerfile` que `docker-compose.yml` (Node 22, la misma versión que Vercel). No usa Compose porque las versiones recientes rechazan el Dockerfile temporal que genera la extensión de VS Code. Dentro del dev container los comandos son los de `npm` directamente: `npm run dev`, `npm test`, `npm run build`, `npm install X`.

Desde fuera del contenedor, con Docker Compose (sin Supabase local: solo la app, las unitarias, la compilación y las e2e `app-shell` y `app-update`; para la base de datos y el resto de las e2e, el dev container):

```
docker compose up --build              # arranca Vite en http://localhost:5173
docker compose exec app npm test       # pruebas unitarias (Vitest)
docker compose exec app npm run build  # comprobación de tipos + compilación
docker compose exec app npm install X  # añadir una dependencia
docker compose up --build -V           # tras cambiar dependencias
```

Sin Docker, los mismos scripts con `npm` directamente (`npm run dev`, `npm test`, `npm run build`).

Supabase en local (dentro del dev container, que trae Docker dentro):

```
npx supabase start          # arranca Supabase local (API 54321, Studio 54323, buzón de pruebas 54324)
npm run env:local           # crea .env con la URL y la clave del Supabase local
npm run test:integration    # pruebas de la base de datos (necesitan Supabase arrancado)
npx supabase db reset       # aplica las migraciones desde cero
npx supabase stop           # para Supabase
```

- La versión de Node se fija en tres sitios que deben coincidir: `Dockerfile` (`node:22-slim`), `package.json` (`engines`, que es lo que lee Vercel) y `.nvmrc`.
- `node_modules` del contenedor es independiente del de tu ordenador. No lo mezcles.
- El dev container y `docker compose up` usan el puerto 5173: no los arranques a la vez.
- Si cambias `docker-compose.yml` o el `Dockerfile`, comprueba que siguen funcionando las dos formas de arrancar.

- Playwright está fijado a una versión exacta en `package.json` porque su navegador va dentro de la imagen de Docker: si se actualiza, hay que reconstruir la imagen (o el dev container).

Antes de dar un cambio por terminado: `npm test`, `npm run test:integration`, `npm run build` y `npm run test:e2e` deben pasar.

## Secretos y variables de entorno

- **Nunca** escribas claves, contraseñas ni tokens en el código. Usa variables de entorno.
- `.env` nunca se sube a Git. `.env.example` sí, con valores de ejemplo, y se actualiza cada vez que se añade una variable.
- Todo lo que lleva el prefijo `VITE_` acaba en el navegador y es **público**. Solo pueden ir ahí la URL de Supabase y la clave `anon`.
- La clave `service_role` de Supabase **nunca** va en el frontend, ni en `.env` con `VITE_`, ni en Vercel con ese prefijo. Si alguna vez hace falta, será en una función de servidor.
- En producción, las variables se configuran en el panel de Vercel.

## CHANGELOG

Mantén `CHANGELOG.md` al día **en el mismo commit** que el cambio:

- Añade la entrada en `## [Unreleased]`, en la sección que corresponda al tipo de commit: `feat:` → Added, `fix:` → Fixed, `refactor:`/`chore:` → Changed, lo que se elimina → Removed.
- Explica **qué** cambió y **por qué**, pensando en quien lo lea dentro de unos meses. No copies el mensaje del commit.
- El CHANGELOG cuenta los **cambios en la app**: lo que puede hacer el usuario, cómo se guardan los datos, cómo se despliega. Las decisiones de arquitectura o de producto también van, aunque no cambien código.
- **No van** los cambios en la forma de trabajar: reglas de este archivo, skills, agentes, flujo de ramas o de pull requests, issues.
- No hace falta entrada para cambios que no afectan a nadie (erratas, formato).

## Nunca

- Desactivar RLS o crear una tabla sin políticas.
- Subir `.env` o cualquier clave real.
- Hacer que `domain/` dependa de React, Supabase o el navegador.
- Saltarse o desactivar una prueba para que pase la compilación.
- Guardar fechas de días como timestamps con hora.
