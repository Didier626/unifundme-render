# KYC y documentos privados persistentes en R2

Fecha: 14 de diciembre de 2026. Base exacta del espejo: main 0865f610a58cc9a6708650c4969096d71dea5afe. IMPLEMENTADO y PROBADO localmente; configuración, despliegue y persistencia real privada PENDIENTES.

## Alcance y permisos

Se conservan las URL y contratos de web/Android. Un disco dedicado guarda KYC (documento y validación facial), documentos de campaña, adjuntos de avances privados y evidencias de hitos. No cambia el disco por defecto, el bucket público, la base de datos ni las dependencias. No requiere APK nuevo.

El bucket permanece privado. Laravel entrega bytes, nunca una URL pública o una redirección al proveedor. KYC/documentos usan enlaces firmados de aplicación de 15 minutos, emitidos únicamente al dueño o administración activa. Son capacidades temporales: quien reciba uno puede utilizarlo durante su validez; no deben compartirse. La firma incluye el usuario emisor y el recurso. Cada descarga vuelve a comprobar que ese usuario siga activo, no tenga cambio obligatorio de contraseña, conserve su permiso y que el documento continúe registrado. Retirar una referencia, eliminar el documento/perfil o revocar el rol del emisor invalida la descarga. No se firma texto arbitrario ni campos de otras cuentas.

Adjuntos privados requieren autenticación y permisos actuales de la campaña; se mantiene la comprobación de participación del equipo. Las evidencias de hitos mantienen la visibilidad previa: son accesibles públicamente solo cuando la campaña lo permite. Los documentos de campaña solo se entregan en el endpoint público tras aprobación y publicación explícitas; su objeto R2 nunca se convierte en público. KYC no puede publicarse por ese mecanismo.

Las respuestas tienen no-store, nosniff, sandbox y no-referrer. HEAD consulta metadatos sin descargar el cuerpo; GET admite rangos simples para PDF/vídeo. La lectura se transmite sin cargar el archivo completo en memoria ni crear una copia pública. Los rangos se recortan en el flujo del servidor; un rango avanzado puede requerir leer los bytes previos del objeto. No se añaden permisos CORS públicos: el cliente sigue descargando desde Laravel.

## Crear el bucket y su token

1. Cloudflare → R2 Object Storage → Create bucket.
2. Nombre: `unifundme-privados-pruebas`, ubicación automática y clase Standard.
3. Mantener DESHABILITADA la URL pública r2.dev. No conectar dominios públicos ni Workers que expongan su contenido. Verificar esta configuración en el panel; el comando de configuración de Laravel no puede certificar las políticas de Cloudflare.
4. R2 → Manage API tokens → Create Account API token.
5. Nombre sugerido `unifundme-render-privados`, permiso Object Read & Write y alcance SOLO al bucket privado nuevo. Crear un token separado del de imágenes. Elegir una vigencia operativa y registrar su vencimiento para rotarlo antes de que deje de funcionar.
6. Guardar Access Key ID y Secret Access Key de forma privada; el secreto se muestra una vez. No enviarlos al chat, Git, APK, capturas ni documentación.

## Variables exclusivas del servidor

En Render → unifundme-api-pruebas → Environment, añadir sin sustituir las variables existentes:

| Variable | Valor |
| --- | --- |
| PRIVATE_FILES_DISK | private_files_s3 |
| PRIVATE_S3_BUCKET | unifundme-privados-pruebas |
| PRIVATE_S3_REGION | auto |
| PRIVATE_S3_ENDPOINT | https://5f1dcde2c46b87718680e31246a98b9d.r2.cloudflarestorage.com |
| PRIVATE_S3_PATH_STYLE | false |
| PRIVATE_S3_KEY | Access Key ID del token privado |
| PRIVATE_S3_SECRET | Secret Access Key del token privado |

No hay variable PRIVATE_PUBLIC_URL: este almacenamiento no tiene dirección pública. Guardar con Save only hasta que el código actualizado esté subido y listo para un despliegue normal. No modificar APP_KEY, DB_URL, correo, FILESYSTEM_DISK ni variables IMAGES_. No cambiar el plan gratuito de Render. R2 comparte el cupo de uso de la cuenta; el exceso puede facturarse según el proveedor.

El servicio rechaza la reutilización del bucket de imágenes en el mismo endpoint, URL pública en el disco, visibilidad pública, endpoint sin HTTPS o claves incompletas. Esa protección no detecta un bucket mal expuesto externamente: verificar el panel de Cloudflare es obligatorio.

## Instalación y activación

Aplicar el paquete solo en C:/Users/gisse/dev/unifundme-render, main limpio en 0865f61. El aplicador comprueba originales/payload y crea un ZIP de respaldo antes de escribir; no instala dependencias, no cambia Git ni despliega. El soporte S3 ya forma parte de composer.lock, que se conserva íntegro. No hay migraciones nuevas.

Los límites de Nginx/PHP ahora admiten la carga definida por Laravel: archivo hasta 50 MiB, petición multipart hasta 64 MiB. Cada endpoint conserva sus límites más estrictos (KYC identidad 10 MiB, documentos 20 MiB, etc.). El límite agregado del cliente Android continúa vigente. No se amplían formatos permitidos ni memoria PHP.

Cuando el paquete esté aplicado/verificado y las siete variables guardadas, subir el commit de la copia de Render y hacer un despliegue normal. No utilizar Restart para activar variables pendientes. Verificar commit, estado Live, /up, web/API y logs. No ejecutar migrate:fresh, reseteos ni datos demo.

Si se dispone de una terminal autenticada en el servicio, `php artisan private-files:check` valida selector, credenciales presentes y adaptador sin consultar/escribir objetos ni mostrar secretos. Un resultado correcto NO demuestra credenciales válidas, privacidad externa ni persistencia. El arranque normal usa config:cache; no cambiar su proceso.

## Pruebas reales para cerrar

1. Desde Samsung enviar KYC nuevo y un documento de campaña; comprobar apertura desde web con administración y desde la cuenta propietaria.
2. Intentar obtener las mismas referencias con otra cuenta: no debe recibir enlaces de KYC/documentos ajenos ni adjuntos privados del equipo. URL sin firma o firma alterada: rechazada. Una firma caducada necesita renovación desde el perfil/revisión.
3. Verificar un PDF y vídeo KYC, incluido HEAD/rango en el visor web. Probar un archivo de más de 20 MiB y menor que el máximo del endpoint para comprobar el nuevo límite del servidor.
4. Subir un adjunto privado y evidencia de hito, y probar los roles actuales. Un documento solo será visible al visitante tras aprobación y publicación explícita; retirar esa publicación vuelve a bloquearlo.
5. Reiniciar Render, renovar los enlaces temporales y volver a abrir los mismos archivos. Comprobar también las imágenes públicas para descartar regresiones.
6. Confirmar en Cloudflare que ningún archivo privado está en el bucket público y que el bucket nuevo sigue sin acceso público.

Los archivos antiguos locales no se trasladan por cambiar la variable. Solo se conservan si todavía existen en la misma instancia; la compatibilidad de lectura local no es un respaldo. El usuario confirmó que los existentes son de prueba y puede volver a subirlos. No hay borrado ni migración de datos automática. Si el KYC anterior está pendiente y sus archivos ya faltan, administración debe rechazar esa solicitud de prueba para que el dueño pueda enviar el conjunto nuevo. Un KYC aprobado cuyo soporte falte debe regularizarse con administración; no se alteran aprobaciones ni identidades automáticamente.

## Integridad y errores

Las nuevas subidas van exclusivamente al disco seleccionado; un fallo de configuración o proveedor devuelve 503 y no cae al disco temporal/público. En KYC los dos archivos se completan antes de actualizar el perfil, con bloqueo de fila; una operación incompleta revierte el estado y compensa los objetos nuevos. Documentos, avances y evidencias mantienen idempotencia y compensación al fallar la referencia SQL. Un fallo de limpieza puede dejar un objeto huérfano privado; nunca se elimina el archivo anterior para intentar compensar. La limpieza de huérfanos requiere una política posterior, fuera de esta activación.

Los comandos históricos de saneamiento de KYC/adjuntos heredados siguen siendo herramientas locales y no se ejecutan automáticamente; no sirven para migrar este bucket. Backups SQL, informes generados, archivos de diagnóstico y comprobantes financieros del flujo público conservan su mecanismo previo; no están incluidos en el selector privado. No se atribuye persistencia a todo el sistema por activar este disco.

Las pruebas automatizadas usan SQLite en memoria, archivos sintéticos, discos simulados y el adaptador S3 real con transporte simulado. No escriben datos reales en R2. Las pruebas de permisos se apoyan también en toda la suite previa. PostgreSQL/R2 reales y conservación tras un reinicio requieren la lista de cierre anterior.

Los avisos de seguridad de dependencias detectados antes de este cambio continúan como tarea separada; no se actualizaron paquetes ni se afirma que el producto completo esté listo para producción.

## Referencias oficiales

- Laravel 13: https://laravel.com/docs/13.x/filesystem
- R2, buckets privados por defecto y exposición pública: https://developers.cloudflare.com/r2/buckets/public-buckets/
- R2, tokens y alcance por bucket: https://developers.cloudflare.com/r2/api/tokens/
- R2, compatibilidad S3 (sin ACL de objetos): https://developers.cloudflare.com/r2/api/s3/api/
- Render, almacenamiento temporal: https://render.com/docs/free
- Render, despliegues y variables pendientes: https://render.com/docs/deploys
