# Sistema del nuevo cliente: base independiente y facturación ARCA

Fecha: 30 de noviembre de 2026.

Estado: diseño aprobado e implementado en la copia local de NR Sistema de Gestión. La validación con credenciales del titular se realiza en homologación.

## Decisiones confirmadas

- Repositorio de destino: `https://github.com/Nuriaa05/nrsistemadegestion`.
- Vape Society sirve como base de código para el sistema de otro cliente.
- El emisor será monotributista.
- La factura se iniciará desde un botón «Facturar» en la venta, con revisión de datos antes de emitir.
- Las modificaciones se realizarán en el repositorio del nuevo cliente.

## Base independiente

Copiar el código fuente actual de Vape Society, sus migraciones, recursos necesarios y pruebas, manteniendo su estructura NestJS, Prisma, SQLite, React y Vite. Conservar las funciones comerciales existentes para adaptarlas a partir de una base conocida. El repositorio de destino tendrá su propio historial y su propio remoto; no se modificará el repositorio de origen.

La transferencia excluirá bases SQLite, respaldos, archivos de entorno con credenciales, dependencias instaladas, builds, instaladores generados y manuales del cliente anterior. Los datos sintéticos necesarios para las pruebas solo podrán utilizarse en bases temporales de prueba.

Usar «NR Sistema de Gestión» como nombre de trabajo tomado del repositorio. Separar la identidad técnica del programa: nombres de paquetes, identificador del instalador, ejecutable, accesos directos, exclusión de instancias, carpeta de datos, respaldos y puertos. En Windows, la carpeta de datos predeterminada será `%LOCALAPPDATA%\NRSistemaDeGestion`; el instalador tendrá un identificador propio. Los puertos de desarrollo serán 3003 para la API y 8082 para la interfaz; la instalación usará 43121. Si un puerto está ocupado, informar el conflicto sin conectarse a otra aplicación.

La base de desarrollo será `backend/prisma/core.db` dentro de este repositorio y los respaldos estarán en `backend/backups`. Inicializar únicamente configuración genérica y datos estructurales necesarios; el catálogo, las ventas y los clientes comenzarán vacíos. La identidad fiscal se cargará con los datos del nuevo cliente. La adaptación comercial posterior se limitará a las necesidades que el usuario indique.

## Enfoque de integración

Se propone conexión directa del backend con los servicios oficiales WSAA y WSFEv1. WSAA resuelve autenticación mediante certificado; WSFEv1 permite solicitar autorización y consultar comprobantes. La alternativa es un proveedor intermediario, que añadiría un servicio externo y sus condiciones comerciales. Para este sistema local, se recomienda la integración directa.

La primera versión cubrirá ventas de bienes en pesos, un CUIT emisor y un punto de venta por ambiente. Incluirá factura C y nota de crédito C por anulación total, asociada a la factura original. Las exportaciones, otros tipos de factura, notas de débito, créditos parciales y CAEA requieren un alcance posterior. Los flujos de devolución parcial de ventas facturadas deberán mostrar expresamente esta limitación y no presentar una devolución financiera como una corrección fiscal ya realizada.

Agregar un módulo de facturación dentro del backend existente, con responsabilidades concretas para credenciales/autenticación, comunicación con ARCA, persistencia y emisión de documentos. Las ventas seguirán siendo responsables de sus importes, cobros, stock y estado comercial. Las llamadas externas se realizarán fuera de las transacciones SQLite.

Solo se añadirán dependencias que resuelvan las necesidades concretas de firma CMS, procesamiento XML o generación QR; no se incorporará una plataforma adicional ni un servicio Windows.

## Configuración y credenciales

Agregar «Facturación electrónica» en Configuración con ambiente, CUIT, nombre legal, domicilio fiscal, condición de monotributista, inscripción en Ingresos Brutos o condición de exento, fecha de inicio de actividades y punto de venta. Incluir carga de certificado y clave privada, verificación de correspondencia entre ellos y comprobación de acceso al servicio y punto de venta.

La configuración inicial estará desactivada y utilizará homologación. El cambio a producción será una acción explícita del operador con credenciales y punto de venta correspondientes. Los ambientes tendrán configuraciones y documentos separados.

La clave privada y los tickets de autenticación serán material local de la instalación, con acceso restringido. No se devolverán en consultas ni se registrarán en logs ni se incluirán en exportaciones o en el repositorio. Restaurar una base en otra computadora requerirá volver a configurar las credenciales locales. Reutilizar el ticket WSAA hasta su vencimiento y renovar de forma coordinada cuando corresponda.

## Flujo de emisión

1. Desde una venta confirmada, pulsar «Facturar».
2. Mostrar emisor, ambiente, punto de venta, fecha fiscal, detalle de productos, descuentos, recargos y total persistidos en la venta. Solicitar los datos fiscales del receptor, incluido su tipo y número de documento cuando corresponda, nombre o razón social, domicilio y condición frente al IVA.
3. Validar los campos del receptor y su compatibilidad con factura C. La documentación publicada de WSFEv1 v4.8 contempla la obligatoriedad de la condición frente al IVA del receptor desde el 1 de diciembre de 2026; el sistema la pedirá desde el inicio.
4. Al confirmar «Emitir factura C», guardar la solicitud y su identificador de operación antes de contactar a ARCA. El backend calculará los importes desde la venta; el navegador no podrá reemplazar el total. Dinero recibido, vuelto, cuotas cobradas y comisiones de tarjetas no alterarán por sí mismos el importe facturado.
5. Obtener el número que corresponde a la serie fiscal y solicitar autorización. Guardar el resultado, CAE, vencimiento, fecha, número y mensajes de ARCA.
6. Mostrar la factura autorizada y ofrecer impresión. Una falla al imprimir no generará otra factura: se reimprimirá la existente.

La fecha fiscal será visible y quedará fijada al enviar. La fecha comercial de una venta antigua no se copiará silenciosamente como fecha fiscal. Los cambios permitidos se validarán según las reglas del servicio.

Una venta tendrá como máximo una factura autorizada por ambiente. La numeración fiscal será independiente del número del comprobante interno. No habrá facturación masiva de ventas históricas ni emisión automática al registrar una venta.

## Persistencia y recuperación

Guardar documentos fiscales vinculados a la venta y, para una nota de crédito, a la factura de origen. Cada documento conservará una copia inmutable de los datos del emisor, receptor, detalle e importes utilizados, además de su ambiente, CUIT, punto de venta, tipo, número, autorización e intentos. Una modificación posterior de productos, clientes o configuración no cambiará una factura emitida.

Los estados visibles serán «Borrador», «Emitiendo», «Pendiente de verificación», «Rechazada» y «Autorizada». Una factura rechazada mostrará los motivos y permitirá corregir datos sin perder el historial de intentos. Una solicitud de resultado desconocido no permitirá cambiar datos ni emitir otra factura de la misma venta hasta resolverla.

La protección contra duplicados se implementará en el backend y en la base: identificadores de operación, restricciones únicas para documentos autorizados y coordinación de solicitudes por ambiente, CUIT y punto de venta. Una doble pulsación, dos pestañas o un reinicio deberán recuperar la operación existente.

Si hay timeout, caída del proceso o una respuesta inválida después de enviar, consultar el comprobante mediante WSFEv1 antes de reintentar. Comparar los datos recuperables con la solicitud registrada. Si ARCA tiene un documento distinto para ese número, bloquear la emisión y mostrar el conflicto; no adoptar automáticamente un comprobante ajeno. Mientras exista un resultado desconocido, resolverlo antes de avanzar con su serie. Usar un punto de venta dedicado a esta instalación evita que otro sistema compita por la misma numeración.

Una falla de conexión conservará la venta comercial y mostrará la situación fiscal pendiente. Solo los documentos autorizados podrán imprimirse con presentación de factura fiscal. Los documentos de homologación tendrán una leyenda visible de prueba.

## Anulaciones e impresión

Una venta sin factura autorizada conservará su anulación comercial actual, siempre que no tenga una solicitud fiscal con resultado desconocido. Una venta facturada utilizará un flujo explícito de nota de crédito C total vinculada a la factura. Autorizar la nota antes de completar la anulación comercial; si la autorización se obtiene y luego falla la actualización local, conservar la operación para completarla sin emitir otra nota.

La nota fiscal no duplicará automáticamente devoluciones de dinero o movimientos de stock. La finalización comercial reutilizará las reglas existentes y se aplicará una sola vez. Una factura ya emitida conservará sus datos y su relación con la nota de crédito.

La vista fiscal se generará con los datos guardados del documento e incluirá identificación del emisor y receptor, letra y tipo, punto de venta y número, fecha, detalle, importes, CAE, vencimiento y QR. Se podrá imprimir con el diálogo del sistema y guardar como PDF mediante ese mismo diálogo. Los recibos de cobros seguirán representando cobros y no se convertirán en nuevas facturas.

## Respaldos y compatibilidad

Incluir documentos e intentos fiscales en respaldos y en la validación del importador. Rechazar respaldos que cambien o eliminen comprobantes autorizados actualmente conocidos, mezclen identidades fiscales incompatibles o dejen operaciones de resultado desconocido sin su información de recuperación. No reemplazar las credenciales locales durante una importación comercial.

Después de restaurar, comprobar el estado de las series contra ARCA antes de habilitar nuevas emisiones. Si la información local es anterior a documentos autorizados por ARCA, mostrar la diferencia y requerir conciliación; consultar el último número no reconstruye los detalles comerciales perdidos. Nunca retroceder la numeración fiscal por restaurar un contador local.

## Validación y aceptación

Probar con bases temporales y transporte ARCA simulado: emisión aceptada/rechazada, datos fiscales inválidos, importes, doble envío y concurrencia, timeout con autorización remota, reinicio entre envío y guardado, reimpresión, nota de crédito y recuperación de anulación, cambio de ambiente y restauración de respaldos.

Verificar en la interfaz Configuración, revisión previa, estados, mensajes, bloqueo de duplicados y presentación impresa. Comprobar que las rutas de instalación, datos, respaldos y puertos sean independientes de Vape Society. No usar bases de trabajo para pruebas ni emitir comprobantes productivos durante el desarrollo.

Al finalizar la implementación ejecutar `npm run typecheck`, `npm run lint`, `npm test` y `npm run build`, junto con las verificaciones del runtime Windows que correspondan a su nueva identidad. Las pruebas reales de homologación requerirán certificado y acceso habilitados por el titular; las de producción se realizarán cuando el cliente configure y utilice expresamente ese ambiente.

Para habilitar la emisión deberán cargarse los datos fiscales del cliente, un punto de venta para Web Services y las credenciales del ambiente elegido. Estos datos se configurarán localmente; no hace falta compartir la clave fiscal en el chat.

## Fuentes oficiales consultadas

- [Comprobantes para monotributistas](https://www.arca.gob.ar/facturacion/monotributo/comprobantes.asp).
- [Autenticación WSAA y certificados](https://www.afip.gob.ar/ws/documentacion/wsaa.asp).
- [Manual WSFEv1 v4.8, revisión del 1 de diciembre de 2026](https://www.afip.gob.ar/fe/ayuda/documentos/wsfev1-RG-4291.pdf).
- [Requisitos de acceso a los servicios de factura electrónica](https://www.afip.gob.ar/fe/documentos/AccionesarealizarparaconsumirunWebservicedeFacturaElectr.pdf).
- [Especificación del QR](https://www.afip.gob.ar/fe/qr/documentos/QRespecificaciones.pdf).
