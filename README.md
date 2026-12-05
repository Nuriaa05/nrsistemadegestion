# NR Sistema de Gestión

Sistema local de ventas, stock, compras, clientes, cobranzas y facturación electrónica. La aplicación usa NestJS, Prisma y SQLite en el backend, y React con Vite para la interfaz.

## Desarrollo

Con Node.js 24.15 o posterior de la rama 24:

```powershell
npm run setup
npm run dev
```

La interfaz está en `http://127.0.0.1:8082` y la API en `http://127.0.0.1:3003`. La base de desarrollo es `backend/prisma/core.db`; los respaldos están en `backend/backups`. La primera inicialización prepara la configuración y los medios de pago. Las muestras de prueba se usan sobre bases temporales.

La operatoria mayorista está desactivada de forma predeterminada. Para reactivarla, configurá `NR_WHOLESALE_ENABLED=true` en el entorno del backend y reinicialo. Las listas y asignaciones quedan guardadas.

Para ejecutar la versión compilada en esta computadora:

```powershell
npm run build
npm run start:local
```

## Facturación electrónica ARCA

1. Abrí **Configuración → Facturación** y elegí **Homologación** para probar el circuito. El titular del CUIT obtiene el certificado de prueba mediante WSASS y lo asocia a WSFE. Para producción se tramita un certificado de ese ambiente y se asocia el servicio mediante el Administrador de Relaciones.
2. Cargá los datos legales del emisor, el punto de venta de Web Services, el certificado en formato PEM y su clave privada RSA. Guardá y usá **Probar conexión guardada**. El punto de venta tiene que estar habilitado para CAE y dedicado a esta instalación.
3. En **Ventas**, abrí el menú de una venta y elegí **Facturar**. Revisá los datos del receptor, los productos, los importes y la fecha fiscal. Al confirmar, el sistema solicita una factura C.
4. Una autorización permite ver e imprimir el comprobante con CAE y QR. En el diálogo de Windows también se puede guardar como PDF. Los comprobantes de homologación están identificados como pruebas.
5. Si la emisión queda pendiente, volvé al comprobante y pulsá **Verificar con ARCA**. Si el servicio ya lo autorizó, se recupera el CAE. Cuando ARCA confirma que la serie sigue en el número anterior, la operación recupera la misma solicitud y numeración.
6. Para una anulación total, abrí la venta facturada y emití la **nota de crédito C**. Después de su autorización, se aplica la anulación comercial. Si la nota quedó autorizada pero la venta todavía figura confirmada, usá **Completar anulación**.
7. Usá **Producción** solo al tener listo el circuito de pruebas y los datos, el punto de venta y las credenciales de ese ambiente.

Para completar los datos del receptor desde el padrón, elegí **CUIT** como tipo de documento en **Facturar**, ingresá el número y pulsá **Buscar en ARCA**. Revisá el nombre, el domicilio y la condición frente al IVA antes de emitir. La consulta requiere autorizar el certificado del ambiente para el servicio **Consulta a Padrón Constancia de Inscripción** (`ws_sr_constancia_inscripcion`). En Producción se autoriza desde el Administrador de Relaciones y en Homologación desde WSASS. [Catálogo de servicios de ARCA](https://www.arca.gob.ar/ws/documentacion/catalogo.asp)

Los documentos fiscales y sus intentos se incluyen en los respaldos de la base. En modo local, las credenciales se guardan protegidas con DPAPI para el usuario de Windows que las cargó. Si se traslada la instalación local a otro equipo o usuario, hay que volver a configurarlas. Conservá una copia de las credenciales en un lugar protegido.

La numeración se verifica contra ARCA antes de cada emisión. Si una restauración deja la base atrasada respecto de ARCA, recuperá un respaldo que incluya los últimos comprobantes y verificá los intentos pendientes antes de continuar.

Fuentes oficiales: [comprobantes de monotributo](https://www.arca.gob.ar/facturacion/monotributo/comprobantes.asp), [acceso y certificados](https://www.afip.gob.ar/ws/documentacion/wsaa.asp), [manual WSFEv1](https://www.afip.gob.ar/fe/ayuda/documentos/wsfev1-RG-4291.pdf) y [especificación del QR](https://www.afip.gob.ar/fe/qr/documentos/QRespecificaciones.pdf).

## Acceso online

En el servidor, serví el frontend y la API bajo el mismo dominio HTTPS. `npm start` exige el modo `online` y sus credenciales antes de abrir el puerto. Si falta la configuración, el proceso termina. Los comandos `dev` y `start:local` están reservados a localhost. El arranque local de Windows usa DPAPI. El modo online está pensado para una instancia y una cuenta. Reiniciar el backend cierra las sesiones.

Desde el checkout de desarrollo, `npm run online:secrets` genera una contraseña aleatoria, su hash y la clave independiente para el cifrado fiscal. Ejecutalo en una terminal privada. Entregá la contraseña al usuario y configurá el hash y la clave como secretos del servidor. Guardá la clave fiscal por separado del archivo cifrado.

Variables para el backend:

```dotenv
NR_DEPLOYMENT_MODE=online
NR_AUTH_USERNAME=operador
NR_AUTH_PASSWORD_HASH=<hash generado>
NR_FISCAL_ENCRYPTION_KEY=<clave generada>
FRONTEND_ORIGIN=https://gestion.ejemplo.com
HOST=127.0.0.1
PORT=3003
DATABASE_URL=file:/var/lib/nr/core.db
BACKUP_DIR=/var/lib/nr/backups
FRONTEND_DIST_DIR=../frontend/dist
```

Usá rutas de datos persistentes y ajustalas al sistema operativo. En un VPS con proxy HTTPS en el mismo equipo, el proxy debe conservar el encabezado `Host` del dominio y enviar el tráfico a `127.0.0.1:3003`. Configuralo para que sobrescriba `X-NR-Client-IP` con la IP de la conexión entrante, por ejemplo con `proxy_set_header X-NR-Client-IP $remote_addr;` en Nginx. NR usa esa IP para limitar intentos de ingreso por cliente. Reenviá también las páginas y sus recursos a NR. El backend sirve el directorio de `FRONTEND_DIST_DIR` con la política de seguridad del navegador. El proxy debe conservar ese encabezado y las políticas específicas de los comprobantes. Con el frontend y el backend compilados y las migraciones aplicadas a la SQLite del servidor, ejecutá `npm start` desde la raíz o desde **backend** con estas variables. Para el monitoreo sin sesión, usá `/health`.

En el modo online, cargá el certificado y la clave privada desde **Configuración → Facturación**. El archivo `.nr-fiscal/credentials.enc` queda junto a la carpeta de respaldos y usa AES-256-GCM. Para restaurarlo necesitás conservar la clave de cifrado original. Los respaldos SQLite contienen los comprobantes y los intentos, y las credenciales fiscales se trasladan por separado.

Para conservar la importación de respaldos de hasta 50 MiB, configurá el proxy con ese límite o uno mayor para `/api/backups/import/validate`.

En **Configuración → Exportar datos**, el historial muestra la cuenta, la sección, la fecha y hora y la cantidad de registros de cada solicitud de exportación. Se guarda en SQLite y se conserva al importar un respaldo desde la aplicación. En modo local, las entradas figuran como «Uso local».

Para abrir clientes o productos en Excel, la descarga **Excel** conserva como texto los teléfonos, los códigos y sus ceros iniciales. Si necesitás importar un CSV en una planilla, elegí UTF-8, punto y coma como separador y texto para las columnas de códigos, teléfonos y documentos.

## Demo en Vercel

La demo ejecuta la interfaz con datos ficticios guardados en cada navegador. Se ingresa con `demo` y `DemoNR2026`. El botón **Reiniciar demo** restaura los datos de muestra. Los comprobantes son simulados y llevan la leyenda **Sin validez fiscal**.

Desde `frontend`, ejecutá `npm run build:demo` y `npm run preview:demo` para probarla. Al configurar Vercel con `frontend` como directorio raíz, `vercel.json` selecciona esta compilación y bloquea las conexiones de la aplicación a servicios externos. El despliegue solo necesita los archivos de `dist-demo`.

## Windows

Para preparar un instalador, ejecutar `npm run build:installer` con Inno Setup disponible. El programa instalado usa el puerto local 43121. La base, los respaldos y las credenciales están bajo `%LOCALAPPDATA%\NRSistemaDeGestion`.

## Verificación

```powershell
npm run typecheck
npm run lint
npm test
npm run build
npm run test:installer
```
