---
name: sync-issues
description: Sincroniza los issues de GitHub con las historias de docs/user-stories.md en este proyecto (crear los de historias nuevas, actualizar su texto, cerrar las que salen del MVP o pasarlas al backlog, y enlazarlos en la tabla). Úsala cuando se añadan, quiten o cambien historias, cuando cambie el alcance del MVP o cuando pidan «sincroniza los issues», «crea los issues» o «actualiza los issues».
---

# sync-issues

`docs/user-stories.md` manda: los issues de GitHub tienen que contar lo mismo que ese archivo. Cada historia tiene su issue, enlazado en la tabla de resumen.

**No cambies ningún issue sin el ok de Sol** (ver «Cómo trabajar con Sol» en `CLAUDE.md`).

## 1. Leer las dos fuentes

1. `docs/user-stories.md` en `main` actualizado (o en la rama que diga Sol): las tablas de resumen, una por *milestone* más «Próximas versiones» (ID, título, prioridad, estado, issue) y, para cada historia, su texto *Como…, quiero…, para…* y sus criterios de aceptación. Lee también las secciones de historias fuera del MVP o del backlog, si las hay.
2. Los issues del repositorio `solDC/pwa-limpieza-casa`, abiertos y cerrados, con `gh api` (la API REST de GitHub, que funciona en todos los entornos; `gh issue list` y los demás comandos de `gh` usan GraphQL, y en las sesiones en la nube fallan). La lista trae también los pull requests: se quitan con el filtro.

   ```bash
   gh api "repos/solDC/pwa-limpieza-casa/issues?state=all&per_page=100" --paginate --jq '.[] | select(.pull_request == null) | {number, title, state, labels: [.labels[].name], milestone: .milestone.title}'
   ```

   Los de historias tienen la etiqueta `user-story` y el título `US-xx · Título`. El cuerpo de uno: `gh api repos/solDC/pwa-limpieza-casa/issues/<n> --jq .body`.

## 2. Comparar y preparar la lista de cambios

Para cada historia, una de estas acciones:

| Situación | Acción |
|---|---|
| Historia sin issue | **Crear** el issue |
| El título, el texto, los criterios o la prioridad no coinciden, también en un issue cerrado | **Actualizar** el issue (sin reabrirlo si está cerrado) |
| El *milestone* no es el de la tabla donde está la historia | **Cambiarlo** (sin *milestone* las de «Próximas versiones») |
| Historia absorbida o sustituida por otra | **Cerrar** como *not planned*, con un comentario que diga cuál la sustituye |
| Historia que pasa al backlog (para una versión futura) | **Dejar abierta** con la etiqueta `backlog` y quitar `must have`/`nice to have` |
| Historia hecha («Hecha» en su tabla y su pull request fusionado) | Ya se cerró con `Closes #…`: no se reabre, pero su texto se pone al día como el de las demás |
| Etiqueta de prioridad antigua (`must`, `should`) | **Cambiarla** por `must have` o `nice to have` |
| Issue de historia que ya no aparece en el documento | **Preguntar** a Sol qué hacer |
| Historia que no cumple INVEST (ver la skill `new-story`) | **Avisar** a Sol y proponer cómo arreglarla con `new-story`, antes de crear o actualizar su issue |
| Épica («Épica:» en el título) | Etiquetas `user-story`, `epic` y `backlog` |

## 3. Enseñar la lista a Sol y esperar su ok

Una tabla con cada issue afectado, la acción y el motivo. No hagas nada hasta que Sol diga que sí; si quiere cambiar alguna acción, ajústala y vuelve a enseñarla.

## 4. Aplicar los cambios

Con el ok de Sol:

Todo con `gh api` (REST). El cuerpo, en un archivo fuera del repositorio (el scratchpad de la sesión), con `-F body=@<archivo>`.

- **Issue nuevo:** título `US-xx · Título`; etiquetas `user-story` y `must have`, `nice to have` o `backlog`; el *milestone* de su tabla; cuerpo con este formato:

  ```markdown
  **Prioridad:** Must have · **Área:** <sección de docs/user-stories.md> (Backlog · Backlog para las del backlog)

  > Como …,
  > quiero …,
  > para ….

  ## Criterios de aceptación

  - [ ] …

  ## Definición de hecho

  - [ ] Pruebas automáticas que cubren los criterios de aceptación
  - [ ] Las pruebas, la compilación y la CI pasan
  - [ ] `CHANGELOG.md` actualizado

  Detalle en [`docs/user-stories.md`](https://github.com/solDC/pwa-limpieza-casa/blob/main/docs/user-stories.md).
  ```

  ```bash
  gh api repos/solDC/pwa-limpieza-casa/issues -X POST -f title='US-xx · Título' -F body=@<archivo> -f 'labels[]=user-story' -f 'labels[]=must have' -F milestone=<número> --jq .html_url
  ```

  Sin `-F milestone` las de «Próximas versiones», que no tienen.

- **Actualizar:** `gh api repos/solDC/pwa-limpieza-casa/issues/<n> -X PATCH -f title='…' -F body=@<archivo>`. Etiquetas: `-X PUT …/issues/<n>/labels -f 'labels[]=…'` (sustituye todas). *Milestone*: `-X PATCH … -F milestone=<número>` (`-F milestone=null` para quitarlo). Los números de los *milestones*: `gh api "repos/solDC/pwa-limpieza-casa/milestones?state=all" --jq '.[] | "\(.number) \(.title)"'`.

- **Cerrar:** primero el comentario que explica por qué y qué historia la sustituye (`gh api …/issues/<n>/comments -X POST -F body=@<archivo>`) y después el estado *closed* con motivo *not planned* (`gh api …/issues/<n> -X PATCH -f state=closed -f state_reason=not_planned`).
- **Backlog:** si la etiqueta `backlog` no existe, se crea al añadirla.
- Los comentarios y cuerpos que escribas en GitHub acaban con el pie de atribución que pida la sesión.

## 5. Enlazar en el documento

En la tabla de resumen de `docs/user-stories.md`, la columna «Issue» con el enlace de cada historia (`[#29](https://github.com/solDC/pwa-limpieza-casa/issues/29)`). Las del «Backlog» lo llevan también en su encabezado (`### US-xx · Título · [#n](…)`), sin la prioridad; las de un *milestone*, solo en la tabla (`### US-xx · Título (Must have)`), aunque vengan del Backlog, como la US-43 y la US-44. Este cambio de documentación sigue el flujo normal: rama, ok de Sol y `open-pr`. No va en el CHANGELOG, porque no cambia la app.

## Antes de terminar

- [ ] Sol ha dado su ok a la lista de cambios antes de tocar GitHub.
- [ ] Cada historia del documento tiene su issue, con el mismo título, texto, criterios, prioridad y *milestone*, también las ya cerradas.
- [ ] Las que salen del MVP están cerradas como *not planned* con su comentario, o abiertas con `backlog`.
- [ ] La tabla de `docs/user-stories.md` enlaza todos los issues.
