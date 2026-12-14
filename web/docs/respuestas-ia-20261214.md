# Respuestas IA acotadas — 14/12/2026

Base: espejo main f254bb1ad82bb7fa1f9f2fb4e3c794c488604d00, actualmente Live. El usuario observó en Android una consulta fallida. Render registró UnexpectedValueException en campañas a las 05:04:48 (Bolivia); el registro previo no permite distinguir la causa exacta de invalidación.

Se piden respuestas de campañas de 200 palabras, con máximo de 1200 tokens en lugar de 900. Si hay texto válido y finish_reason=length se conserva el texto con un aviso explícito «Respuesta parcial» y partial=true. No se presenta como una respuesta completa ni se vuelve a llamar automáticamente. Se conserva reply como string para web y APK anteriores; los clientes que ignoran partial también ven la advertencia. La web lo muestra como texto y no aplica cambios al borrador. Se registra únicamente que se agotó extensión, sin el texto.

Respuestas vacías, tipos inválidos, redirecciones, motivos de finalización distintos de stop/length y texto excesivo siguen dando 502 seguro. Los contratos de autenticación, cuotas, cuenta/modelo Cloudflare, R2 y almacenamiento privado se conservan. Aumentar el máximo de salida puede consumir más Neurons por consulta: siguen vigentes los límites internos y la cuota Workers Free; no se activa pago ni fallback.

Implementado y probado localmente. Esta entrega no añade migraciones ni dependencias ni cambia variables. No se realizaron commits, pushes ni despliegues. Resultados en VERIFICACION.txt. Después de aplicar en unifundme-render main limpio, revisar/registrar/subir y desplegar por el flujo habitual; probar una sugerencia real autenticada desde la web y el Samsung. La nueva UI móvil tiene su propio paquete y requiere APK actualizado para mostrar el asistente antes de guardar.

Estado anterior: fallo confirmado de procesamiento, causa concreta sin trazabilidad suficiente. Estado nuevo: manejo explícito y probado del caso parcial, salidas más breves y margen acotado. Pendiente verificar con la consulta real del usuario tras Live. No se declara que el límite de extensión haya sido la causa única del incidente original.
