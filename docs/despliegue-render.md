# UniFundMe — despliegue gratuito de prueba en Render

Preparación inicial: 26/11/2026, base `d4184e59f2572df2df07c58b000bd749a0f43618`.
Actualización del 07/12/2026: base `ad5297d29c63b26ca762b78b4ecc2635ae2770c1`.
Actualización preparada el 10/12/2026: base `576b93109d131d9313c752fca038c93b161d5208`.
Repositorio independiente: `Didier626/unifundme-render`, rama `main`.
El estado y las verificaciones originales de esta guía describen la preparación
inicial; consulta [el informe de actualización del 10 de diciembre](actualizacion-api-20261210.md)
para el estado de la revisión actual. El informe del 7 de diciembre se conserva como antecedente.

## Alcance y estado

Se exportó el código web comprometido en esa referencia, sin copiar su historial Git.
Se añadieron archivos de despliegue y documentación. El código de aplicación
exportado conserva sus bytes originales; el repositorio compartido y el trabajo
móvil del #28 permanecen separados. Se excluyeron cargas antiguas, archivos de
entorno, parches sobrantes y semillas SQL históricas. Las pruebas fuente se
conservan; no son datos de ejecución ni se ejecutan al desplegar.
La aplicación web y la API comparten un servicio Docker; el móvil usa
`https://DOMINIO-REAL.onrender.com/api/v1`.

Estado: IMPLEMENTADO como configuración revisable. PROBADO: compilación React con
Node 24, instalación de dependencias PHP desde el lockfile, validación del
Blueprint con el esquema oficial de Render, sintaxis PHP/shell y bootstrap del
administrador con base temporal. También pasaron las tres pruebas HTTP del #28
contra el backend de esta base, usando la implementación móvil del #28.
PENDIENTE: construcción de la imagen Docker, migraciones en PostgreSQL real,
creación de recursos en Render, correo SMTP y recorrido web/móvil contra la URL.
El entorno de preparación no dispone de Docker; no se afirma una prueba de imagen.

## Recursos definidos

`render.yaml` solicita explícitamente dos recursos **Free** en la misma región:

- `unifundme-api-pruebas`: web Docker, raíz `web/`, salud `/up`.
- `unifundme-db-pruebas`: PostgreSQL. Su conexión interna se inyecta como `DB_URL`,
  que es el nombre usado por `web/config/database.php`.

No se solicita un worker, cron externo ni disco de pago. Supervisor mantiene
PHP-FPM, Nginx, Reverb, un worker de colas y el scheduler dentro del contenedor.
Las colas procesadas son `password-recovery`, `email-verification`, `activity-mail`
y `default`. Esto funciona mientras el servicio está despierto; el plan gratuito
no ofrece ejecución continua de tareas cuando la instancia está suspendida.

El frontend se compila con las variables públicas de Reverb y usa el host de la
página para WebSocket seguro. El backend envía eventos al Reverb interno por
loopback. La clave pública de aplicación no es su secreto de firma.
Nginx escucha en `PORT`, termina el enrutamiento PHP y conserva HTTPS público en
PHP detrás de Render. El acceso normal no registra query strings, que pueden
contener firmas o tokens de recuperación. Las rutas KYC públicas quedan bloqueadas.

## Límites aceptados del plan gratuito

- El servicio se suspende tras 15 minutos sin tráfico y puede tardar alrededor
  de un minuto en arrancar de nuevo. Antes de probar el móvil, abrir `/up` hasta
  obtener respuesta correcta; el cliente móvil tiene un timeout de 15 segundos.
- PostgreSQL gratuito caduca a los 30 días. No es un despliegue permanente de
  producción y requiere conservar respaldo externo si se desea mantener los datos.
- Los archivos guardados en disco local se pierden al reiniciar, suspender o
  desplegar. Esto afecta imágenes, documentos y KYC: PostgreSQL guarda referencias,
  pero no conserva sus bytes. Para persistencia de archivos se necesita adaptar
  almacenamiento externo o usar un servicio con disco persistente.
- No se promete ejecutar cierres ni notificaciones puntualmente durante el sueño.
  Al estar activo, el scheduler ejecuta los comandos programados del proyecto.
- El presupuesto de memoria/CPU es reducido. La configuración limita PHP-FPM a un
  proceso y las colas a un worker; no es una validación de carga de producción.
- Se registran operaciones reales en la base, pero los aportes del proyecto
  siguen usando **saldo simulado**. El despliegue no incorpora una pasarela bancaria.

## Correo para cuentas reales

La cuenta de Render sirve para alojar el servicio; no proporciona automáticamente
un servidor de correo para Laravel. La verificación y recuperación de contraseña
necesitan un proveedor transaccional y un remitente verificado.

El Blueprint está preparado para SMTP de Brevo en el puerto 2525. Su plan puede
usarse para pruebas dentro de sus límites y tras la activación del remitente.
Render Free bloquea los puertos 25, 465 y 587; un proveedor en 2525 debe comprobarse
con una entrega real. No usar `MAIL_MAILER=log` como sustituto de correo entregado.

1. Crear la cuenta del proveedor y completar su validación.
2. Verificar el remitente e identificar las credenciales **SMTP**, no la contraseña
   de Gmail ni una clave HTTP API.
3. Introducir los valores exclusivamente en el panel de Render:
   `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS`.
4. Confirmar la llegada de un enlace de verificación y de recuperación de contraseña.

Si el proveedor no acepta la cuenta/remitente o no funciona en 2525, resolver ese
requisito antes de considerar operativo el registro con verificación.
No se desactiva el requisito de correo verificado para donar.

## Claves y cuenta administradora inicial

El Blueprint pide `APP_KEY` y las credenciales del primer superadministrador.
La clave Laravel se genera una sola vez y se conserva en los siguientes despliegues.
En PowerShell, este bloque coloca una clave válida en el portapapeles sin guardarla
en el repositorio ni imprimirla:

```powershell
$bytesClaveLaravel = New-Object byte[] 32
$generadorClaveLaravel = [Security.Cryptography.RandomNumberGenerator]::Create()
try {
    $generadorClaveLaravel.GetBytes($bytesClaveLaravel)
    Set-Clipboard -Value ('base64:' + [Convert]::ToBase64String($bytesClaveLaravel))
} finally {
    $generadorClaveLaravel.Dispose()
}
```

Pegar el contenido como `APP_KEY` en Render. `REVERB_APP_SECRET` se genera allí
automáticamente; ninguna credencial privada es un argumento de compilación Docker.

Configurar `BOOTSTRAP_ADMIN_EMAIL` y `BOOTSTRAP_ADMIN_PASSWORD` (12 caracteres o
más, con mayúscula y número). El bootstrap crea esa cuenta solo si no existe:
no cambia su contraseña en reinicios y rechaza convertir una cuenta normal existente
en superadministrador. No imprime contraseña ni valores de configuración.
La cuenta administradora inicial queda verificada para completar la configuración;
los donantes y emprendedores nuevos conservan la verificación normal por correo.

Después del primer acceso correcto, **eliminar ambas variables BOOTSTRAP_ADMIN**
del panel. La cuenta permanece en PostgreSQL. No eliminar ni regenerar `APP_KEY`.

## Publicación y alta del Blueprint

1. Preparar la carpeta independiente con `Preparar-UniFundMe-Render-Personal.ps1`.
   El script contiene el código y comprueba su integridad; no requiere PHP, Node
   ni Docker locales, no modifica el proyecto original y no ejecuta Git.
2. Publicar esta carpeta únicamente en `Didier626/unifundme-render`, rama `main`.
   No copiar la carpeta `.git` del proyecto compartido ni archivos de entorno.
3. En Render elegir **New > Blueprint**, autorizar acceso al repositorio privado
   `Didier626/unifundme-render`, seleccionar `main` y el archivo `render.yaml`.
4. Comprobar en la pantalla de revisión que ambos recursos son **Free** y no se
   aplicarán cambios a un servicio previo que deba conservarse.
5. Completar los secretos solicitados y aplicar el Blueprint. El primer despliegue
   realiza migraciones y siembra únicamente roles y categorías; no crea campañas,
   aportes, recompensas ni usuarios demo. El administrador es la cuenta indicada.
6. Esperar al estado Live. Ante un error, revisar logs antes de volver a desplegar;
   no ejecutar `migrate:fresh`, resets ni cambios destructivos sobre PostgreSQL.
7. Abrir la URL asignada y `/up`. Probar `GET /api/v1/categories` y verificar que
   aparece la web compilada, no el servidor de Vite.
8. Entrar con la cuenta administradora, retirar los secretos de bootstrap y
   completar un registro con correo entregado.

Los despliegues automáticos están desactivados para este entorno. Publicar en
GitHub no crea por sí solo recursos en Render: el alta del Blueprint se realiza
después. No se han creado servicios ni realizado commits o pushes desde la
preparación.

## Incorporar cambios futuros del compañero

Este repositorio es una copia independiente y **no se sincroniza automáticamente**.
Antes de renovarla: actualizar `Develop` en el proyecto compartido preservando
los cambios móviles, revisar el nuevo commit y comparar su `web/` con la copia de
despliegue. Conservar `web/Dockerfile`, `web/.dockerignore`, `web/deploy/render/`
y los archivos de configuración de la raíz. Revisar migraciones, dependencias y
contrato de API, validar y publicar solo el resultado en este repositorio personal;
desplegar manualmente en Render. No intercambiar remotos entre ambas carpetas.
Actualizar `docs/source-version.json` al adoptar una nueva base revisada.
El preparador inicial rechaza una carpeta existente: no sirve para sobreescribir
una instalación que ya tenga cambios.

## Probar el móvil contra la URL asignada

Desde `movil/`, sustituir el dominio por el que Render realmente asigne:

```powershell
flutter run --dart-define=APP_ENV=production --dart-define=API_BASE_URL=https://DOMINIO-REAL.onrender.com/api/v1
```

No necesita servidor Laravel local ni `adb reverse`; el teléfono sí necesita
Internet. Primero abrir `/up` para esperar al arranque del plan gratuito.

Crear las cuentas y campañas mediante los flujos normales. El emprendedor deberá
completar los requisitos de perfil/KYC/publicación y el administrador aprobar lo
que corresponda. El donante crea su perfil, recarga saldo simulado y registra un
aporte. Verificar PDF, recompensa, novedades, hitos y aislamiento al cambiar de
cuenta. No ejecutar las fixtures de `integration_test/` contra esta base.

## Fuentes de infraestructura consultadas

- https://render.com/docs/deploy-php-laravel-docker
- https://render.com/docs/docker
- https://render.com/docs/blueprint-spec
- https://render.com/docs/free
- https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP

Tras observar el despliegue y el recorrido real, actualizar este estado y el
seguimiento del #28. La configuración preparada no equivale a un despliegue validado.
