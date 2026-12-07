# UniFundMe — despliegue de pruebas

Copia independiente para https://github.com/Didier626/unifundme-render, rama `main`.
Código web/API basado en `Develop` del proyecto compartido, commit
`ad5297d29c63b26ca762b78b4ecc2635ae2770c1` (revisado el 07/12/2026).

Incluye Laravel, frontend React y configuración Docker/Render. La aplicación móvil
se desarrolla en el repositorio original y consume la URL HTTPS de esta API.
No se copiaron el historial Git, archivos de entorno, cargas antiguas,
dependencias instaladas ni compilaciones. No se modificó la lógica web original.

Consulta [la guía de despliegue](docs/despliegue-render.md) para crear el Blueprint,
configurar el correo SMTP y la primera cuenta administradora, y probar el móvil.
Las credenciales se introducen exclusivamente en el panel de Render.

El arranque crea tablas, roles y categorías; no crea usuarios demo, campañas ni
aportes. La cuenta administradora se crea con las variables privadas de Render.
Los aportes siguen usando el mecanismo de saldo simulado que tiene el proyecto.

Estado: actualización preparada y verificada localmente: compilación React,
598 pruebas frontend y 348 pruebas PHP con SQLite superadas. El Dockerfile,
render.yaml y los scripts de despliegue conservan sus bytes originales.
El usuario autorizó desplegar aceptando la pérdida de archivos temporales.
Pendientes al preparar esta revisión: publicación, construcción Docker en Render,
seis migraciones en PostgreSQL y pruebas web/móvil.
Consulta [el informe de actualización](docs/actualizacion-api-20261207.md).

Render gratuito tiene suspensión por inactividad, base de datos de duración limitada
y almacenamiento local efímero. Esta configuración es para pruebas y no conserva
archivos subidos después de reinicios/despliegues. No presupone almacenamiento
externo ni una pasarela de pagos reales.

Los cambios del compañero deben incorporarse de forma revisada. Esta copia no se
actualiza automáticamente desde el proyecto compartido.
