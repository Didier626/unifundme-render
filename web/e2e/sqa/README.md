# Muestra SQA de UniFundMe

La muestra añade dos casos por clasificación. Un caso puede tener varias
clasificaciones secundarias. El identificador SQA indica su objetivo principal.

| Clasificación | Casos | Implementación |
| --- | --- | --- |
| Unidad | SQA-UNI-01 y 02 | tests/Unit/SqaRulesTest.php, PHPUnit |
| Aceptación | SQA-ACE-01 y 02 | muestra.spec.ts, catálogo público y retorno después del acceso |
| Integración | SQA-INT-01 y 02 | muestra.spec.ts, aporte persistido y autorización administrativa |
| Funcionales | SQA-FUN-01 y 02 | muestra.spec.ts, acceso rechazado y acceso del donador |
| Rendimiento | SQA-REN-01 y 02 | carga.spec.ts, 20 lecturas secuenciales por recurso |
| Estrés | SQA-EST-01 y 02 | carga.spec.ts, escalada de 1/5/10/20 solicitudes y ráfaga de 20 |
| Regresión | SQA-REG-01 y 02 | muestra.spec.ts, correo duplicado y aporte inválido sin cambios |
| Usabilidad | SQA-USA-01 y 02 | muestra.spec.ts, teclado/etiquetas y formulario a 390 px |

Los dos casos de usabilidad aportan comprobaciones de interacción y presentación.
La evaluación con participantes, comprensión de los mensajes y satisfacción queda
pendiente de aplicar el protocolo del plan SQA.

## Ejecución desde web

Preparar las dependencias del proyecto, Chromium y la compilación. Recompilar al
cambiar la interfaz. Después:

```powershell
php vendor/bin/phpunit tests/Unit/SqaRulesTest.php
node e2e/run.mjs --config=e2e/sqa/playwright.config.ts
```

El segundo comando ejecuta los 14 casos Playwright de la muestra. Para mostrar solo
los casos de aceptación con navegador visible:

```powershell
node e2e/run.mjs --config=e2e/sqa/playwright.config.ts --grep SQA-ACE --headed
```

Las mediciones de carga se ejecutan contra el servidor Laravel local y SQLite
temporal del ejecutor. El límite de dos segundos para p95 es una referencia
exploratoria local. El servidor PHP de desarrollo atiende con un único proceso.
Estos ensayos observan colas y recuperación hasta 20 solicitudes simultáneas.
La capacidad del despliegue y el punto de ruptura requieren otro entorno.

Los reportes de esta muestra se escriben en
output/evidencias/sqa-2026-12-08. Una repetición reemplaza los reportes de esa
carpeta. Copiarla antes de repetir si se desea conservar el corte anterior.
La configuración normal de web/playwright.config.ts conserva su salida habitual.

## Regresión seleccionada de las funciones modificadas

```powershell
node e2e/run.mjs --config=e2e/sqa/regresion.config.ts campaign-saving.spec.ts campaign-donor-chat.spec.ts email-verification-policy.spec.ts
php vendor/bin/phpunit tests/Feature/EmailVerificationTest.php
```

El 8 de diciembre se ejecutaron 26 casos de esta selección Playwright y 11 de
correo en PHPUnit. El fallo conocido del contacto administrativo se conserva
en el resultado de regresión.

Para abrir los reportes desde web:

```powershell
npx.cmd playwright show-report ../output/evidencias/sqa-2026-12-08/reporte-muestra
npx.cmd playwright show-report ../output/evidencias/sqa-2026-12-08/reporte-regresion
```
