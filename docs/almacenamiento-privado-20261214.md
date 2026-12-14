# Actualización técnica — almacenamiento privado

Fecha: 14 de diciembre de 2026. Área: backend/API y configuración Docker de la copia Render. Issue: no se identificó uno específico. Base Git: 0865f610a58cc9a6708650c4969096d71dea5afe (main del espejo). Origen Develop conservado: 0d4248d9ce0b62fb24277fe4d24243cea5fbee33.

## Estado anterior y nuevo

Antes, KYC, documentos de campaña, adjuntos privados y evidencias se almacenaban en el disco local temporal de Render. Ahora hay un selector dedicado compatible con S3/R2 y entrega controlada desde Laravel. Local es el valor por defecto de desarrollo; activar persistencia requiere bucket privado y siete variables del servidor.

APROBADO por el usuario: implementar la persistencia privada, mantener Render gratuito y volver a subir los archivos actuales de prueba. IMPLEMENTADO y PROBADO localmente. Activación privada remota, credenciales, nuevo commit/push/despliegue y persistencia real: PENDIENTES. No se modificaron automáticamente conversaciones ni el repositorio original compartido.

## Archivos involucrados

- web/config/filesystems.php, web/config/private_files.php.
- web/app/Services/PrivateFileStorage.php y PrivateFileLinks.php.
- web/app/Http/Controllers/ProfileController.php, CampaignController.php, CampaignReadController.php, AdminController.php, FileController.php, PrivateUpdateAttachmentController.php y MilestoneEvidenceController.php.
- web/app/Console/Commands/CheckPrivateFiles.php.
- web/deploy/render/php.ini y nginx.conf.template.
- web/tests/Feature/PrivateFileStorageTest.php.
- web/docs/archivos-privados-r2-20261214.md, README.md, docs/source-version.json y este informe.

Se mantienen contratos web/Android, reglas de publicación y roles. Las firmas KYC/documentos ahora incorporan emisor/recurso y se revocan si deja de existir el recurso o el emisor pierde acceso. Se admiten HEAD y rangos simples para previsualizaciones sin descargar todo el archivo en memoria. El SDK no envía ACL, incluso en cargas mayores de 16 MiB. KYC actualiza su estado solo tras guardar ambos archivos y compensa las subidas incompletas. Los límites del servidor se alinean con los 50 MiB admitidos por la API; no se cambia la memoria ni se añaden dependencias.

## Verificación

- Suite PHP completa: 399 pruebas, 6677 aserciones correctas, SQLite en memoria y APP_KEY sintética.
- 18 pruebas nuevas: subida remota/descarga, firma y expiración, revocación de permisos/referencias, perfiles emprendedor/inversionista, separación pública/privada, compatibilidad local, pérdida del disco local con adaptador recreado, adjuntos/hitos, aprobación pública explícita, HEAD/rangos, formatos inválidos, configuración insegura, fallos de proveedor/SQL y compensación KYC.
- Adaptador S3 real con transporte simulado: lectura/HEAD y cargas de 18 MiB, sin ACL ni escrituras reales.
- Aplicador: verificación y aplicación LF/CRLF, respaldo byte a byte, índice intacto, rechazo de otra base/cambios locales/payload alterado y rollback ante fallo simulado; detalle junto al paquete.
- No se repitieron las 611 pruebas frontend ni las de Flutter: no cambió código de esos clientes. Se cotejó que frontend, movil, composer.json/lock, Dockerfile, arranque, HTTPS y render.yaml no cambian; solo los dos límites de carga del servidor se ajustan expresamente.
- Sin nuevo APK ni migraciones. No se probaron Docker, PostgreSQL o R2 reales en esta fase.

## Pendientes

Configurar bucket/token privados en Cloudflare y variables en Render; aplicar el paquete local, publicar y verificar el despliegue; volver a subir archivos de prueba y probar permisos/persistencia tras reiniciar. Conservar privacidad del bucket y gestionar vencimiento del token. Definir limpieza segura de objetos huérfanos. Incorporar después la adaptación del espejo al repositorio original para no perderla al sincronizar. Mantener la revisión de seguridad de dependencias y respaldos de PostgreSQL como tareas separadas.

Actualizar manualmente «00 | Contexto general y arquitectura» y «05 | Issues, Tareas y Seguimiento» cuando se complete la activación real. Este informe no sustituye esa verificación ni sincroniza los chats.
