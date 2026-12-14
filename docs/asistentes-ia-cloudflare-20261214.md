# Actualización para contexto y seguimiento — 14/12/2026

Área: soporte IA web y asistente de campañas web/API/Android. Sin issue nuevo verificado. Estado previo: ambos endpoints presentes en Develop importado, conexión DeepSeek sin clave en Render. Decisión APROBADA por el usuario: Cloudflare Workers AI gratuito, mantener Render Free.

Estado nuevo: IMPLEMENTADO y PROBADO LOCALMENTE; pendiente activar en Cloudflare/Render. Base exacta del espejo: ea3c2e601f06f7aa302c043df1159f56db4d30dd. Los cambios privados R2 de esa base están Live y el usuario reportó pruebas satisfactorias. No hay commit de la entrega IA todavía.

Cambios: AiProvider restringido a un modelo aprobado, AiPrompt con guía pública comprobada, AiUsageBudget transaccional compartido y migración aditiva ai_usage_counters; control de dos consultas simultáneas y manejo seguro de errores en AiController. Frontend conserva preguntas/contexto, respeta esperas y distingue cuotas. Solo se comparten mensajes y datos del borrador enviados por el usuario; no se conectan archivos privados ni acciones administrativas.

Validaciones: 418 pruebas PHP/6.787 aserciones y 615 pruebas frontend aprobadas; TypeScript/Vite y Pint correctos. HTTP simulado y SQLite aislado, sin uso de secretos ni escrituras reales a Cloudflare. No hay cambios de Flutter ni necesidad de APK para este cambio de proveedor.

Pendiente: confirmar Workers Free, token/configuración, aplicar en Windows, commit/push por flujo habitual, despliegue con nueva tabla y dos consultas reales. Plan y token reales no comprobados. Las 100 consultas/día son un máximo interno configurable, no una garantía de disponibilidad gratuita: Cloudflare mide Neurons. Sin cambios de planes o facturación. No se realizaron commits, pushes ni despliegues.

Archivos principales: web/app/Http/Controllers/AiController.php; web/app/Services/AiProvider.php, AiPrompt.php, AiUsageBudget.php; web/config/ai.php, services.php; web/resources/ai/unifundme-help.es.md; migración 2026_12_14_000001_create_ai_usage_counters_table.php; CheckAi.php; AISupportChat.tsx, AICampaignAssistant.tsx, ai-campaign.api.ts y aiError.ts. Pruebas: CloudflareAiTest.php, AiCampaignChatTest.php, MigrationTest.php y dos suites frontend.

El informe y la guía sirven para actualizar «00 | Contexto general y arquitectura» y «05 | Issues, Tareas y Seguimiento»; no se sincronizaron automáticamente. Detalle de límites y aceptación: web/docs/ia-cloudflare-20261214.md.
