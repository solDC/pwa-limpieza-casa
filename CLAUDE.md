# CLAUDE.md

Contexto para la IA que trabaja en este repositorio. Léelo antes de cambiar nada.

## Qué es

PWA para organizar las tareas de mantenimiento del hogar: qué toca hoy, qué se ha retrasado y cuánto llevas de cada tarea. El detalle del producto y del modelo de tareas está en el `README.md`; las historias, por *milestone* (MVP, MMP, MLP, Multicasa y próximas versiones) y con su estado, en `docs/user-stories.md`.

**Estado:** MVP y MMP terminados (versión 1.0.0). El encargo del rediseño de la interfaz (US-35, «Hogar tranquilo») está en `docs/design/hogar-tranquilo.md`. Qué historias están hechas y cuáles quedan lo dice **solo** la columna «Estado» de las tablas de `docs/user-stories.md`: no se repite aquí, para que no se desfase.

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
├── hooks/       Hooks comunes a varias pantallas (useToday, useDismissable, useBackToClose, useFocusAfterSaveError).
├── assets/      Imágenes que importa la app (el logo).
└── i18n/        Los textos de las pantallas en castellano y en inglés, y el idioma elegido.

tests/
├── unit/        Vitest. Lógica pura de src/domain/. Misma ruta que el código.
├── integration/ Vitest. Base de datos: tablas y reglas RLS, contra Supabase local.
└── e2e/         Playwright. La app en un navegador: criterios de aceptación de cada historia.
```

### Reglas de dependencias

- `domain/` **no importa** React, Supabase, `storage/`, `features/` ni APIs del navegador. Recibe datos y devuelve datos. Así se prueba de forma aislada.
- ESLint (`npm run lint`, `eslint.config.js`) comprueba estas reglas de `domain/` y que solo `storage/` importe Supabase, además de las reglas de los hooks de React.
- `features/` usa `domain/` para la lógica, `storage/` para leer y guardar y `components/` y `hooks/` para las piezas comunes. No llama a Supabase directamente.
- Un componente va en `components/` cuando lo usan **dos o más pantallas**, y un hook, en `hooks/`; si solo lo usa una, se queda en su carpeta de `features/`.
- `storage/` traduce entre las filas de la base de datos (`snake_case`) y los tipos de `domain/` (`camelCase`). Los fallos los lanza como `AppError` con un código (`src/domain/errors.ts`), no con una frase: el texto lo pone la pantalla en el idioma elegido. Para un fallo inesperado, cada pantalla dice cuál es el suyo (`errorCode(error, 'tasksLoad')`). Al guardar, los de una sesión caducada (PGRST301 y PGRST303 de PostgREST, o 42501, sin sesión) son siempre `sessionExpired`, en `throwOnError()` de `src/storage/errors.ts` (US-47); al cargar (el hogar, la lista o el histórico), `throwOnLoadError()` los da como `sessionExpiredLoad`, que sale con «Volver a entrar» (`src/components/SignInAgainButton.tsx`) en lugar de «Volver a intentar».

### Idiomas (US-52)

- La app está en **castellano e inglés**. La primera vez sale en el idioma del dispositivo (castellano si es castellano; si no, inglés); después, en el que se elija, que se guarda en el dispositivo.
- **Ningún texto que ve el usuario se escribe directamente en un componente.** Los de las pantallas van en `src/i18n/messages.ts`, en los dos idiomas, y se leen con `useLanguage()`. Los que dependen de la lógica (cuándo toca, frecuencias, fechas, avisos del formulario) los da `src/domain/`, que recibe el idioma como parámetro, siempre obligatorio: sin idioma por defecto, para que no se quede ningún texto en castellano por un olvido.
- **Las tareas por defecto** y sus partes llevan una clave (`default_key`); `taskDisplayName()` las muestra en el idioma elegido. Las que añade el usuario se ven como las escribió, y también las que renombra (US-54), que pierden la clave.
- **El email para entrar** sale en el idioma guardado en la cuenta (`lang` en los datos del usuario de Supabase Auth), que la app pone al día al entrar. La plantilla es una sola, con las dos versiones.

### Modelo de datos

**El detalle está en `docs/data-model.md`:** cada tabla, la función que la escribe, sus reglas y su migración. Léelo antes de tocar la base de datos o la lógica de las vueltas, y ponlo al día en el mismo commit. Los conceptos (tarea, partes, vuelta, frecuencias) están en «Conceptos» de `docs/user-stories.md`.

| Tabla | Qué guarda | Cómo la escribe la app | Desde |
|---|---|---|---|
| `households`, `household_members` | El hogar y quién es miembro | No la escribe: la base de datos crea el hogar (y sus tareas por defecto) al darse de alta | `…_households.sql` (US-02) |
| `tasks` | Cada tarea: frecuencia, fechas, `cancelled_on` | Solo con funciones: `create_task`, `rename_task`, `cancel_task`, `cancel_tasks`, `restore_task`, `set_task_due_on`, `set_task_next_due_on`, `change_task_frequency`, `move_weekend_task` | `…_tasks.sql` (US-27) |
| `task_parts` | Las partes, con su peso; las quitadas, con `archived_on` | Solo con funciones: `create_task`, `set_task_parts`, `rename_task` | `…_tasks.sql` (US-27) |
| `task_rounds` | Las vueltas terminadas o saltadas | Al marcar, la inserta; también `complete_task_on`, `skip_round` y `set_task_parts`, y un trigger al hacer todas las partes; la borra `undo_round` | `…_task_rounds.sql` (US-30) |
| `task_part_completions` | Las partes hechas de cada vuelta, con su día y su peso | Al marcar una parte, la inserta; también `complete_parts_on`, `complete_task_on`, `set_task_parts` y `change_task_frequency`; las borran `undo_part_completion` y `undo_round` | `…_task_part_completions.sql` (US-39) |
| `task_frequency_periods` | Las frecuencias de antes, con los días en que valieron | Solo la lee (la escribe `change_task_frequency`) | `…_change_task_frequency.sql` (US-53) |
| `task_part_periods` | El nombre y el peso de antes de cada parte | Solo la lee (la escribe un trigger) | `…_round_detail.sql` (US-58) |

**Reglas que no se pueden olvidar:**
- **Todo cuelga del hogar, no del usuario**, para poder compartirlo en el futuro (ver «Visión» en `docs/user-stories.md`).
- **No se borra nada que cuente para el histórico:** las tareas canceladas (`cancelled_on`), las partes quitadas (`archived_on`) y las partes hechas se conservan, salvo al deshacerlas («No la hice» o deshacer una parte).
- **La app nunca escribe directamente** las columnas con reglas (nombres, fechas de la tarea, frecuencias, partes, `skipped` y el día en que se hizo): lo hace con funciones (`rpc`), que comprueban las reglas. La vuelta (`starts_on`, `due_by`) sí la manda la app al marcar.
- Los pesos de las partes de una tarea **suman 100**: lo comprueba la base de datos al final de cada transacción.
- **El estado de una vuelta** (completada, parcial, no completada, saltada) **se calcula en `src/domain/`**, no se guarda: el cierre de una vuelta no necesita ningún proceso automático.
- **«Hoy» es el día de Madrid**, en la base de datos (`(now() at time zone 'Europe/Madrid')::date`) y en la app (`useToday()` de `src/hooks/use-today.ts`, que se actualiza al volver a la app, cada minuto y con `checkToday()`, cuando la base de datos rechaza un día porque acaba de cambiar, US-47; al volver, también se vuelven a pedir la lista y el histórico, US-55, en `use-tasks.ts` y `use-history.ts`, y, si no se pudo cargar, el hogar, US-62, en `HomeScreen.tsx`), aunque el dispositivo esté en otra zona horaria. La app es para la casa de Sol; si algún día hay usuarios en otras zonas, se revisa.
- **El usuario nunca ve horas.** Si alguna vez se muestra una (por ejemplo, de `created_at`), se convierte a la hora de Madrid.
- Los días se guardan como **fecha local sin hora** (`date` en PostgreSQL, `'YYYY-MM-DD'` en TypeScript), nunca como `Date` con hora. «Hoy», «ayer» y «cada 30 días» son días, y así se evitan errores de zona horaria y cambio de hora.
- Llegar a la fecha prevista **nunca** marca una tarea como hecha.

**Mapa de `src/domain/`:**
- **El motor de frecuencias** está en `src/domain/frequency.ts`: `currentRound()` da la vuelta actual o la siguiente de una tarea (desde cuándo toca y hasta cuándo hay plazo), `dueStatus()` si va retrasada (y cuántos días), toca hoy o más adelante, y `dueBadge()` la etiqueta de color de cada tarjeta (US-64): «42 días de retraso» (con «Tocaba el …» al lado), «Toca hoy», «Toca este finde», «Mié 9 dic · En 3 días» o «Sin fecha». El orden de la lista (US-29) y el resumen de cuántas van con retraso, tocan hoy y más adelante (`agendaSummary()`, US-70) están en `src/domain/agenda.ts`.
- **El histórico:** `history.ts` (`historyDays()`, `canUndo()`), con el detalle de cada vuelta en `round-detail.ts` y sus textos en `history-text.ts`; el progreso de una vuelta, en `progress.ts` (ver `docs/data-model.md`).
- **Cada formulario, su lógica:** `new-task.ts` (tarea nueva, partes y frecuencia), `rename-task.ts`, `edit-parts.ts`, `change-frequency.ts`, `done-on.ts` (marcar en otro día), `skip.ts` (saltar). Los días, en `dates.ts`; los códigos de error, en `errors.ts`; el idioma, en `language.ts`; los tipos, en `task.ts`.

### Base de datos

- **Todo cambio en la base de datos es una migración** en `supabase/migrations/` (`npx supabase migration new <nombre-en-ingles>`). Nunca se cambian tablas a mano en el panel de Supabase.
- **Una migración ya fusionada en `main` no se edita:** se corrige con otra nueva.
- Cada migración que crea tablas incluye su RLS, sus políticas y los permisos de cada rol (`anon`, `authenticated`) en el mismo archivo, con comentarios en español.
- Las funciones `security definer` llevan `set search_path = ''` y nombres de tabla con esquema (`public.households`).
- En local: `npx supabase db reset` aplica todas las migraciones desde cero. En la nube hay dos proyectos de Supabase, **producción** y **pruebas** (el de los despliegues de prueba de Vercel), y las aplica Sol desde la rama del PR: `npm run db:push:pruebas` al abrirlo y `npm run db:push:produccion` justo antes de fusionar (ver README, «Puesta en producción»). Avísale en el pull request cuando haya una migración nueva, con el paso a paso entero de la plantilla de `open-pr` (traer la rama con `git fetch origin <rama>` y `git switch -C`, el `db:push` y cómo comprobarlo), sin resumirlo. Para preparar datos de una prueba a mano, `docs/test-data.md`.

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
6. **Comprobar:** `npm run lint`, `npm test`, `npm run test:integration`, `npm run build` y `npm run test:e2e`.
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

El entorno de desarrollo es el **dev container** (`.devcontainer/`), que construye el mismo `Dockerfile` que `docker-compose.yml` (Node 22, la misma versión que Vercel), sin pasar por Compose, porque sus versiones recientes rechazan el Dockerfile temporal que genera la extensión de VS Code. Dentro, los comandos son los de `npm` directamente: `npm run dev`, `npm run lint`, `npm test`, `npm run build`, `npm install X`. Con Docker Compose desde la terminal o sin Docker, ver «Cómo ejecutarlo» en el README.

Supabase en local (dentro del dev container, que trae Docker dentro):

```
npx supabase start          # arranca Supabase local (API 54321, Studio 54323, buzón de pruebas 54324)
npm run env:local           # crea .env con la URL y la clave del Supabase local
npm run test:integration    # pruebas de la base de datos (necesitan Supabase arrancado)
npx supabase db reset       # aplica las migraciones desde cero
npx supabase stop           # para Supabase
```

- La versión de Node se fija en tres sitios que deben coincidir: `Dockerfile` (`node:22-slim`), `package.json` (`engines`, que es lo que lee Vercel) y `.nvmrc`.
- Playwright está fijado a una versión exacta en `package.json` porque su navegador va dentro de la imagen de Docker: si se actualiza, hay que reconstruir la imagen (o el dev container).
- `node_modules` del contenedor es independiente del de tu ordenador. No lo mezcles.
- Si cambias `docker-compose.yml` o el `Dockerfile`, comprueba que siguen funcionando las dos formas de arrancar (dev container y Compose).

Antes de dar un cambio por terminado: `npm run lint`, `npm test`, `npm run test:integration`, `npm run build` y `npm run test:e2e` deben pasar.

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
