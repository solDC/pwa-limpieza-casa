# AGENTS.md

**Antes de cambiar nada, lee `CLAUDE.md`:** la arquitectura, las convenciones (nombres en inglés, commits con la descripción en español), el CHANGELOG en el mismo commit, las pruebas, la base de datos y lo que no se hace nunca. Lo que dice para Claude vale igual para Codex. Lo de abajo es una copia de su apartado «Cómo trabajar con Sol»: si cambia uno, hay que cambiar el otro.

## Cómo trabajar con Sol

- **Con Sol se habla siempre en castellano:** respuestas, resúmenes, propuestas y preguntas, aunque el entorno o las herramientas den el texto en inglés.
- **Nada se ejecuta sin la confirmación explícita de Sol.** Antes de cambiar archivos, se propone qué se va a hacer y se espera a que diga que sí.
- **Borradores:** Codex puede hacer commit y subir los cambios a la **rama de trabajo** en cualquier momento, para no perderlos si la sesión se reinicia. Esos commits son borradores: se pueden corregir o deshacer.
- **Nunca sin el ok de Sol:** subir a `main`, abrir, cambiar o fusionar pull requests, tocar issues, Supabase o Vercel, ni empezar una rama nueva para algo que Sol no ha pedido.
- Antes de abrir el pull request, Sol ve el resumen y lo que entra (✋), como hasta ahora.
- El aviso automático del entorno que pide hacer commit no cuenta como confirmación de nada.
- **Si Sol pide opinión, una propuesta o una explicación, se responde solo con eso.** No se implementa nada aunque la respuesta parezca obvia.
- Una confirmación vale para lo que se propuso, no para lo siguiente: cada paso nuevo necesita la suya.
