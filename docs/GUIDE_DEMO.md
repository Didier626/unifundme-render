# Datos de demostración para el manual

Desde web, ejecuta el comando con el correo de una cuenta activa de emprendedor que tenga correo e identidad verificados.

```powershell
php artisan campaigns:prepare-guide-demo correo-del-emprendedor@example.com
```

El comando imprime los enlaces de dos campañas publicadas cuyos títulos empiezan por DEMO. Crea esos registros bajo la cuenta indicada y permite encontrarlos en Mis campañas y Explorar. Su ejecución es explícita y está separada del seeder de catálogos usado durante el despliegue. No crea usuarios ni modifica credenciales.

Cada campaña tiene una meta, dos partidas de presupuesto y un video. La campaña Laboratorio tiene dos hitos, un respaldo PDF sintético aprobado y publicado, una evidencia de hito y una novedad pública. Ambas comparten categoría para poder consultar recomendaciones y compararlas. La recaudación inicial es cero.

Al repetir el comando se reutilizan los registros y se conservan sus ediciones. El archivo PDF se repone si falta. Para mostrar otra vez las historias después de 24 horas, renueva la fecha de la novedad de demostración con la opción correspondiente.

```powershell
php artisan campaigns:prepare-guide-demo correo-del-emprendedor@example.com --refresh-story
```

## Capturas y comprobaciones

| Sección del manual | Recorrido y resultado esperado |
| --- | --- |
| 3.2.1 | Abre Laboratorio y desplázate al final. También te puede interesar incluye Biblioteca. |
| 3.2.2 | En la portada de Laboratorio, pulsa Ver pitch. Comprueba la reproducción y vuelve con Ocultar pitch. |
| 3.3.1 | Abre DonaTok. Los dos proyectos DEMO tienen un reproductor. |
| 3.3.2 | Abre Explorar, localiza Novedades y pulsa la imagen circular de Laboratorio. Debe aparecer Avance para el manual. |
| 3.6.2 | En Laboratorio → Transparencia y fondos → Evidencias, abre respaldo-demostracion.pdf como visitante. |
| 3.7.1 | En Hitos y avances, consulta Preparación del espacio, Adquisición de materiales y la novedad. La evidencia del hito abre el mismo PDF público. |
| Comparación | Busca DEMO en Explorar, selecciona los dos proyectos y compara sus metas y presupuestos. |

Los importes y respaldos son sintéticos. El video es Big Buck Bunny, de Blender Foundation, usado como contenido público de prueba. Atribución © 2008 Blender Foundation / www.bigbuckbunny.org. Licencia CC BY 3.0. El crédito y la fuente también figuran en la descripción de ambas campañas.

- Video oficial https://www.youtube.com/watch?v=YE7VzlLtp-4
- Fuente y licencia https://peach.blender.org/about/

El video requiere acceso a YouTube y su disponibilidad depende del proveedor. Las pruebas de navegador aisladas comprueban los accesos y la URL del reproductor con las conexiones externas bloqueadas. La reproducción real se comprueba por separado con conexión a Internet.

## Verificación automática

```powershell
php artisan test --filter=GuideDemoTest
npm run test:e2e -- guide-demo.spec.ts
```

Para comprobar también la reproducción real con acceso a YouTube, ejecuta la prueba con esta opción temporal de PowerShell.

```powershell
$env:UFM_GUIDE_LIVE_VIDEO="1"
try { npm run test:e2e -- guide-demo.spec.ts }
finally { Remove-Item Env:UFM_GUIDE_LIVE_VIDEO }
```

La variante conectada comprueba que el tiempo del video avance dentro del reproductor de YouTube. Puede fallar si el proveedor rechaza la reproducción o la red bloquea sus recursos.

Las pruebas PHP cubren las consultas públicas, la descarga del PDF, la repetición sin duplicados y la renovación de historias. Playwright recorre las pantallas públicas con una base y archivos de prueba aislados.

## Resultado de la revisión del issue 4.90

Se comprobaron cuatro pruebas PHP con 39 aserciones y el recorrido de navegador completo. La variante conectada verificó que el video avanzara tanto en la ficha como en DonaTok. También se comprobó en la base local la aparición de la historia y la descarga pública del PDF con respuesta 200 y tipo application/pdf. La reproducción depende de la disponibilidad de YouTube en cada sesión.
