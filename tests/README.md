# Pruebas

Las pruebas automáticas comprueban que la app hace lo que dicen las historias de usuario y que, al añadir algo nuevo, no se rompe lo que ya funcionaba (pruebas de regresión). Se ejecutan solas en GitHub en cada pull request.

## Tres niveles

| Carpeta | Qué prueba | Herramienta | Comando |
|---|---|---|---|
| `unit/` | La lógica pura de `src/domain/`: frecuencias, próximas fechas, progreso, histórico. Rápidas y sin red. | Vitest | `npm test` |
| `integration/` | La base de datos: tablas, reglas de seguridad (RLS) y funciones. Necesitan Supabase en local. | Vitest | `npm run test:integration` |
| `e2e/` | La app entera en un navegador, como la usaría una persona: los criterios de aceptación de cada historia. | Playwright | `npm run test:e2e` |

`npm run test:all` ejecuta todo.

Las de integración y casi todas las e2e necesitan **Supabase en local** arrancado (`npx supabase start`) y el `.env` creado (`npm run env:local`). Ver el README. Lo buscan en `127.0.0.1`, en los puertos de Supabase local; para otro sitio, `SUPABASE_DB_URL` (la base de datos, en las de integración y en `e2e/helpers/database.ts`) y `MAILPIT_URL` (el buzón de pruebas), y en las e2e también `VITE_SUPABASE_URL` en el `.env`, porque la app compilada la lleva dentro.

## Convenciones

- **Unitarias:** reflejan la ruta del código que prueban. `src/domain/frequency.ts` → `tests/unit/domain/frequency.test.ts`.
- **E2E:** un archivo por historia, con su ID: `tests/e2e/us-01-sign-in.spec.ts`. Cada criterio de aceptación es al menos una prueba (`test(...)`), y el nombre de la prueba dice qué comprueba, en español. Lo del rediseño que no es de ninguna otra historia está en `us-35-redesign.spec.ts`; lo que no es de ninguna historia, en `app-shell.spec.ts` y `app-update.spec.ts`.
- **Integración:** un archivo por tabla o por función de la base de datos: `tests/integration/households.test.ts`. Se conectan a PostgreSQL directamente y usan `asUser()` (en `helpers/database.ts`) para hacerse pasar por un usuario y comprobar que las reglas de seguridad funcionan. Todo lo que hacen como usuario se deshace al terminar.
- **E2E con inicio de sesión:** el email para entrar se lee del buzón de pruebas de Supabase local (en `e2e/helpers/mailbox.ts`): `waitForMagicLink()` devuelve el enlace y `waitForSignInEmail()`, el enlace y el código. Si la prueba pide un segundo email, `waitBeforeNextEmail()` espera lo que Supabase exige entre dos emails y `waitForSignInEmail(email, { after: primero })` espera al nuevo. Cada prueba usa un email único (`uniqueEmail()`), así no se mezclan los usuarios.
- **Pasos comunes de las e2e** en `e2e/helpers/app.ts`: `requestSignInEmail()` pide el email para entrar, `signIn()` entra con el enlace y espera a «Qué toca» (`signInInEnglish()`, con la app en inglés), `task()` da la tarjeta de una tarea por su nombre (`taskInEnglish()`, en inglés) y `taskParts()`, las partes de esa tarjeta; `taskNames()`, los nombres de la lista en orden, y `newTaskForm()`, el formulario «Nueva tarea». `todayInMadrid()` es hoy en Madrid, el día que apunta la base de datos, para las pruebas que usan el reloj de verdad. Las partes salen plegadas y las acciones van en el menú de tres puntos: `openTaskParts()` despliega las partes (`partsToggle()` es su botón, con el %: `toHaveAccessibleName(/ · 50 %$/)`) y `openTaskActions()` abre el menú (`taskActions()` es su botón), y `openSettings()` abre Ajustes (`languageButton()` es el botón de un idioma). En el histórico, `undoFromHistory()` deshace algo con el icono de una entrada («No la hice» o «Reactivar», US-63; «No la salté», US-49), y confirma con «Deshacer» si lo pide (US-73), y `historyAction()` es ese icono. `saveErrorNotice()` es el aviso de un fallo al marcar (US-47), por su título: la tarea o «Tarea · Parte». La etiqueta de cuándo toca (US-64), en `e2e/helpers/due.ts`: `dueOn()` para una de cada N días o puntual más adelante («Mié 25 nov · En 3 días») y `dueWeekend()` para una de fin de semana («Toca este finde» o «Finde del 12 dic · En 6 días»); escriben las palabras ellos mismos, no con `dueBadge()`, para comprobar lo que dice la historia. Si un paso se repite en dos archivos, va en `helpers/`.
- **Pasos del histórico** en `e2e/helpers/history.ts`: `openHistory()` abre la pestaña, `historyDay()` es un día por su fecha, `historyEntry()` la entrada de una tarea ese día y `previousWeekend()` el sábado del finde anterior. En `app.ts` también: `signInWithTasksFrom()` entra con las tareas por defecto creadas hace N días, `signInWithSurfaces()` además despliega las partes de Superficies, `markPart()` y `undoPart()` marcan y deshacen una parte con su círculo, y `returnToApp()` hace como si se volviera a la app.
- **Para comprobar que algo no se ve,** despliega antes las partes o el menú: si no, la comprobación pasa sin comprobar nada.
- **Datos que la app no deja crear** (por ejemplo, una tarea creada hace días), en `e2e/helpers/database.ts`, que cambia la base de datos local directamente.
- Una historia no está terminada hasta que sus criterios de aceptación tienen prueba.
- Si se encuentra un fallo, primero se escribe la prueba que lo reproduce y luego se arregla.

## Cómo ejecutarlas

Dentro del dev container (o en tu ordenador con Node 22):

```
npm test
npm run test:integration
npm run test:e2e
```

Desde fuera, con Docker Compose, solo las unitarias y las e2e que no entran en la app: el contenedor de Compose no tiene Supabase local ni ve el de tu ordenador (ver README, «En desarrollo, con Docker desde la terminal»).

```
docker compose exec app npm test
docker compose exec app npx playwright test tests/e2e/app-shell.spec.ts tests/e2e/app-update.spec.ts
```

**Idioma:** las pruebas e2e usan el navegador en castellano (`locale: 'es-ES'` en `playwright.config.ts`), y buscan los textos en castellano. Para probar algo en inglés, `test.use({ locale: 'en-US' })` en ese `describe`, como en `e2e/us-52-language.spec.ts`. Los pasos comunes (entrar, encontrar una tarea o el formulario) están en `e2e/helpers/app.ts`.

Las pruebas e2e compilan la app y la sirven en http://localhost:4173 (la versión compilada, la más parecida a Vercel). La excepción es `e2e/app-update.spec.ts` (versión nueva de la app): sirve `dist/` con su propio servidor, en un puerto libre, para poder simular un despliegue nuevo. Si en local ya tenías `npm run preview` arrancado, `dist/` no se vuelve a compilar: páralo antes. Si una falla, `npx playwright show-report` abre un informe con capturas y una traza paso a paso.
