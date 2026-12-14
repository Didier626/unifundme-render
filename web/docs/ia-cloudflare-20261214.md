# Asistentes de UniFundMe con Cloudflare Workers AI

Verificación: 14 de diciembre de 2026. Base del espejo de Render: `ea3c2e601f06f7aa302c043df1159f56db4d30dd`. Se conserva el origen funcional de Develop `0d4248d9ce0b62fb24277fe4d24243cea5fbee33`; el SHA 10a68f0 del repositorio compartido no es un commit del espejo. Esta entrega reemplaza la conexión DeepSeek de Laravel por Cloudflare Workers AI, por decisión del usuario. No modifica `web/backend/` NestJS ni la app móvil.

## Alcance y estado

IMPLEMENTADO y PROBADO LOCALMENTE: integración, límites, guía del soporte y mensajes web. PENDIENTE: confirmar Workers Free, token real, publicar fuentes, migración aditiva, despliegue y dos consultas reales. No se validaron las credenciales ni la facturación de la cuenta. La versión actualmente desplegada continúa en ea3c2e6, con los cambios privados R2 que el usuario reportó probados.

Las rutas y contratos se conservan: POST `/api/v1/ai-support/chat` público y POST `/api/v1/ai-campaign/chat` para emprendedor activo autenticado. Entrada `messages` y contexto permitido; salida `{ "reply": "..." }`. La ayuda para redactar que ya tiene Android puede usar el mismo endpoint sin reinstalar el APK. No se añade un botón de soporte IA a Android en esta entrega.

## Diseño

- Un único proveedor y modelo aprobado: `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, disponible según el catálogo oficial consultado. URL de API fija de Cloudflare con cuenta validada; sin redirecciones, AI Gateway, herramientas, reintentos automáticos ni cambio a DeepSeek u otro proveedor.
- Una petición por consulta; conexión de 5 s y tiempo total de 45 s, por debajo del timeout Nginx existente de 75 s. Dos consultas concurrentes mediante locks del caché compartido. El arranque de Render ya hace `migrate --force` y `config:cache`; no se cambia ese arranque.
- Respuestas de soporte hasta 400 tokens y campañas hasta 900. Un final truncado o una respuesta inválida se informa como fallo, no como sugerencia completa.
- Guía estática en `resources/ai/unifundme-help.es.md`, basada en Navbar, InvestorDashboardPage, DonorContributionsFeed, DonorReceiptsList, ProfileReadiness y los recorridos Android disponibles. Explica comprobantes, campañas, KYC, chat y límites de la instancia de pruebas. Debe actualizarse cuando cambien esos recorridos.
- Mensajes y borradores son datos no confiables. No se conectan herramientas ni se consultan datos personales del usuario para responder. El borrador que el usuario comparte y las preguntas sí se envían a Cloudflare: no introducir datos personales ni documentos privados. El navegador muestra este aviso.
- Se conservan los textos recientes hasta 12.000 caracteres y la descripción hasta 6.000; se limita además el presupuesto de entrada a 18.000 bytes UTF-8 más margen por mensaje. Se retiran mensajes antiguos completos, preservando la pregunta nueva; si aún no cabe, 422 antes de consumir cuota. El historial visible no se borra por esta reducción.
- Errores seguros y separados del historial. El frontend respeta Retry-After, distingue cuota diaria de espera temporal y conserva la pregunta fallida. Cambiar de conversación no evita la espera. Las sugerencias nunca escriben el formulario.

## Gratuidad y límites

Cloudflare Workers Free incluye 10.000 Neurons diarios; al agotarlos rechaza operaciones. Workers Paid puede facturar excesos. R2 tiene una suscripción independiente: disponer de R2 no confirma que Workers sea Free. No activar Workers Paid, no añadir créditos a AI Gateway ni cambiar el modelo para esta integración. El código no puede consultar/verificar el plan de facturación con este token: `AI_FREE_TIER_CONFIRMED` es una confirmación del administrador, no una comprobación automática ni un bloqueo bancario.

| Control interno | Inicial | Configuración |
|---|---:|---|
| Intentos diarios compartidos entre ambos asistentes | 100 | AI_DAILY_REQUEST_LIMIT |
| Intentos diarios por usuario autenticado | 50 | AI_USER_DAILY_REQUEST_LIMIT |
| Intentos diarios por IP observada por Laravel | 50 | AI_IP_DAILY_REQUEST_LIMIT |
| Consultas simultáneas de ambos asistentes | 2 | Código, config/ai.php |
| Límite corto existente de cada ruta | 20/min | Middleware actual |

El reinicio diario es a las 00:00 UTC (20:00 en Bolivia del día anterior). Las 100 consultas son un máximo interno de intentos, no una promesa de 100 respuestas gratuitas: los Neurons dependen del texto, del modelo y del uso de otras aplicaciones de esa cuenta. La cuota de Cloudflare puede agotarse antes. Una llamada que falla también cuenta para evitar reintentos abusivos; una validación, configuración ausente o falta de slot no cuenta. Desactivar límites con cero bloquea las consultas.

Los contadores `ai_usage_counters` se reservan en una transacción SQL con bloqueo del registro global primero; la transacción termina antes de contactar al proveedor. Sobreviven a despliegues y a limpiar caché. Se almacenan fecha, contador y claves HMAC, no IP en claro, prompts ni documentos. Cambiar APP_KEY o borrar estos contadores altera la contabilidad; no hacerlo como método para reintentar. Los contadores antiguos se conservan; una política de retención/purga futura queda fuera de esta entrega.

La IP procede de Request::ip() con la configuración de proxies vigente. Usuarios en la misma red/proxy pueden compartir cuota; no se confía en un X-Forwarded-For arbitrario. Ajustar límites si las pruebas reales muestran agrupación detrás del proxy, verificando primero esa configuración. No se cambia globalmente la confianza de proxies.

## Configuración en Cloudflare y Render

1. Confirmar en el panel de Cloudflare que la cuenta utiliza Workers Free. La pantalla de Workers AI por sí sola no lo demuestra. Si el panel invita a contratar Workers Paid, no contratarlo para esta tarea.
2. En Workers AI, pulsar API REST / Use REST API y crear un token llamado `unifundme-render-ia`. La plantilla debe incluir Cuenta → Workers AI → Leer y Editar, limitada a la cuenta correcta. No usar tokens R2 ni Global API Key.
3. Copiar la cadena real del token directamente en el servicio Render `unifundme-api-pruebas` → Environment. No copiar el comando curl ni el prefijo Bearer. No enviar secretos por chat, guardarlos en Git ni incluirlos en el APK.

| Variable en Render | Valor |
|---|---|
| CLOUDFLARE_AI_API_TOKEN | Token real de Workers AI, secreto |
| CLOUDFLARE_ACCOUNT_ID | 5f1dcde2c46b87718680e31246a98b9d |
| AI_FREE_TIER_CONFIRMED | true solo después de comprobar Workers Free; mientras tanto false |
| AI_DAILY_REQUEST_LIMIT | 100 |
| AI_USER_DAILY_REQUEST_LIMIT | 50 (opcional: predeterminado) |
| AI_IP_DAILY_REQUEST_LIMIT | 50 (opcional: predeterminado) |
| AI_SUPPORT_MODEL | @cf/meta/llama-3.3-70b-instruct-fp8-fast (opcional: predeterminado) |
| AI_CAMPAIGN_MODEL | @cf/meta/llama-3.3-70b-instruct-fp8-fast (opcional: predeterminado) |

Guardar con Save only mientras el código se prepara. Conservar todas las variables APP_KEY, DB_URL, IMAGES_, PRIVATE_, SMTP y Reverb. Las variables antiguas DEEPSEEK_* no se usan ni se copian en esta integración.

4. Aplicar el paquete sobre main limpio ea3c2e6 de `C:/Users/gisse/dev/unifundme-render`. CheckOnly verifica sin escribir. La aplicación hace respaldo y solo modifica los archivos del manifiesto; no hace commits, pushes, instalaciones ni despliegues.
5. Revisar diff/validaciones y después registrar y subir esta entrega por el flujo habitual. Desplegar desde Render manteniendo Free. El arranque añade únicamente la tabla de contadores y cachea la configuración con las variables de Render. No ejecutar `migrate:fresh`, rollback, reset ni datos demo. Esta migración no elimina ni transforma usuarios, campañas, archivos ni saldos.
6. `php artisan ai:check` comprueba configuración/tabla/guía sin llamar a Cloudflare ni consumir cuota. Que pase NO verifica token, plan ni respuesta real. La comprobación conectada se hace con las dos consultas de aceptación.

## Pruebas locales realizadas

- PHP completo: 418 pruebas, 6.787 aserciones aprobadas; incluye 19 pruebas nuevas de proveedor, cuota, espera, memoria Unicode, no divulgación de errores y autorización. Se conservan los casos anteriores de ambos asistentes y de almacenamiento privado.
- Frontend completo: 615 pruebas aprobadas. Incluye aviso de privacidad, cuota diaria, reintentos sin duplicación, espera que persiste al limpiar historial y nueva consulta que conserva contexto del borrador.
- TypeScript y build de producción Vite correctos. Pint correcto en los archivos PHP de la entrega.
- SQLite en memoria y HTTP simulado: no se usaron credenciales ni se llamó a una IA real. El mecanismo SQL usa APIs compatibles con PostgreSQL; la concurrencia real en PostgreSQL/Render todavía requiere comprobación. No se asegura calidad o exactitud de un modelo real con estas pruebas de contrato.
- Aplicador probado en fixtures LF y CRLF, originales/índice conservados, hashes y respaldo íntegros, rechazo de base/rama/cambios/origen/payload incorrectos y recuperación ante un fallo de escritura simulado. PowerShell 7 en Linux; ejecución real en Windows PowerShell 5.1 pendiente del usuario.

## Aceptación tras Live

1. Confirmar SHA de la entrega y estado Live; `/up`, Inicio, catálogo y perfil siguen disponibles. No mostrar los valores secretos en capturas o logs.
2. En Inicio abrir soporte: «¿Dónde descargo el comprobante de mi aporte?». Debe orientar a Mi panel / Mis aportes / Recibo en web y distinguir el recorrido Android. No debe afirmar que consultó aportes o datos de esa cuenta.
3. Como emprendedor, abrir campaña de prueba con título, descripción y meta. Pedir una mejora de redacción y una justificación de la meta. La respuesta debe usar el borrador y no modificarlo. Cerrar/reabrir el asistente conserva la consulta; Nueva consulta limpia solo su conversación.
4. Android: abrir Ayuda para redactar de una campaña propia. Comprobar respuesta con contexto y que el resto de la campaña permanece intacto. No necesita APK nuevo para cambiar proveedor.
5. Probar que una sugerencia no aprueba KYC, publica campañas ni ejecuta pagos. El asistente no tiene esas herramientas. Revisar contenido y claridad de respuestas; mejorar la guía si se observan rutas inventadas.
6. Consultar el consumo de Neurons en Cloudflare y confirmar que sigue Workers Free. No agotar la cuota deliberadamente en producción; los límites se probaron de forma aislada.

| Respuesta | Acción |
|---|---|
| 503 ai_not_configured | Revisar confirmación Free, token presente, cuenta y modelo aprobado; comprobar despliegue/config:cache. No mostrar secretos. |
| 503 ai_unavailable | Verificar migración, conexión SQL o caché; falla cerrado sin llamada si no puede reservar cuota. |
| 429 ai_daily_limit | Esperar Retry-After; no subir a un plan de pago para sortear el límite. Puede ser cuota interna o gratuita de Cloudflare. |
| 429 ai_rate_limited | Esperar Retry-After; puede ser 20/min, dos consultas simultáneas o capacidad del proveedor. |
| 422 | Acortar la pregunta/contexto y revisar datos del borrador; la llamada no se envía. |
| 502 ai_unavailable | Consultar AI provider request failed. Solo se registra proveedor, asistente, tipo de excepción y estado HTTP, sin texto de la consulta ni claves. 401/403 del proveedor apuntan a permisos/token/modelo; no se cambia de proveedor automáticamente. |

## Fuentes oficiales consultadas

- https://developers.cloudflare.com/workers-ai/platform/pricing/ — cuota Free y facturación Paid.
- https://developers.cloudflare.com/workers-ai/get-started/rest-api/ — token y permisos Leer/Editar.
- https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/ — modelo y contexto.
- https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/ — endpoint y rejectIfBusy.
- https://developers.cloudflare.com/workers-ai/platform/errors/ — 3036 cuota y 3040 capacidad.
- https://laravel.com/docs/13.x/cache — locks compartidos.

Pendientes generales separados: sincronizar estas adaptaciones de despliegue al repositorio compartido si el equipo lo decide; revisar advisories de dependencias ya existentes y persistencia de otros archivos fuera del alcance R2 previo. No se actualizaron automáticamente otros repositorios, chats ni el contexto maestro.
