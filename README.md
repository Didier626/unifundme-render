# UniFundMe — despliegue de pruebas

Copia independiente para https://github.com/Didier626/unifundme-render, rama `main`.
Código web/API basado en `Develop` del proyecto compartido, commit
`576b93109d131d9313c752fca038c93b161d5208` (revisado el 10/12/2026).

Incluye Laravel, frontend React y configuración Docker/Render. La aplicación móvil
se desarrolla en el repositorio original y consume la URL HTTPS de esta API.
Las fuentes web conservan los bytes de esa referencia; se mantienen Dockerfile,
render.yaml y scripts de despliegue de la revisión anterior. No se copian archivos
de entorno, credenciales, dependencias instaladas ni archivos subidos por usuarios.

Consulta [la guía de despliegue](docs/despliegue-render.md) y el
[informe de actualización](docs/actualizacion-api-20261210.md).
Las credenciales se introducen exclusivamente en el panel de Render.

PROBADO localmente: 359 pruebas PHP con SQLite, 603 pruebas frontend y compilación
React. Al crear este commit quedan pendientes la construcción Docker en Render,
la comprobación del estado Live y las verificaciones contra la URL desplegada.
Esta revisión no incorpora migraciones nuevas ni ejecuta el comando de datos demo.
El arranque mantiene la siembra idempotente de roles y categorías del proyecto.
Los aportes siguen usando saldo simulado.

La configuración actual utiliza almacenamiento local temporal: los archivos
subidos pueden perderse al reiniciar o desplegar. La base PostgreSQL es un recurso
separado. No se ejecutan resets, migrate:fresh ni reconstrucciones de datos.

Los cambios del proyecto compartido deben incorporarse de forma revisada.
Esta copia no se actualiza automáticamente desde el repositorio principal.
