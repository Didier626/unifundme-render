# Actualización de la API de pruebas — 07/12/2026

## Referencias y estado

- APROBADO: preparar, publicar y desplegar la actualización de la copia de pruebas en Render.
- IMPLEMENTADO EN ESTA ENTREGA: código web/API exportado de `Develop`, commit
  `ad5297d29c63b26ca762b78b4ecc2635ae2770c1`, conservando la configuración del despliegue.
- PROBADO LOCALMENTE: verificaciones indicadas abajo.
- ESTADO AL PREPARAR ESTA REVISIÓN: publicación, construcción Docker, despliegue,
  migraciones PostgreSQL y recorridos con la API nueva pendientes de verificar.
  El usuario autorizó continuar aceptando la pérdida de los archivos temporales.
- La copia local de Windows se sincronizará después desde este repositorio.
- Servicio: `unifundme-api-pruebas`, repositorio `Didier626/unifundme-render`, rama `main`.
- Commit desplegado al revisar: `90a7b4583b270f50609c1063199e04946bf3e289`.
- El código anterior correspondía a `d4184e59f2572df2df07c58b000bd749a0f43618`.

La preparación no modifica el repositorio compartido ni la aplicación móvil.
El Dockerfile, `.dockerignore`, scripts `web/deploy/render/` y `render.yaml`
conservan exactamente sus bytes del commit desplegado. No se cambian credenciales,
recursos, plan, configuración del correo ni despliegue automático.

## Código incorporado

Se incorporan los archivos fuente web revisados, incluidos contratos de API,
restricciones de cuentas administrativas, campañas guardadas, seguimiento y avisos,
equipos y permisos, incidencias de recompensas, evidencias y adjuntos privados,
junto con el frontend y las pruebas correspondientes. Se preservan los bytes del
código fuente exportado. Los lockfiles Composer y npm no cambiaron.

Se excluyen archivos de entorno, cargas de usuarios, almacenamiento de ejecución,
semillas SQL históricas, archivos `.orig`, parches sobrantes y reportes temporales
`bundle-after.json` y `bundle-baseline.json`. No se eliminan archivos propios del despliegue.

## Migraciones

El inventario de PostgreSQL fue consultado en modo lectura: tiene 15 migraciones.
Quedan seis migraciones de aplicación pendientes:

1. `2026_11_26_000001_add_campaign_document_upload_identity`
2. `2026_11_30_000001_create_reward_claim_incidents_table`
3. `2026_11_30_000002_create_saved_campaigns_table`
4. `2026_11_30_000003_create_campaign_following_tables`
5. `2026_11_30_000004_create_campaign_teams`
6. `2026_11_30_000005_add_campaign_team_permissions`

Sus métodos `up()` agregan tablas o columnas. El arranque existente ejecuta
`artisan migrate --force` y el seeder de catálogos con `firstOrCreate`; no utiliza
`migrate:fresh`, `refresh`, truncados ni semillas de usuarios de demostración.
Esto no sustituye un respaldo ni prueba la ejecución de estas migraciones en PostgreSQL.

## Verificación local

- Node 24.22.3: `npm run build` correcto.
- Pruebas frontend: 598 aprobadas, ninguna omitida.
- PHP 8.4.27 / PHPUnit 12.5.39: 348 pruebas, 6052 aserciones aprobadas, con SQLite.
- Sintaxis de 122 archivos PHP de aplicación, migraciones y utilidades de despliegue: correcta.
- `sh -n web/deploy/render/start.sh`: correcto.
- Ensayo de actualización SQLite: 15 → 21 migraciones; los valores de fixtures en
  usuarios, categorías, campañas y documentos se conservaron.
- Las pruebas automatizadas se ejecutaron sin acceso a la red externa y no usaron
  las credenciales ni los datos de Render. Se reutilizaron dependencias locales
  cuyos lockfiles coinciden.
- No hay Docker disponible en el entorno de preparación: no se afirma una prueba
  de la imagen completa ni de las migraciones en PostgreSQL.

## Archivos de prueba y autorización de despliegue

El 07/12/2026 el usuario indicó que no necesita conservar los datos de prueba y
que los volverá a crear después. Se canceló el flujo de respaldo y autorizó
continuar con la actualización de la copia de Render. Se acepta la pérdida de
archivos del disco efímero durante el despliegue. No se reinicia la base de datos:
el arranque ejecuta las seis migraciones aditivas normales.

El servicio gratuito conserva la limitación documentada de almacenamiento local
no persistente. Los archivos que se suban después también pueden perderse al
reiniciar, desplegar o suspender la instancia. La API conserva el mecanismo de
saldo simulado del proyecto. No se agregan servicios de pago ni almacenamiento externo.

## Seguimiento

Esta entrega debe registrarse como preparación y pruebas locales, no como API
actualizada en Render. Actualizar el contexto maestro y el seguimiento al confirmar
el commit publicado, despliegue `live`, migraciones y archivos conservados.
