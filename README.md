# UniFundMe — despliegue de pruebas

Copia independiente para https://github.com/Didier626/unifundme-render, rama `main`.
Código web/API basado en `Develop` del proyecto compartido, commit
`d4184e59f2572df2df07c58b000bd749a0f43618` (26/11/2026).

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

Estado: configuración preparada; compilación del frontend y verificaciones de
configuración superadas. Pendientes: imagen Docker en Render, PostgreSQL real,
entrega de correo y recorrido funcional web/móvil contra la URL publicada.

Render gratuito tiene suspensión por inactividad, base de datos de duración limitada
y almacenamiento local efímero. Esta configuración es para pruebas y no conserva
archivos subidos después de reinicios/despliegues. No presupone almacenamiento
externo ni una pasarela de pagos reales.

Los cambios del compañero deben incorporarse de forma revisada. Esta copia no se
actualiza automáticamente desde el proyecto compartido.
