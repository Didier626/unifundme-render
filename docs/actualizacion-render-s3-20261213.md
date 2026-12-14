# Actualización de Render — preparada el 13 de diciembre de 2026

Origen: Develop 0d4248d9ce0b62fb24277fe4d24243cea5fbee33. Destino: espejo Didier626/unifundme-render, main 98eb8a47519adc4118ddb47dadde7fabb55c9b32. IMPLEMENTADO y PROBADO localmente; publicación, despliegue, configuración S3 y recorridos reales PENDIENTES.

Se incorporan las fuentes web/API nuevas: chat y sincronización, validaciones y textos, contraseña temporal, retiros y desembolsos por hitos, además de las correcciones de interfaz del repositorio compartido. El frontend de producción conserva los bytes de Develop; las diferencias adicionales son la integración S3 y las reparaciones de pruebas descritas abajo.

## Seguridad y migraciones

Se conservan los bytes de render.yaml, Dockerfile, .dockerignore y deploy/render/*. Se mantienen APP_KEY, DB_URL, SMTP y el plan gratuito. El aplicador no escribe .env ni cambia variables remotas.

Tres migraciones nuevas: create_campaign_withdrawals_table, add_milestone_disbursements y add_required_password_change_to_users. Sus métodos up crean tablas/campos; no eliminan tablas existentes. La segunda incorpora al historial los retiros ya existentes. El arranque actual ejecuta migrate --force y la siembra idempotente de roles/categorías. No se cambió el seeder ni se ejecutan demostraciones. Antes de desplegar revisar una copia de seguridad de PostgreSQL mediante el procedimiento disponible; nunca migrate:fresh, reset ni los métodos down para actualizar.

El móvil debe incorporar el paquete de resolución y compatibilidad: el servidor ahora limita el acceso de cuentas con contraseña temporal y rota su token después de cambiarla. No deshabilitar ese control para permitir versiones antiguas.

## S3

Se adapta el código ya aprobado de imágenes a las fuentes nuevas sin perder los cambios del compañero. El disco dedicado requiere PUBLIC_IMAGES_DISK=public_images_s3 y las variables IMAGES_S3_* / IMAGES_PUBLIC_URL. Sin activarlas sigue el disco public local temporal. No se activó ni contrató ningún proveedor. Endpoint S3 y URL pública son distintos; las credenciales se introducen exclusivamente en el entorno de Render.

Las subidas válidas de hasta 50 MiB usan un PutObject sin ACL por objeto, compatible con R2; el límite de Nginx existente sigue siendo 24 MiB por petición. No se amplían límites del servidor. Las fotos/portadas admiten hasta 10 MiB. Los adjuntos privados/KYC no se publican en el bucket ni se migran.

## Pruebas

- PHP: 381 pruebas aprobadas (SQLite en memoria con clave sintética).
- Frontend Node: 611 aprobadas, ninguna omitida.
- TypeScript/Vite: compilación correcta.
- Móvil integrado: análisis sin incidencias, 785 aprobadas/24 omitidas y APK ARM64 compilado.
- Composer: validación estricta correcta; cinco paquetes añadidos para S3 y ninguna versión previa sustituida.

Se encontraron comprobaciones de frontend desactualizadas en Develop: importaciones TS de componentes nuevos, selectores que buscaban texto en botones ahora accesibles por aria-label, datos de prueba sin contexto de desembolsos, una campaña de recompensas sin nivel y cifras de comisión que la interfaz nueva ya no muestra. Se repararon la carga de fuentes y esas pruebas, manteniendo las aserciones de resultados. También se ajustó ActivityMailTest para el evento de desembolso que el contrato nuevo excluye del correo. No se alteró ese comportamiento de producción para hacer pasar pruebas.

No se ejecutaron llamadas a DeepSeek ni se configuró DEEPSEEK_API_KEY. El asistente informa que no está habilitado si falta esa configuración; no se inventan respuestas ni se contrata consumo. El código nuevo admite DEEPSEEK_SUPPORT_MODEL y DEEPSEEK_CAMPAIGN_MODEL.

La revisión anterior de Composer detectó 60 avisos en 13 dependencias ya existentes, ninguno en los cinco paquetes de S3 añadidos. Su actualización y evaluación de producción siguen pendientes y no se presentan como resueltas por esta entrega.

## Finalización pendiente

Aplicar y validar primero la resolución móvil. Preparar la actualización local del espejo con su aplicador. Crear/conectar el bucket y configurar el entorno antes de desplegar para evitar otra pérdida de archivos locales. Publicar/desplegar por el flujo autorizado y comprobar estado Live, /up, API pública, recursos web y recorridos web/Android. Verificar foto, portada y adjunto público antes/después de un reinicio; las URL antiguas 404 deben volver a subirse.

No se hicieron cambios remotos durante la preparación. Llevar las adaptaciones S3 y de pruebas al repositorio principal mediante una revisión compatible antes de reemplazar el espejo desde otra versión de Develop.
