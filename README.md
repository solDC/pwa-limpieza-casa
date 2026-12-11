# My House Cleaning

Aplicación web progresiva (PWA) para organizar las tareas de mantenimiento del hogar. Muestra lo que toca hoy, lo que se ha retrasado y cuánto llevas de cada tarea. Se instala en el móvil o en el ordenador, y cada usuario tiene su cuenta con sus datos guardados en la nube.

**La app:** https://my-house-cleaning.vercel.app (la dirección anterior, https://pwa-limpieza-casa.vercel.app, sigue funcionando: las dos son la misma app, con los mismos datos. La sesión, el idioma elegido y la app instalada son de cada dirección: en la nueva hay que volver a entrar, y la app instalada desde la anterior sigue en la anterior).

✅ **MVP y MMP terminados (versión 1.0.0).** Lo que hace la app, en «Qué hace la app»; qué historias están hechas y cuáles quedan, en las tablas de [`docs/user-stories.md`](docs/user-stories.md).

## Qué hace la app

El detalle, con las historias de usuario y su prioridad, está en [`docs/user-stories.md`](docs/user-stories.md).

Una app para mi casa, con las tareas que uso de verdad ya creadas al entrar.

- **Cuenta de usuario:** se entra por email, sin contraseña, con el enlace o con el código que llega en el email, y se cierra sesión desde Ajustes, que muestra también el email con el que se ha entrado.
- **Mis tareas por defecto:** Superficies (cocina, salón y dormitorio), Baño, Aspirar cosas de Cati, Cristales y espejos, Cepillar suelo y Limpiar juntas.
- **Qué toca:** lo que toca hoy y lo retrasado, con su progreso. Arriba, en las dos pestañas, cuántas tareas van con retraso, tocan hoy y más adelante («2 retrasadas», «1 hoy», «5 futuras», repartido a lo ancho). Cada tarea lleva una etiqueta de color: amarilla con los días de retraso (y, al lado, cuándo tocaba), verde si toca hoy o este finde y gris con el día y cuánto falta. Al volver a la app, se pone al día sola, también con lo hecho en otro dispositivo. Si no queda ninguna tarea, lo dice; si no se ha podido cargar, tiene «Volver a intentar».
- **Marcar como hecha** una tarea entera o una parte, también en un día anterior (las partes, cada una el suyo, que se ve junto a cada parte hecha), o **saltarse una vuelta** a propósito (por ejemplo, un finde que no estás), que sale como «Saltada» en el histórico. Lo marcado por error se deshace: una parte, en la lista, y una tarea entera, desde el histórico («No la hice», o «No la salté» en una vuelta saltada, con el icono de su tarjeta y una confirmación, hasta 7 días después). Si no se puede marcar, lo dice un aviso en el centro de la pantalla, con la tarea y el motivo (sin conexión, ya hecha en otro dispositivo, acaba de cambiar el día o la sesión ha caducado).
- **Cambiar cuándo toca:** poner fecha a una puntual, cambiar la próxima vez de una de cada N días, mover una de fin de semana a otro finde o cambiar cada cuánto toca.
- **Añadir** tareas nuevas, con el botón «+» de «Qué toca», con sus partes y el peso de cada una, eligiendo desde qué día tocan las de cada N días.
- **Cambiar** el nombre y las partes (con su peso) de cualquier tarea, también las de por defecto, o **cancelarla**, también varias a la vez con el botón «−» (sus vueltas pasadas siguen en el histórico, y la cancelación se deshace desde allí, con «Reactivar»).
- **Histórico:** cómo acabó cada vuelta (completada, parcial, no completada o saltada), también las que no se hicieron, por días. Cada vuelta se despliega para ver para cuándo era, el día en que se hizo y sus partes, con el nombre y el peso que tenían entonces y si se hicieron, con el día en que se hizo cada una. Al cancelar una tarea, su vuelta en curso sale como «Cancelada», con lo que se llevaba hecho.
- **Moverse con el botón atrás** de Android o del navegador: vuelve del histórico a «Qué toca» y cierra Ajustes y el menú de tres puntos de una tarea, y sale del modo de selección para cancelar varias.
- **En castellano y en inglés:** la app, las fechas, las tareas por defecto y el email para entrar; el idioma se cambia en Ajustes.
- **Con lector de pantalla** (VoiceOver o TalkBack): cada botón dice de qué tarea es («Marcar Baño como hecha»), y al marcar se dice solo lo que ha cambiado, no todas las tarjetas a la vez.
- **Instalable** como una PWA. Necesita conexión a internet.

## Versiones y lo que viene

Las historias se agrupan por *milestone* (MVP, MMP, MLP y Multicasa, más las de próximas versiones), en [`docs/user-stories.md`](docs/user-stories.md) y en los issues de GitHub.

- **MVP, MMP (v1.0) y MLP:** terminados.
- **Multicasa (v2.0) y próximas versiones:** lo que viene. Cuáles están hechas y cuáles quedan lo dice solo la columna «Estado» de las tablas de [`docs/user-stories.md`](docs/user-stories.md).
- **Compartir el hogar** con otras personas. La base de datos ya está pensada para ello: todo cuelga del hogar, no del usuario. Está descrito en la sección «Visión» de [`docs/user-stories.md`](docs/user-stories.md).
- **Uso sin conexión,** con sincronización al recuperar la conexión. También es una idea de «Visión».
- El detalle de las historias aplazadas está en la sección «Backlog» de [`docs/user-stories.md`](docs/user-stories.md).

## Cómo se modelan las tareas

- **Tarea:** algo que hay que mantener. Puede ser una acción («Aspirar cosas de Cati») o un lugar («Baño»). Puede tener **partes** (lugares o acciones), cada una con su peso en %.
- **Frecuencias:** semanal en fin de semana, fin de semana cada 15 días, cada N días desde la última vez, o puntual.
- **Vuelta:** cada vez que toca hacer una tarea. Se cierra como completada, parcial (con su %), no completada o saltada.

El detalle, con las tablas de frecuencias y estados, está en «Conceptos» de [`docs/user-stories.md`](docs/user-stories.md).

## Tecnología

| Pieza | Elección | Motivo |
|---|---|---|
| Interfaz | React + TypeScript | Componentes pequeños, con tipos que evitan errores |
| Compilación | Vite | Rápido y sencillo |
| PWA | vite-plugin-pwa | Genera el manifiesto y el service worker para poder instalarla |
| Datos | Supabase (PostgreSQL) | Base de datos en la nube, con reglas de seguridad por usuario (Row Level Security) |
| Usuarios | Supabase Auth | Inicio de sesión con un código o un enlace por email, sin contraseñas que gestionar |
| Pruebas | Vitest | Pruebas unitarias del motor de frecuencias y el progreso, y de la base de datos |
| Pruebas en navegador | Playwright | Comprueban cada historia de usuario usando la app como una persona |
| Integración continua | GitHub Actions | Pasa todas las pruebas en cada pull request, para detectar regresiones |
| Despliegue | Vercel | Publica la app con HTTPS, necesario para instalarla en el móvil |
| Desarrollo | Dev container + Docker | El mismo entorno (versión de Node) para todos y que en producción |

La app no tiene servidor propio: el navegador habla directamente con Supabase, y las reglas de la base de datos garantizan que cada usuario solo ve sus datos.

La lógica de tareas, frecuencias y progreso va en `src/domain/`. Esa carpeta no depende de React, de Supabase ni del navegador, así que se prueba de forma aislada.

## Estructura del proyecto

```
.
├── .claude/                Cómo trabaja la IA en el proyecto: skills y agentes revisores
├── .devcontainer/          Dev container para VS Code (usa el mismo Dockerfile)
├── .github/workflows/      Integración continua: pruebas en cada pull request
├── docs/                   Historias de usuario (user-stories.md), el modelo de datos (data-model.md), datos para probar a mano (test-data.md) y el encargo del rediseño (design/)
├── public/                 Iconos y favicon de la PWA (la casa del logo) y el logo del email
├── supabase/
│   ├── config.toml         Configuración de Supabase en local
│   ├── migrations/         Cambios de la base de datos (tablas, reglas de seguridad), en orden
│   ├── templates/          El email para entrar, en castellano y en inglés
│   └── projects.json       Los dos proyectos de la nube: pruebas y producción
├── scripts/                Aplicar las migraciones a la nube (npm run db:push:…)
├── src/
│   ├── domain/             Modelo de tareas, motor de frecuencias y progreso (TypeScript puro)
│   ├── storage/            Acceso a Supabase
│   ├── features/
│   │   ├── auth/           Entrar con el código o el enlace del email, y la sesión
│   │   ├── home/           Arriba, el nombre y Ajustes (email, idioma, cerrar sesión); cuántas van con retraso, tocan hoy y más adelante; las pestañas «Qué toca» e «Histórico»
│   │   ├── tasks/          «Qué toca»: la lista, cada tarea, sus formularios (marcar en otro día, fecha, mover de finde, frecuencia, nombre, partes, saltar, cancelar), el modo de selección para cancelar varias a la vez y el de tarea nueva
│   │   ├── history/        «Histórico»: cómo acabó cada vuelta, por días, y su detalle
│   │   └── app-update/     El aviso de que hay una versión nueva de la app
│   ├── components/         Componentes visuales comunes a varias pantallas
│   ├── hooks/              Hooks comunes a varias pantallas (el día de hoy, cerrar los menús, el botón atrás, devolver el foco si falla un guardado)
│   ├── assets/             El logo
│   ├── i18n/               Los textos en castellano y en inglés, y el idioma elegido
│   ├── App.tsx
│   ├── main.tsx
│   └── styles.css
├── tests/                  Pruebas automáticas (ver tests/README.md)
│   ├── unit/               Lógica pura (Vitest)
│   ├── integration/        Base de datos y reglas de seguridad (Vitest)
│   └── e2e/                La app en un navegador, una prueba por historia (Playwright)
├── index.html
├── vite.config.ts          Configuración de Vite, de la PWA y de Vitest
├── eslint.config.js        Reglas de ESLint (`npm run lint`): las de los hooks de React y las de dependencias entre carpetas
├── playwright.config.ts    Configuración de las pruebas en navegador
├── .env.example            Variables de entorno necesarias, sin valores reales
├── Dockerfile              Entorno de desarrollo (Node 22, como Vercel)
├── docker-compose.yml      Arranca el entorno de desarrollo
├── .nvmrc                  Versión de Node, para quien desarrolle sin Docker
├── CLAUDE.md               Contexto y reglas para la IA
├── AGENTS.md               Lo mismo para Codex: remite a CLAUDE.md
├── CHANGELOG.md            Cambios y decisiones del proyecto
└── package.json
```

Los nombres técnicos (carpetas, archivos, código) van en inglés; la documentación, en español; los textos de la app, en castellano y en inglés.

## Cómo ejecutarlo

### Requisitos

- **Docker Desktop.** Es la forma recomendada: el entorno es el mismo para todos y usa la misma versión de Node que Vercel.
- **VS Code con la extensión Dev Containers**, para trabajar dentro del contenedor desde el editor (opción recomendada).
- **Node.js 22**, solo si quieres desarrollar sin Docker. Compruébalo con `node --version`.

### En desarrollo, con dev container (recomendado)

El proyecto trae un dev container (`.devcontainer/`) que construye la misma imagen que `docker-compose.yml` (el `Dockerfile` del proyecto): VS Code abre el editor dentro del contenedor, con Node 22 y las dependencias instaladas.

1. Abre Docker Desktop.
2. Abre la carpeta del proyecto en VS Code y pulsa **Reopen in Container** (o `Cmd + Shift + P` → **Dev Containers: Reopen in Container**).
3. La primera vez tarda unos minutos.
4. En la terminal de VS Code, arranca la app con `npm run dev`. VS Code abre http://localhost:5173 en tu navegador.

La terminal de VS Code ya está dentro del contenedor, así que los comandos se escriben sin `docker compose exec app`:

```
npm run lint
npm test
npm run test:integration
npm run test:e2e
npm run build
npm install nombre-del-paquete
```

`npm run test:integration` y casi todas las pruebas de `npm run test:e2e` necesitan Supabase local arrancado (ver «Supabase en local», abajo).

Si cambian las dependencias (por ejemplo, al bajar cambios del repo), ejecuta `npm install` en la terminal de VS Code.

No arranques a la vez el dev container y `docker compose up`: los dos usan el puerto 5173.

#### Supabase en local

La app necesita Supabase. En desarrollo se usa una copia local, dentro del dev container, con las mismas tablas y reglas que la de la nube, y que no envía emails de verdad.

1. Arranca Supabase. La primera vez descarga sus imágenes y tarda unos minutos:

   ```
   npx supabase start
   ```

2. Crea el `.env` con la dirección y la clave del Supabase local:

   ```
   npm run env:local
   ```

3. Arranca la app con `npm run dev` y entra con cualquier email.
4. El email para entrar no llega a tu correo: llega al **buzón de pruebas**, en http://localhost:54324. Ábrelo desde ahí.

Las tablas se pueden ver en **Supabase Studio**, en http://localhost:54323.

```
npx supabase stop        # parar Supabase (los datos se conservan)
npx supabase db reset    # borrar los datos y volver a aplicar las migraciones
```

### En desarrollo, con Docker desde la terminal

Con esta opción no hay Supabase local: el contenedor no lo lleva dentro y tampoco ve uno arrancado en tu ordenador (las pruebas lo buscan en `127.0.0.1`, que dentro del contenedor es el propio contenedor). Sirve para la app, las pruebas unitarias, la compilación y las pruebas e2e que no entran en la app (`app-shell` y `app-update`). Para la base de datos, las pruebas de integración y el resto de las e2e, usa el dev container.


```
docker compose up --build
```

Abre http://localhost:5173. Los cambios que hagas en el código se ven al momento, sin reiniciar nada. Para pararlo, `Ctrl+C`.

Con el entorno arrancado, desde otra terminal:

```
docker compose exec app npm run lint
```

```
docker compose exec app npm test
```

```
docker compose exec app npx playwright test tests/e2e/app-shell.spec.ts tests/e2e/app-update.spec.ts
```

```
docker compose exec app npm run build
```

Para añadir una dependencia, instálala dentro del contenedor, así se actualizan `package.json` y `package-lock.json`:

```
docker compose exec app npm install nombre-del-paquete
```

Si alguien ha cambiado las dependencias (por ejemplo, al bajar cambios del repo), reconstruye el entorno con `-V`, que descarta las dependencias antiguas del contenedor:

```
docker compose up --build -V
```

### En desarrollo, sin Docker

```
npm install
npm run dev
```

Abre http://localhost:5173.

```
npm run lint
npm test
```

Las pruebas de la base de datos (`npm run test:integration`) necesitan Supabase local, que necesita Docker: sin Docker no se pueden ejecutar.

Para las pruebas en navegador, la primera vez hay que descargar Chromium (en Docker y en el dev container ya viene instalado):

```
npx playwright install chromium
npm run test:e2e
```

### Variables de entorno

La app necesita dos variables, `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (ver `.env.example`):

- **En desarrollo:** en el archivo `.env`, que nunca se sube a Git. Con Supabase local, lo crea `npm run env:local`.
- **En Vercel:** en el panel del proyecto, **Settings → Environment Variables**.

Sin ellas, la app muestra un aviso de que falta la configuración.

## Puesta en producción

Vercel publica `main` en producción y cada pull request en su propio **despliegue de prueba**. Cada uno usa un proyecto de Supabase distinto, para que lo que se marca al probar no toque el hogar de verdad:

| | Producción | Pruebas |
|---|---|---|
| **Lo usan** | La dirección de producción y la app instalada | Los despliegues de prueba de los pull requests |
| **Proyecto de Supabase** | El de siempre | Uno solo para pruebas (por ejemplo, `limpieza-casa-pruebas`) |
| **Migraciones de un pull request** | Justo antes de fusionarlo | En cuanto se abre, para poder probarlo |
| **Datos** | Los de verdad: no se tocan al probar | Se pueden cambiar para cada prueba ([`docs/test-data.md`](docs/test-data.md)) |

Los ids de los dos proyectos están en `supabase/projects.json`. No son secretos: son la parte de la URL de Supabase (`https://<id-del-proyecto>.supabase.co`), que ya es pública.

### Una sola vez

En **cada uno de los dos proyectos** de Supabase (el de pruebas se crea en el panel de Supabase con **New project**; el plan gratis permite dos):

1. **Authentication → URL Configuration:**
   - **Producción:**
     - **Site URL:** la dirección de producción de Vercel: `https://my-house-cleaning.vercel.app`.
     - **Redirect URLs:** las direcciones de producción con `/**` al final: `https://my-house-cleaning.vercel.app/**` y la anterior, `https://pwa-limpieza-casa.vercel.app/**`, que sigue funcionando. **Sin** las de los despliegues de prueba: así un despliegue de prueba no puede entrar nunca en producción.
   - **Pruebas:**
     - **Site URL:** la dirección de un despliegue de prueba cualquiera (solo se usa si una dirección no está en la lista de abajo).
     - **Redirect URLs:** la de los despliegues de prueba de Vercel: `https://my-house-cleaning-*-sol-dc.vercel.app/**`. El proyecto de Vercel se llamaba antes `pwa-limpieza-casa`, y los despliegues de prueba de entonces empiezan por ese nombre: mientras quede alguno abierto, deja también `https://pwa-limpieza-casa-*-sol-dc.vercel.app/**`.
2. **Servidor de correo propio (SMTP).** Supabase no deja editar las plantillas del email con su servidor gratuito, que además solo envía unos 2 emails por hora y solo a los miembros del proyecto. En **Authentication → Emails → SMTP Settings**, activa **Enable custom SMTP**. Para la demo basta con Gmail:
   - Crea una **contraseña de aplicación** en tu cuenta de Google (myaccount.google.com → Seguridad → Contraseñas de aplicaciones; hace falta la verificación en dos pasos). Sirve la misma para los dos proyectos.
   - **Host:** `smtp.gmail.com` · **Port:** `587` · **Username** y **Sender email:** tu dirección de Gmail · **Password:** la contraseña de aplicación · **Sender name:** `My House Cleaning`.

   Esa contraseña solo va en el formulario de Supabase: nunca en el repo ni en `.env`. Para un uso real, mejor un servicio de email (Resend, Brevo…) con un dominio propio.
3. **Plantillas del email, con el código (US-26), en castellano y en inglés (US-52).** En **Authentication → Emails → Templates**, en las dos plantillas **Confirm signup** y **Magic Link**:
   - **Subject:** `{{ if eq .Data.lang "en" }}My House Cleaning code: {{ .Token }}{{ else }}Tu acceso a My House Cleaning: {{ .Token }}{{ end }}` (todo en una línea; Supabase pone el código en lugar de `{{ .Token }}`, y elige el idioma según el guardado en la cuenta)
   - **Body:** el contenido de `supabase/templates/sign-in.html` (puedes dejar fuera el comentario del principio, `<!-- … -->`).

   Si cambias ese archivo, vuelve a pegarlo en las dos plantillas de los dos proyectos: la nube no lo lee del repo.

   Comprueba también, en la configuración del proveedor **Email** (Authentication → Sign In / Providers → Email), que el código tiene **6 dígitos** (*Email OTP Length*) y caduca en **3600 segundos** (*Email OTP Expiration*), como en local (`supabase/config.toml`): el email dice que caduca en una hora. En la nube, Supabase deja además un tiempo mínimo entre dos emails a la misma dirección (60 segundos por defecto; en local, 1 segundo): si se pide otro antes, la app avisa de que se han pedido demasiados seguidos.

Después:

4. **Vercel → Settings → Environment Variables:** `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`, con los valores de **cada proyecto en su entorno**:
   - **Production:** los del proyecto de producción.
   - **Preview:** los del proyecto de pruebas.

   Los valores están en el botón **Connect** del panel de cada proyecto (la clave puede ser la *publishable* o la *anon*; nunca la *secret* ni la *service_role*). Los nombres tienen que ser exactamente esos. Después, vuelve a desplegar.
5. **Los ids de los proyectos** en `supabase/projects.json` (`produccion` y `pruebas`), con un pull request como cualquier otro cambio.
6. **Inicia sesión en la CLI de Supabase**, desde la terminal del dev container:

   ```
   npx supabase login
   ```

   La sesión se guarda dentro del dev container: **si lo reconstruyes, hay que volver a hacer `npx supabase login`**. Si no, la CLI responde «Access token not provided».
7. **Aplica todas las migraciones al proyecto de pruebas**, que está vacío (ver el apartado siguiente):

   ```
   npm run db:push:pruebas
   ```

### Cada vez que haya una migración nueva

Cuando un pull request añade archivos en `supabase/migrations/`, se aplican **desde la rama de ese pull request**: primero en pruebas y, cuando ya está probado, en producción.

1. Comprueba que no tienes cambios sin guardar (debe decir «nothing to commit»):

   ```
   git status
   ```

2. Trae la rama del pull request (por ejemplo, `feature/us-01-sign-in`) y cámbiate a ella, en su última versión, e instala las dependencias por si han cambiado:

   ```
   git fetch origin feature/us-01-sign-in
   git switch -C feature/us-01-sign-in origin/feature/us-01-sign-in
   npm install
   ```

   `git switch -C` sirve tanto si ya tenías la rama como si no, y la deja igual que la de GitHub aunque se haya rehecho sobre `main` (ahí `git pull` daría un error). En estas ramas no se hacen commits en el ordenador, así que no se pierde nada; por eso, antes, `git status`.

   Comprueba que estás en el último commit del pull request (el que dice su descripción):

   ```
   git log -1 --oneline
   ```

   Si VS Code pide reconstruir el dev container, acepta: la rama ha cambiado su configuración. Después, vuelve a entrar en Supabase con `npx supabase login`.

3. **Al abrir el pull request,** en pruebas, para que su despliegue de prueba funcione:

   ```
   npm run db:push:pruebas
   ```

4. **Justo antes de fusionarlo,** cuando ya lo has probado, repite el paso 2 (por si la rama ha cambiado) y aplícalas en producción:

   ```
   npm run db:push:produccion
   ```

   Las migraciones tienen que ser compatibles con la versión de `main` (el pull request lo avisa si no): así producción sigue funcionando entre el `db:push` y la fusión.

5. **Después de fusionarlo,** vuelve a `main` y tráete lo fusionado:

   ```
   git switch main
   git pull
   ```

Cada comando enlaza primero la CLI con su proyecto y después aplica las migraciones, así que no hay que acordarse de en cuál está enlazada. `db:push:produccion` pide antes escribir `produccion`, para no aplicarlo en producción por error; y los dos se niegan a seguir si en `supabase/projects.json` los dos ids son iguales. Pide la contraseña de la base de datos de ese proyecto (Project Settings → Database) y, antes de aplicar, lista las migraciones y pide confirmación (responde `Y`). Para ver qué se aplicaría sin aplicarlo: `npm run db:push:pruebas -- --dry-run` (es la única opción extra que admiten).

Si responde «Remote database is up to date» sin listar nada, probablemente estás en otra rama (por ejemplo, `main`), donde esa migración aún no existe.

Si la app usa una tabla que aún no existe en un proyecto, fallará en ese entorno hasta que se aplique la migración.

### Si el despliegue de prueba no carga

Supabase **pausa los proyectos gratuitos tras 7 días sin uso**. Si un despliegue de prueba se queda cargando o no deja entrar, entra en el panel del proyecto de pruebas y pulsa **Restore project**. Tarda unos minutos.

### Instalarla como app

En Chrome o Edge, abre la app y pulsa el icono de instalar en la barra de direcciones.

El service worker, que es lo que permite instalarla, solo funciona en `localhost` o con HTTPS. Desplegada en Vercel, que usa HTTPS, se puede instalar también en el móvil.

La interfaz, la app instalada y el email para entrar se llaman «My House Cleaning» en ambos idiomas.

Cuando se publica una versión nueva, la app lo avisa con una ventana en el centro («Hay una versión nueva de la app.») al volver a ella o, como mucho, en una hora. **Actualizar** carga la nueva; **Más tarde** cierra la ventana, que vuelve a salir la próxima vez que se vuelve a la app. Si se cierra la app del todo, al abrirla ya está la nueva.

## Contribuir

- Lee `CLAUDE.md`: tiene la arquitectura, las convenciones y lo que no se debe hacer nunca.
- Commits con [Conventional Commits](https://www.conventionalcommits.org/): tipo en inglés y descripción en español (`feat: marcar una parte como hecha`).
- Cada cambio que afecte a alguien se apunta en `CHANGELOG.md`, en el mismo commit, explicando qué y por qué.
- Cada historia de usuario tiene su issue en GitHub y se desarrolla en su propia rama (`feature/…`), con un pull request a `main`.
- Una historia no está terminada sin pruebas automáticas que cubran sus criterios de aceptación (ver `tests/README.md`).
- Antes de subir un cambio: `npm run lint`, `npm test`, `npm run test:integration`, `npm run build` y `npm run test:e2e` deben pasar. La CI de GitHub lo comprueba en cada pull request.
- Nunca subas `.env` ni claves reales.
