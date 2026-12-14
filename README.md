# UniFundMe — copia de pruebas de Render

Espejo Didier626/unifundme-render, main. Origen funcional compartido: Develop 0d4248d9ce0b62fb24277fe4d24243cea5fbee33. Base vigente verificada: ea3c2e601f06f7aa302c043df1159f56db4d30dd, con imágenes públicas y archivos privados R2 desplegados. El usuario reportó pruebas correctas entre web y Samsung; no se afirma una prueba independiente de persistencia tras reiniciar.

Esta entrega adapta los dos asistentes a Cloudflare Workers AI por elección del usuario: modelo aprobado, guía pública comprobada, límites diarios persistentes y errores/reintentos controlados. IMPLEMENTADA y PROBADA LOCALMENTE: 418 pruebas PHP, 6.787 aserciones, 615 frontend y build correcto. PENDIENTE: confirmar Workers Free, token real, aplicar, registrar, desplegar y probar consultas conectadas. No se modificaron planes ni se realizaron commits/pushes/despliegues.

Se conservan contratos API y APK, almacenamiento público/privado, Dockerfile, arranque, APP_KEY, correo y DB. Una migración aditiva crea solo los contadores de IA. No se ejecutan datos demo ni reseteos. El límite interno inicial de 100 intentos diarios no garantiza 100 consultas gratuitas: la cuota de Cloudflare se mide en Neurons y puede agotarse antes. La confirmación Free es manual; no activa ni comprueba automáticamente facturación.

Guías: [asistentes IA y configuración](web/docs/ia-cloudflare-20261214.md), [informe de seguimiento](docs/asistentes-ia-cloudflare-20261214.md), [archivos privados](web/docs/archivos-privados-r2-20261214.md) e [imágenes públicas](web/docs/imagenes-publicas-s3-20261213.md). No se sincronizó automáticamente el repositorio compartido ni otros chats.

Actualización preparada de respuestas IA: [salidas parciales y extensión](web/docs/respuestas-ia-20261214.md). Base Live f254bb1. Implementada/probada localmente; despliegue nuevo pendiente. No necesita variables ni migraciones nuevas.
