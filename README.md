# UniFundMe — copia de pruebas de Render

Espejo Didier626/unifundme-render, main. Origen compartido Develop 0d4248d9ce0b62fb24277fe4d24243cea5fbee33. La actualización pública se desplegó como 0865f610a58cc9a6708650c4969096d71dea5afe: Live, web/API/recursos verificados; el usuario reportó correctas las pruebas entre web y Samsung.

Esta entrega añade persistencia S3/R2 para KYC, documentos de campaña, adjuntos privados y evidencias de hitos. IMPLEMENTADA y PROBADA localmente; configuración privada y despliegue nuevo PENDIENTES. Requiere otro bucket, sin URL pública, y sus variables exclusivas. No requiere modificar el APK, nuevas dependencias ni migraciones. Se conservan el plan gratuito, Dockerfile, arranque, APP_KEY, base de datos y HTTPS; solo se alinean los límites de carga Nginx/PHP con la API.

Guías: [almacenamiento privado](web/docs/archivos-privados-r2-20261214.md), [informe técnico](docs/almacenamiento-privado-20261214.md) y [configuración de imágenes públicas](web/docs/imagenes-publicas-s3-20261213.md). No se ejecutan datos demo ni reseteos. Los archivos anteriores de prueba se volverán a subir por decisión del usuario; no se migran ni eliminan automáticamente.
