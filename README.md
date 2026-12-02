# NR Sistema de Gestión

Sistema local de ventas, stock, compras, clientes, cobranzas y facturación electrónica. La aplicación usa NestJS, Prisma y SQLite en el backend, y React con Vite para la interfaz.

## Desarrollo

Con Node.js 24.15 o posterior de la rama 24:

```powershell
npm run setup
npm run dev
```

La interfaz está en `http://127.0.0.1:8082` y la API en `http://127.0.0.1:3003`. La base de desarrollo es `backend/prisma/core.db`; los respaldos están en `backend/backups`. La primera inicialización prepara la configuración y los medios de pago. Las muestras de prueba se usan sobre bases temporales.

Para ejecutar la versión compilada:

```powershell
npm run build
npm start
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

Los documentos fiscales y sus intentos se incluyen en los respaldos de la base. Las credenciales se guardan protegidas con DPAPI para el usuario de Windows que las cargó. Si se traslada la instalación a otro equipo o usuario, hay que volver a configurarlas. Conservá una copia de las credenciales en un lugar protegido.

La numeración se verifica contra ARCA antes de cada emisión. Si una restauración deja la base atrasada respecto de ARCA, recuperá un respaldo que incluya los últimos comprobantes y verificá los intentos pendientes antes de continuar.

Fuentes oficiales: [comprobantes de monotributo](https://www.arca.gob.ar/facturacion/monotributo/comprobantes.asp), [acceso y certificados](https://www.afip.gob.ar/ws/documentacion/wsaa.asp), [manual WSFEv1](https://www.afip.gob.ar/fe/ayuda/documentos/wsfev1-RG-4291.pdf) y [especificación del QR](https://www.afip.gob.ar/fe/qr/documentos/QRespecificaciones.pdf).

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
