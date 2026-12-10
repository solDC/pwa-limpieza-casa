---
name: open-pr
description: Prepara y abre un pull request a main en este proyecto con las comprobaciones de CLAUDE.md (pruebas, compilación, CHANGELOG, secretos, migraciones) y la descripción que Sol necesita para probarlo a mano en el móvil. Úsala al terminar una historia o un arreglo, o cuando pidan «abre el PR», «crea el pull request» o «sube esto para revisar».
---

# open-pr

Último paso de `implement-story` (y de cualquier arreglo). Un pull request en este proyecto no es solo código: Sol lo prueba a mano en el despliegue de prueba de Vercel antes de fusionarlo, así que la descripción tiene que bastar para hacerlo sin preguntar nada.

**No fusiones nunca el pull request**: lo fusiona Sol cuando lo ha probado y la CI está en verde.

## 1. Comprobaciones antes de abrirlo

1. **Rama:** no estás en `main`. La rama se llama `feature/us-xx-…` (una historia), `fix/…` (un arreglo), `docs/…` o `chore/…`. La rama que asigna el entorno a la sesión (por ejemplo, `claude/…` en las sesiones en la nube) no se usa para pull requests.
2. **Al día con `main`:**

   ```bash
   git fetch origin main
   ```

   ```bash
   git log --oneline HEAD..origin/main
   ```

   Si hay commits nuevos en `main`, intégralos (`git merge origin/main`), resuelve conflictos y vuelve a probar. No reescribas la historia de una rama que ya está en GitHub.
3. **Pruebas y compilación**, con Supabase local arrancado (`npx supabase start`, `npm run env:local`):

   ```bash
   npm run lint
   ```

   ```bash
   npm test
   ```

   ```bash
   npm run test:integration
   ```

   ```bash
   npm run build
   ```

   ```bash
   npm run test:e2e
   ```

   Si alguna falla, no abras el PR: arréglalo antes. Si alguna no se puede ejecutar, ábrelo como **borrador** y dilo en la descripción.
4. **Revisión:** si los agentes `code-reviewer` (código) y `docs-reviewer` (documentación) no han revisado la versión actual de la rama, encárgaselo ahora. Sin bloqueantes ni importantes pendientes.
5. **CHANGELOG:** `git diff origin/main...HEAD -- CHANGELOG.md` tiene entradas para lo que cambia, en la sección correcta.
6. **Secretos:** nada de `.env`, claves ni tokens en el diff:

   ```bash
   git diff --name-only origin/main...HEAD
   ```

   Si hay una variable de entorno nueva, está en `.env.example` y en la descripción (hay que añadirla en Vercel).
7. **Migraciones:**

   ```bash
   git diff --name-only origin/main...HEAD -- supabase/migrations/
   ```

   Si hay alguna, la descripción lleva el aviso de aplicarla (paso 2), con el paso a paso **entero** de la plantilla («⚠️ Antes de fusionar: migración nueva»): se copia completo, nunca se resume ni se deja solo en los `db:push`, y con todo ya puesto (la rama, el archivo de la migración, el último commit con `git log -1 --oneline` y dónde comprobarlo), para que Sol pueda copiar cada comando tal cual. En el PR, cada comando en su propio bloque `bash`.

   - **`git switch -C`:** deja la rama de Sol igual que la de GitHub, aunque la rama se haya rehecho sobre `main` (con `git pull` daría un error). Sol no hace commits en esas ramas; por eso el primer paso es `git status`.
   - **Si la rama cambia después de abrir el PR** (otro commit, o rehecha sobre `main`), se pone al día el último commit del paso 2 en la descripción.

## 2. Descripción

Título: el commit principal en Conventional Commits, en español (`feat: marcar una tarea como hecha (US-30)`).

Cuerpo en español, con estas secciones (el modelo es el PR #28 de US-01 y US-02). Omite las que no apliquen:

```markdown
Closes #<issue>

## Qué incluye
Lo que puede hacer ahora el usuario, por historia (### US-xx · Título), y las decisiones
tomadas. Las tablas nuevas, con qué protege su RLS.

## Pruebas automáticas
| Tipo | Archivo | Qué comprueba |
|---|---|---|
Y el resultado real: «Comprobado en local: 12/12 de integración y 16/16 e2e».
Lo que no se pudo ejecutar, dicho claramente.

## ⚠️ Antes de fusionar: migración nueva
Qué hace la migración (`<archivo>`), en una frase, y si es compatible con la versión de main.

Paso a paso, en la terminal del dev container:
1. Comprueba que no tienes cambios sin guardar (debe decir «nothing to commit»):
       git status
2. Trae la rama del PR y cámbiate a ella, en su última versión (sirve tanto si ya la tenías como si no):
       git fetch origin <rama>
       git switch -C <rama> origin/<rama>
       npm install
   Comprueba que estás en el último commit del PR (debe salir `<hash> <mensaje>`):
       git log -1 --oneline
   Si VS Code pide reconstruir el dev container, acepta, y después vuelve a entrar en Supabase:
       npx supabase login
3. Ahora, para probar el PR, en el proyecto de pruebas:
       npm run db:push:pruebas
   Pide la contraseña de la base de datos de pruebas (Supabase → Project Settings → Database), lista
   las migraciones que va a aplicar (debe salir `<archivo>`) y pide confirmación: responde `Y`.
   Si dice «Remote database is up to date» sin listar nada, no estás en esta rama: vuelve al paso 2.
4. Comprueba que ha funcionado: <dónde mirarlo en el panel de Supabase y qué debe verse>.
5. Justo antes de fusionar, cuando ya lo has probado, en producción: repite el paso 2 (por si la
   rama ha cambiado) y
       npm run db:push:produccion
   Pide escribir `produccion`, la contraseña de producción y la misma confirmación. Comprueba lo mismo
   que en el paso 4, en el proyecto de producción.
6. Después de fusionar, vuelve a main y tráete lo fusionado:
       git switch main
       git pull
Si no es compatible con la versión de main, explicar qué se rompe y en qué orden hacerlo.
(También aquí: variables nuevas que haya que añadir en Vercel, o cualquier configuración manual.)

## Cómo probarlo a mano
En el despliegue de prueba de Vercel
(<la dirección del comentario de Vercel del PR: ver el paso 6>), mejor desde el móvil:
1. Acción concreta. Qué debería verse, con los textos exactos de la pantalla.
2. …
Un paso o más por criterio de aceptación, incluidos los casos de error.
Si la prueba necesita datos preparados (tareas sin hacer, retrasadas…), decir con qué cuenta
de prueba (`+prueba`) y qué consulta de docs/test-data.md usar en el proyecto de pruebas.

## Pendiente o riesgos
Lo que no se ha comprobado, limitaciones conocidas y mejoras propuestas para más adelante.
```

Reglas para «Cómo probarlo a mano»:
- Pasos numerados, desde abrir el enlace, con los **textos exactos** de botones y mensajes, como los ve la persona.
- Cubre todos los criterios de aceptación, también los casos de error y la lista vacía.
- Avisa de lo que pueda confundir (emails que tardan o van a spam, límites de Supabase, datos que hay que crear antes).
- La dirección del despliegue de prueba **no se construye a mano**: Vercel la forma con el nombre del proyecto (`my-house-cleaning`; antes, `pwa-limpieza-casa`) y el de la rama, pero si es larga la acorta y le añade un código (por ejemplo, `pwa-limpieza-casa-git-feature-us-40-cancelled-rou-9ebf50-sol-dc.vercel.app`). Al abrir el PR, escribe que está en el comentario de Vercel y, en cuanto la tengas, **ponla en la descripción** (paso 6): Sol la abre desde ahí.

Termina el cuerpo con las líneas de atribución que indique la sesión, si las hay.

## 3. Resumen y ok de Sol

Antes de abrir el pull request, enséñale a Sol:

- La rama y lo que va a entrar (`git diff --stat origin/main...HEAD` y, si queda algo sin commit, `git status --short`).
- El resultado de las comprobaciones del paso 1, y si hay migración o variables nuevas.
- La descripción del pull request del paso 2, tal como se publicará.

**Espera a que diga que sí.** Si pide cambios, hazlos y vuelve a enseñárselo.

## 4. Commit y subir la rama

Los commits de borrador pueden estar ya hechos y subidos (ver «Cómo trabajar con Sol» en `CLAUDE.md`). Con el ok de Sol, deja la rama lista:

- Commit con Conventional Commits, tipo en inglés y descripción en español: `feat: <qué puede hacer el usuario> (US-xx)`, `fix: …`, `chore: …`. Incluye el código, las pruebas, el CHANGELOG y la documentación (la historia «Hecha» en `docs/user-stories.md`) en el mismo commit.

```bash
git push -u origin <rama>
```

## 5. Crear el pull request

Base `main`, con `gh api` (la API REST de GitHub), que funciona en todos los entornos. `gh pr create` y los demás comandos de `gh` que no son `gh api` usan GraphQL, y en las sesiones en la nube fallan. Borrador si quedó algo sin comprobar (`-F draft=true`).

Escribe la descripción en un archivo fuera del repositorio (el scratchpad de la sesión) y créalo con:

```bash
gh api repos/solDC/pwa-limpieza-casa/pulls -X POST -f title='<título>' -f head=<rama> -f base=main -F draft=false -F body=@<archivo> --jq '.html_url'
```

## 6. Después

- **La dirección del despliegue de prueba:** cuando Vercel comente en el PR (tarda un minuto), tómala de su comentario:

  ```bash
  gh api repos/solDC/pwa-limpieza-casa/issues/<n>/comments --jq '.[] | select(.user.login | test("vercel")) | .body' | grep -o 'https://[a-zA-Z0-9.-]*vercel.app' | sort -u
  ```

  Es la de los despliegues de prueba (`my-house-cleaning-git-…`), no la de producción (`my-house-cleaning.vercel.app`).

  **Ponla en la descripción del PR**, al principio de «Cómo probarlo a mano», en lugar de «en el comentario de Vercel». Sin el ok de Sol solo se cambia eso; cualquier otro cambio de la descripción necesita el suyo:

  ```bash
  gh api repos/solDC/pwa-limpieza-casa/pulls/<n> -X PATCH -F body=@<archivo> --jq '.html_url'
  ```

  Si Vercel tarda en comentar, vuelve a mirarlo antes de dar el PR por abierto. Si no comenta, díselo a Sol: el despliegue está también en las comprobaciones del PR («Vercel», con su enlace).
- Da a Sol el enlace del PR, el del despliegue de prueba y un resumen de dos o tres líneas: qué incluye, si hay migración que aplicar y si queda algo pendiente.
- Ofrece vigilar la CI y los comentarios del PR. El estado de la CI está en `gh api repos/solDC/pwa-limpieza-casa/commits/<sha>/check-runs`. Si la CI falla, primero reprodúcelo en local; nunca se salta ni se desactiva una prueba para ponerla en verde.
- Si Sol pide cambios en el pull request, propónselos y espera su ok antes de subirlos.
- Si Sol encuentra un fallo al probarlo a mano: primero la prueba que lo reproduce (`write-tests`), luego el arreglo, en la misma rama.

## Antes de terminar

- [ ] Sol ha dado su ok al resumen y a la descripción antes de abrir el pull request.
- [ ] Rama al día con `main` y subida.
- [ ] `npm run lint`, `npm test`, `npm run test:integration`, `npm run build` y `npm run test:e2e` pasan, o el PR es borrador y dice por qué.
- [ ] `code-reviewer` y `docs-reviewer` sin bloqueantes ni importantes pendientes.
- [ ] CHANGELOG actualizado; sin secretos en el diff.
- [ ] Descripción con `Closes #…`, pruebas, la migración (si hay) con su paso a paso entero, copiado de la plantilla sin resumir (`git status`, `git fetch origin <rama>`, `git switch -C`, `npm install`, `git log -1` con el último commit, `db:push` en pruebas y en producción, contraseña, confirmación, cómo comprobarlo y volver a `main`) y «Cómo probarlo a mano», con la dirección del despliegue de prueba.
- [ ] El PR no se ha fusionado.
