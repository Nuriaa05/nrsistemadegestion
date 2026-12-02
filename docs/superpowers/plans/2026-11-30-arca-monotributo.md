# Implementación de facturación electrónica ARCA

1. Copiar exclusivamente archivos fuente y pruebas del checkout base. Separar marca, instalador, datos y puertos 3003, 8082 y 43121. Comprobar migraciones y base vacía de NR.
2. Crear pruebas para el flujo fiscal, incluyendo reintentos después de una emisión de resultado desconocido, rechazo explícito y nota de crédito. Agregar la migración y el módulo de NestJS para conservar datos y coordinar las emisiones.
3. Conectar autenticación WSAA con certificado y clave locales, y WSFEv1 con autorización por CAE y consulta del comprobante. Separar ambientes y verificar la serie antes de emitir.
4. Integrar Configuración, revisión previa desde Ventas, estados, anulación con nota C y vista fiscal imprimible con QR.
5. Validar que una restauración conserve comprobantes conocidos y que la emisión se bloquee si ARCA tiene números que faltan en la base. Ejecutar typecheck, lint, tests, build y verificaciones del instalador disponibles.
