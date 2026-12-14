# Comprobante PDF con identidad UniFundMe — 14/12/2026

APROBADO e IMPLEMENTADO; verificación del entorno en VERIFICACION.txt del paquete. Pendiente aplicar, publicar y desplegar en Render.

El endpoint GET /api/v1/investments/{id}/receipt sigue autenticado y limitado al donante; no cambian ruta, nombre de descarga ni contrato. InvestmentController incrusta como data URI el PNG local versionado public/logo-color.png. La imagen no depende de R2, una URL remota ni credenciales. El logotipo se dibuja con la proporción original dentro de una cabecera sobria.

La plantilla conserva referencia, donante/correo, campaña, fecha en America/La_Paz, estado e importe. Añade estado traducido, opción sin recompensa explícita y un aviso claro de saldo simulado. Todos los valores variables siguen escapados por Blade. No convierte el comprobante en una factura ni en un justificante de pago bancario.

Dompdf necesita GD para PNG con transparencia. El Dockerfile actual de Render ya instala/configura gd con PNG/JPEG: no se cambian imagen, dependencias ni arranque. Para comprobar localmente se habilitó GD solo en el runtime de pruebas aislado. APP_KEY sintética de pruebas y SQLite en memoria; nunca claves de producción.

Base: 74ef38471d6a20f9ef3947e704e8e983480799ee, main de Didier626/unifundme-render. El aplicador verifica 764 fuentes y respalda antes de escribir. No realiza commits, pushes, migraciones, cambios de variables ni despliegues. No afecta R2, KYC/documentos, IA ni correo.

Referencias: https://github.com/dompdf/dompdf (PNG y recursos locales/data URI); https://www.w3.org/WAI/WCAG22/Understanding/error-prevention-legal-financial-data.html (revisión).

Tras desplegar, volver a consultar un comprobante desde web y móvil; comprobar logo legible, datos completos y aviso de simulación. Los PDF guardados previamente fuera de la aplicación no se reescriben.
