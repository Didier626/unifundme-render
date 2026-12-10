# Actualización de web/API — 10 de diciembre de 2026

## Referencias verificadas

- Origen: el ZIP de Develop compartido por el usuario, cuyo comentario Git identifica
  `576b93109d131d9313c752fca038c93b161d5208`.
- Destino: Didier626/unifundme-render, main; base
  `c3e14d11617881e0fb791105ebc9f724d62e33bf`.
- La copia local de los 715 archivos de la base coincidió con sus blobs remotos.
- Se compararon 700 archivos fuente web elegibles; 18 cambiaron o se añadieron.
- Se conservan Dockerfile, render.yaml, configuración HTTPS, scripts de arranque,
  locks de dependencias y todas las migraciones. No se modifica el proyecto móvil.

## Cambios incorporados

- Verificación y recuperación de correo informan indisponibilidad cuando el
  transporte no entrega mensajes o la conexión de cola no es compatible.
- El formulario web hace explícita la incorporación de documentos y evita guardar
  sin resolver archivos seleccionados que aún no se añadieron a la lista.
- Comando opcional y guía para datos sintéticos de demostración, más pruebas SQA.
  El comando no forma parte del arranque y no se ejecuta durante esta actualización.
- Se conserva la documentación del despliegue anterior como antecedente.

## Verificación local — PROBADO

- PHPUnit: 359 pruebas, 6142 aserciones, sin fallos; base SQLite aislada en memoria.
- Frontend: 603 pruebas aprobadas, ninguna omitida.
- TypeScript/Vite: compilación correcta.
- No se incorporan dependencias nuevas ni migraciones nuevas.

## Despliegue y límites — PENDIENTE al crear este commit

Publicar esta revisión, construir Docker en Render, esperar Live y consultar /up,
la web, sus recursos estáticos y la API pública. Las pruebas locales no equivalen
al recorrido manual en Samsung ni a la entrega real de correo SMTP.

La base PostgreSQL no se reinicia. El arranque conserva sus operaciones existentes
migrate --force y la siembra idempotente de catálogos. El almacenamiento local del
servicio sigue siendo temporal; los archivos subidos no forman parte de esta copia.
