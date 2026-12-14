# Imágenes públicas persistentes compatibles con S3

13 de diciembre de 2026. Base de despliegue: espejo 98eb8a47519adc4118ddb47dadde7fabb55c9b32; fuentes actualizadas a Develop 0d4248d9ce0b62fb24277fe4d24243cea5fbee33. Servicio unifundme-api-pruebas, Render gratuito, web/. IMPLEMENTADO; activación y prueba real PENDIENTES.

## Diseño y alcance

PUBLIC_IMAGES_DISK selecciona el disco dedicado. Por defecto public mantiene compatibilidad. public_images_s3 guarda fotos/portadas de ambos perfiles, portadas de campañas y adjuntos públicos de avances. No cambiar FILESYSTEM_DISK, public, local ni el disco s3 existente para activar esta función.

PublicImageStorage valida la configuración antes de crear el SDK; no utiliza su cadena implícita de credenciales. Las fotos usan claves con SHA-256 de contenido, separadas por cuenta/tipo/campo o campaña, para que un reintento del mismo archivo devuelva la misma URL. El registro se actualiza después de guardar. Las versiones anteriores no se borran automáticamente. Definir más adelante una política de limpieza de objetos sin referencias, sin borrar archivos aún utilizados.

La URL sale de Storage::disk(...)->url(...). La web existente ya consume avatarUrl, coverUrl, coverImageUrl y otherUser.avatar; no se cambió la interfaz React. El móvil incorpora su representación. No se añaden claves al APK.

El acceso público se define en el bucket/CDN. Se suprime el encabezado ACL por objeto al subir, compatible con R2 y buckets S3 con ACL deshabilitadas. El token del servidor debe limitarse al bucket de medios públicos y permitir lectura/escritura de objetos; los adjuntos públicos también necesitan borrado para la compensación de una operación fallida. Mantener privadas las credenciales.

## Configuración

Configurar estas variables en el entorno del servicio, nunca pegarlas en el chat o guardarlas en Git:

| Variable | Valor |
| --- | --- |
| PUBLIC_IMAGES_DISK | public_images_s3 |
| IMAGES_S3_KEY | Clave de acceso del proveedor |
| IMAGES_S3_SECRET | Secreto del proveedor |
| IMAGES_S3_BUCKET | Nombre del bucket público dedicado |
| IMAGES_S3_REGION | Región del proveedor; auto para R2 |
| IMAGES_S3_ENDPOINT | Endpoint S3 HTTPS; en R2 https://ACCOUNT_ID.r2.cloudflarestorage.com |
| IMAGES_PUBLIC_URL | URL base pública HTTPS del bucket/CDN, sin barra final y sin ruta al bucket si ya es su dominio |
| IMAGES_S3_PATH_STYLE | false para R2; según proveedor para otros servicios |

El endpoint S3 es para el servidor y NO es la URL pública para mostrar fotos. Para pruebas R2 permite un dominio r2.dev; tiene límites y no está destinado a producción. Para producción usar un dominio público propio conectado al bucket. Ninguna carpeta KYC/documentos privados debe copiarse allí. La activación de R2 requiere cuenta y suscripción; el uso incluido no garantiza coste cero fuera de sus límites. No se contrató ningún servicio.

Para Flutter web o lecturas mediante fetch, configurar CORS del bucket para los orígenes exactos de la web de pruebas, con GET/HEAD. La subida actual viaja por Laravel autenticado y no requiere dar permisos de escritura pública al navegador.

Tras instalar el código/dependencias y configurar el entorno, ejecutar:

```powershell
php artisan config:clear
php artisan images:check
```

El segundo comando NO lee ni escribe objetos, no muestra secretos y no contacta al proveedor. Solo valida configuración y adaptador. Devuelve código 1 si falta configuración o sigue el disco local. Un resultado correcto no demuestra credenciales válidas ni lectura pública.

El Dockerfile existente instala composer.lock en el build. No ejecutar composer update para desplegar; usar composer install. El paquete actual añade cinco dependencias transitivas/directas sin cambiar versiones previas: league/flysystem-aws-s3-v3, aws/aws-sdk-php, aws/aws-crt-php, mtdowling/jmespath.php y symfony/filesystem.

## Validación antes de dar por resuelto

1. Configurar un bucket vacío dedicado y su URL pública; registrar los secretos únicamente en el entorno del servidor.
2. Preparar la actualización de la copia de Render con el aplicador separado. Revisar el diff y probarla. No desplegar hasta que el bucket esté listo.
3. Desplegar mediante el flujo autorizado del usuario, manteniendo Render gratuito. No cambiar APP_KEY ni DB_URL. Este paquete no ejecuta despliegues ni migraciones.
4. Subir desde web y Android una foto, portada de perfil y portada de campaña; comprobar la misma URL HTTPS y su lectura sin sesión.
5. Publicar un avance con imagen; comprobar desde otro participante y desde el detalle público.
6. Reiniciar o redesplegar Render y volver a leer las mismas URL. Repetir desde ambos clientes.
7. Confirmar que KYC y documentos privados siguen protegidos.

Las tres URL antiguas inspeccionadas devolvieron 404. Si los archivos originales no están disponibles, volver a subirlos después de activar S3. No se migraron archivos ni se reescribieron registros existentes. Cambiar IMAGES_PUBLIC_URL en el futuro no actualiza automáticamente las URL ya guardadas.

## Límites y seguimiento

Los documentos privados/KYC y los adjuntos de avances privados siguen en local. En Render gratuito aún pueden perderse; necesitan una implementación privada separada que conserve autorizaciones y descargas, no un bucket público.

La integración está verificada con discos simulados y el adaptador real S3 con transporte simulado, sin credenciales reales ni llamadas de escritura externas. La comprobación de persistencia tras redesplegar sigue pendiente.

Composer audit detectó 60 avisos en 13 paquetes que ya existían en composer.lock de la base. Los cinco paquetes añadidos no aparecieron en esos avisos. No se actualizaron los paquetes ajenos a esta función: requiere revisión de seguridad separada antes de afirmar que el sistema está listo para producción.

Como este cambio se prepara para el espejo de despliegue, debe incorporarse también al repositorio principal con una revisión de compatibilidad antes de una futura sincronización; de lo contrario podría perderse al reemplazar web/ desde Develop. No aplicar este paquete a otra base si el comprobador la rechaza.

## Fuentes oficiales

- Laravel 13, almacenamiento y discos S3: https://laravel.com/docs/13.x/filesystem
- Render gratuito, almacenamiento temporal: https://render.com/docs/free
- R2, API S3 y región: https://developers.cloudflare.com/r2/api/s3/api/
- R2, acceso público y dominios de pruebas: https://developers.cloudflare.com/r2/buckets/public-buckets/
- R2, inicio y condiciones de activación: https://developers.cloudflare.com/r2/get-started/
- R2, uso incluido y precios: https://developers.cloudflare.com/r2/pricing/
