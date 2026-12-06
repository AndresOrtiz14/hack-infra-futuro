# Modelo de datos de los dos ERP: contabilidad, proveedores, usuarios y clientes

Para el conector de la idea nueva: un sistema que lee el ERP (y el banco) y arma lo que pide un banco o un fondo para financiar a la empresa.

| | SUCY Facturación (Argentina) | HiGestio (Chile) |
|---|---|---|
| Código leído | `suidett/sucy-facturacion`, rama `main` (b0640b5, 18-11-2026), `core/models.py` | `hack-infra-futuro/modules/gestion/api/src/modules/**/infrastructure/persistence/typeorm/*.orm-entity.ts` (copia de HiGestio del 05-12) |
| Tecnología | Django 6 + Postgres | NestJS 11 + TypeORM + Postgres |
| Empresas | **Una instalación por empresa** (cada razón social tiene su propio deploy y su propia base) | **Multiempresa**: todas las tablas tienen `tenant_id` |
| Plata | `Decimal` en pesos argentinos con centavos (la API la entrega como texto: `"1210.50"`) | `integer` en pesos chilenos, sin decimales |
| Identificador fiscal | CUIT, sin guiones | RUT, con guion y dígito verificador |
| Autoridad fiscal | ARCA (ex AFIP): CAE por comprobante | SII: DTE con folio y timbre |

## Lo primero que hay que saber

1. **Ninguno de los dos lleva contabilidad de partida doble.** No hay plan de cuentas, asientos ni libro mayor (lo busqué en el código de los dos). "Lo contable" es:
   - ventas emitidas, con sus notas de crédito y de débito;
   - cobros y lo que cada cliente debe;
   - cuentas de plata (caja, banco) con su saldo;
   - gastos y facturas de compra;
   - los libros de IVA de ventas y de compras.

   Con eso alcanza para ingresos, egresos, cuentas por cobrar, cuentas por pagar y caja. **No alcanza para un balance**: activos fijos, deudas con bancos o patrimonio no están en ningún lado. Eso tiene que salir del banco o pedírselo a la empresa.
2. **En SUCY, `Empresa` es el CLIENTE, no la empresa que vende.** La empresa que factura vive en `Configuracion` (una sola fila).
3. **En HiGestio, la empresa que vende es el tenant**:
   - `tenancy_tenants`;
   - sus datos fiscales en `fiscal_emisores` y en `tenancy_configuraciones.jsonb_negocio`;
   - sus locales en `tenancy_sucursales`.
4. En los dos, **ningún dato de plata se borra**: se anula y queda el registro.

## Equivalencias entre los dos

Nombres de tabla reales. En SUCY, Django las nombra `core_<modelo>` porque ningún modelo define `db_table`.

| Concepto | SUCY | HiGestio |
|---|---|---|
| La empresa que vende ("la empresa ingresada") | `core_configuracion` | `tenancy_tenants` + `fiscal_emisores` + `tenancy_configuraciones` + `tenancy_sucursales` |
| Cliente | `core_empresa` + `core_sucursal` (sus puntos de entrega) | `clientes_clientes` |
| Venta (cabecera) | `core_boleta` | `comprobantes_venta` (+ `documentos_tributarios` para el estado en el SII) |
| Venta (renglones) | `core_itemboleta` | `lineas_venta` |
| Nota de crédito y de débito | `core_notacredito`, `core_notadebito` (+ ítems) | `notas_credito`, `notas_debito` (renglones en `lineas_venta`) |
| Lo que debe cada cliente | Por factura: `total − monto_cobrado` | Por cliente: `tesoreria_cuentas_corrientes.saldo_deudor` + `tesoreria_movimientos_cta_cte` |
| Cobro | `core_ordenpago` + `core_imputacioncobro` | `tesoreria_cobros` + `tesoreria_imputaciones_cobro` |
| Cuenta de plata (caja, banco) | `core_cuenta` | `tesoreria_cajas` |
| Movimientos de cada cuenta | **No hay tabla**: el saldo se mueve directo y la historia se arma con cobros, gastos y facturas de compra | `tesoreria_movimientos_caja` (cada movimiento con su saldo resultante) |
| Cierre de caja | Reporte calculado, sin tabla | `tesoreria_cierres_caja` |
| Proveedor | `core_proveedor` | `compras_proveedores` |
| Categoría de gasto | `core_categoriagasto` (el proveedor tiene una) | `compras_categorias_gasto` (el gasto tiene una) |
| Gasto | `core_gasto` | `compras_gastos` |
| Factura de compra | `core_facturacompra` (sin renglones) | `compras_facturas` + `compras_facturas_lineas` |
| Facturas que llegan del fisco | — | `fiscal_dte_recibidos` |
| Usuario | `auth_user` (el de Django) + `core_perfilusuario` | `identidad_usuarios` |
| Bitácora de quién hizo qué | `core_registroauditoria` | `identidad_auditoria` |
| Que un reintento no pague dos veces | `core_registroapitesoreria` | `clave_idempotencia` en `tesoreria_cobros` y `comprobantes_venta` |

---

## SUCY Facturación (Argentina)

### La empresa que vende: `Configuracion` (`core_configuracion`, una sola fila)

| Campo | Tipo | Qué es |
|---|---|---|
| `razon_social` | texto 200 | Va en la cara de la factura |
| `cuit` | texto 20 | CUIT del emisor |
| `iibb` | texto 30 | Ingresos Brutos |
| `direccion`, `telefono`, `email` | texto | Contacto |
| `condicion_iva` | texto 60 | Como se imprime ("Responsable Inscripto") |
| `inicio_actividades` | texto 20 | Mes y año de inicio en ARCA ("10/2009") |
| `cbu_informado` | texto 22 | CBU registrado en ARCA (RG 1575). Vacío si no aplica |
| `punto_venta` | texto 10 | Punto de venta por defecto |
| `tipo_cbte_afip` | entero | Tipo por defecto: 1 = A, 6 = B, 11 = C |
| `cbu_emisor_fce`, `transmision_fce`, `umbral_fce` | texto, texto, decimal | Factura de Crédito Electrónica MiPyME |
| `nombre_comercial` | texto 200 | Nombre de fantasía |

### Clientes: `Empresa` (`core_empresa`) y `Sucursal` (`core_sucursal`)

| Campo | Tipo | Qué es |
|---|---|---|
| `id` | entero | |
| `nombre` | texto 200 | Razón social |
| `codigo` | texto 20, único si no está vacío | Código interno del cliente |
| `cuit` | texto 20 | Sin guiones |
| `direccion`, `email`, `telefono` | texto | |
| `tipo` | `cliente` o `verduleria` | Las verdulerías son un tipo de cliente, no otra tabla |
| `maneja_iva` | sí/no | Si es no, los precios son finales |
| `condicion_iva` | entero ARCA | 1 = Responsable Inscripto, 4 = Exento, 5 = Consumidor Final, 6 = Monotributo, 7 = No categorizado |
| `tipo_factura_preferido` | `auto`, `A`, `B`, `C` | |
| `es_empresa_grande` | sí/no | Si supera el umbral, se le emite FCE |
| `precios_exclusivos` | sí/no | Solo verdulerías |
| `descuento_comercial` | decimal 5,2 (%) | Lo pactado. **No se aplica a las facturas** |
| `dias_pago` | entero, opcional | Días de pago **acordados**. Los reales salen de los cobros |

`Sucursal`: `empresa` (el cliente), `nombre`, `direccion`. Un cliente tiene varios puntos de entrega.

### Contabilidad

**Ventas: `Boleta` (`core_boleta`) = factura**

| Campo | Tipo | Qué es |
|---|---|---|
| `numero` | entero, clave | Número interno (no el de ARCA) |
| `empresa`, `sucursal` | relación | Cliente y punto de entrega |
| `fecha` | fecha | Se congela al tener CAE |
| `estado` | texto | `pendiente`, `pendiente_revision`, `en_revision`, `lista` (= pendiente de pago), `anulada` |
| `total` | decimal 12,2 | **Con IVA** |
| `condicion_pago` | texto | `contado` por defecto |
| `monto_cobrado` | decimal 12,2 | Suma de lo imputado por órdenes de pago |
| `cobrada`, `fecha_cobro` | sí/no, fecha | `cobrada` = `monto_cobrado >= total` |
| `cae`, `cae_vencimiento` | texto 14, fecha | **Sin CAE la factura todavía no es fiscal** |
| `nro_afip`, `pto_vta_afip`, `tipo_cbte_afip` | enteros | Número, punto de venta y tipo en ARCA (1 = A, 6 = B, 11 = C, 201 = FCE A…) |
| `es_interno`, `numero_interno`, `numero_blanco` | sí/no, enteros | Comprobante interno, que no va a ARCA |
| `regenera_a` | relación a otra factura | Reemplaza a una anulada con nota de crédito |
| `orden_compra`, `remito_origen` | texto, relación | |

Lo que falta cobrar de una factura: `total − monto_cobrado` (la propiedad `saldo_pendiente`).

**Renglones de venta: `ItemBoleta` (`core_itemboleta`)**

| Campo | Tipo | Qué es |
|---|---|---|
| `boleta` | relación | |
| `producto` | relación, opcional | Vacío = renglón escrito a mano (`nombre_adicional`) |
| `cantidad` | decimal 10,2 | **Cajones**, no unidades |
| `uxb` | decimal 10,4 | Unidades por cajón. Unidades reales = `cantidad × uxb` |
| `unidad` | texto 10 | `kg` por defecto |
| `precio_unitario` | decimal 12,4 | |
| `descuento_porcentaje` | decimal 5,2, opcional | |
| `subtotal` | decimal 12,2 | Neto, sin IVA |
| `iva` | `10.5` o `21` | |

**Notas de crédito y de débito** (`core_notacredito`, `core_notadebito`, cada una con sus ítems):

- Tienen `empresa`, `fecha`, `motivo`, `estado` (`pendiente`, `lista`, `anulada`), `total` y los mismos campos de ARCA que la factura.
- La nota de crédito indica qué acredita de una de tres formas:
  - la factura del sistema (`boleta`);
  - una factura escrita a mano (`asoc_tipo`, `asoc_pto_vta`, `asoc_nro`, `asoc_fecha`);
  - un período (`periodo_desde`, `periodo_hasta`).
- La nota de débito siempre apunta a una factura con CAE.

**Cuentas de plata: `Cuenta` (`core_cuenta`)**

| Campo | Tipo | Qué es |
|---|---|---|
| `nombre` | texto 80, único | Banco o caja chica |
| `tipos_pago_aceptados` | lista | `transferencia`, `e_check`, `cheque`, `efectivo` |
| `saldo` | decimal 14,2 | Saldo actual |
| `orden` | entero | Orden en pantalla |

**Cobros: `OrdenPago` (`core_ordenpago`) e `ImputacionCobro` (`core_imputacioncobro`)**

| Campo | Tipo | Qué es |
|---|---|---|
| `numero` | texto 50 | El número que da el cliente |
| `empresa` | relación | Cliente que paga |
| `cuenta` | relación | Dónde entra la plata |
| `tipo_pago` | texto | `transferencia`, `e_check`, `cheque`, `efectivo` |
| `fecha_emision` | fecha | |
| `fecha_cobro` | fecha | Cuándo se acredita |
| `fecha_pagada` | fecha, opcional | Cuándo se marcó pagada |
| `estado` | texto | `pendiente`, `pagada`, `anulada` |
| `total` | decimal 14,2 | Lo que entra: facturas − notas de crédito − descuento |
| `descuento` | decimal 14,2 | Descuento general |
| `monto_imputado`, `saldo_a_favor` | decimal 14,2 | Lo aplicado a facturas y el sobrepago que queda a favor del cliente |
| `boletas`, `notas_credito` | muchos a muchos | Lo que cubre (`core_ordenpago_boletas`, `core_ordenpago_notas_credito`) |
| `observaciones` | texto | |

`ImputacionCobro`: `orden_pago`, `boleta`, `monto`, `creada`. Hay una por cada par (orden, factura). **Es la fuente de verdad de cuánto se cobró de cada factura.** Cruzando `Boleta.fecha` con la `fecha_cobro` de su orden salen los días reales de cobro.

**Egresos: `CategoriaGasto`, `Gasto` y `FacturaCompra`**

`CategoriaGasto` (`core_categoriagasto`):

- `nombre` (único), `orden` y `color`;
- `es_costo_mercaderia`: si está marcado, sus pagos van a costo de mercadería y no a gastos operativos.

`Gasto` (`core_gasto`):

| Campo | Tipo | Qué es |
|---|---|---|
| `fecha` | fecha | |
| `proveedor` | relación, obligatoria | **La categoría sale del proveedor** |
| `descripcion` | texto 200 | |
| `subtotal_neto`, `iva_porcentaje`, `iva_monto`, `total` | decimal, texto (`0`, `10.5`, `21`), decimal, decimal | El IVA y el total se calculan al guardar |
| `cuenta`, `tipo_pago` | relación, texto | De dónde sale la plata |
| `nro_comprobante` | texto 50 | Factura del proveedor (opcional) |
| `estado` | texto | `pendiente`, `pagado`, `anulado` |
| `fecha_pago` | fecha, opcional | |
| `observaciones` | texto | |

`FacturaCompra` (`core_facturacompra`) alimenta el Libro IVA Compras. No tiene renglones.

| Campo | Tipo | Qué es |
|---|---|---|
| `proveedor` | relación | |
| `tipo_cbte` | entero ARCA | 1, 2, 3 = Factura, Nota de Débito y Nota de Crédito A; 6, 7, 8 = las B; 11, 12, 13 = las C |
| `pto_vta`, `numero` | enteros | Únicos por proveedor y tipo |
| `cae` | texto 14 | CAE del proveedor |
| `fecha_emision`, `fecha_vencimiento` | fecha | El vencimiento sirve para las cuentas por pagar |
| `neto_105`, `iva_105`, `neto_21`, `iva_21`, `neto_exento`, `total` | decimal 14,2 | |
| `estado` | texto | `pendiente`, `pagada`, `anulada` |
| `fecha_pago`, `cuenta` | fecha, relación | Al pagarla, descuenta el saldo de la cuenta |
| `observaciones`, `created_at` | | |

**Control**

- `HallazgoConsistencia` (`core_hallazgoconsistencia`): lo que encuentra el chequeo diario cuando un dato no cierra, por ejemplo plata cobrada de más o un comprobante de ARCA que falta.
  - Campos: `clave`, `regla`, `severidad` (`error` o `aviso`), `titulo`, `detalle`, `primera_vez`, `ultima_vez`, `resuelto` y `silenciado`.
  - Le sirve a un banco como señal de calidad de los datos.
- `RegistroApiTesoreria` (`core_registroapitesoreria`): la clave de idempotencia de cada operación de plata que entra por la API.
  - Campos: `clave`, `operacion`, `huella`, `objeto_id`, `respuesta` y `creado_en`.

### Proveedores: `Proveedor` (`core_proveedor`)

| Campo | Tipo | Qué es |
|---|---|---|
| `nombre` | texto 200 | |
| `cuit` | texto 20 | |
| `telefono`, `email` | texto | |
| `notas` | texto | |
| `categoria` | relación a `CategoriaGasto`, obligatoria | Todos sus gastos la heredan |
| `activo` | sí/no | |

### Usuarios: `auth_user` + `PerfilUsuario` + `RegistroAuditoria`

- **`auth_user`** es el usuario estándar de Django: `username`, `first_name`, `last_name`, `email`, `is_active`, `is_superuser` (el admin ve todo), `last_login`, `date_joined` y `password` (hash).
  - Por la API sale sin la contraseña: `id`, `usuario`, `nombre`, `email`, `activo`, `es_admin`, `ultimo_ingreso`, `alta`, `modulos`.
- **`PerfilUsuario`** (`core_perfilusuario`): `user` (uno a uno) y `modulos`, la lista de módulos que puede usar quien no es admin. Se crea solo al crear el usuario.
- **`RegistroAuditoria`** (`core_registroauditoria`): una fila por acción.
  - Campos: `fecha`, `usuario`, `usuario_nombre`, `accion`, `metodo`, `path`, `url_name`, `objeto_tipo`, `objeto_id`, `objeto_desc`, `cambios` (campo por campo, antes y después), `ip`, `status_code` y `exitoso`.
  - `categoria` puede ser `crear`, `editar`, `eliminar`, `estado`, `cobro`, `afip`, `ver`, `exportar`, `login` u `otro`.

### Cómo se lee SUCY desde afuera

- **`GET /api/datos/<recurso>/`**: solo lectura, con `Authorization: Bearer <API_TOKEN_DATOS>`. Se pagina con `limite` y `offset` y se filtra por fechas con `desde` y `hasta`.
  - Recursos de este documento:
    - clientes: `clientes`, `sucursales`;
    - ventas: `facturas`, `notas-credito`, `notas-debito`;
    - tesorería: `cuentas`, `ordenes-pago`;
    - egresos: `categorias-gasto`, `proveedores`, `gastos`, `facturas-compra`;
    - usuarios: `usuarios`, `auditoria`;
    - empresa: `configuracion`.
  - Las relaciones vienen como `{"id": 39, "nombre": "…"}` y la plata como texto.
- **`GET /api/reportes/...`**: los números ya calculados, con el mismo token.
  - `cuenta-corriente`: deuda neta por cliente.
  - `estado-cuenta?cliente_id=`.
  - `cierre-caja?fecha=`.
  - `libro-iva-ventas?anio=&mes=` y `libro-iva-compras?anio=&mes=`.
  - `resultados?desde=&hasta=`: ventas − mercadería − gastos.
  - `acuerdos`.
- **No hay ruta para autorizar en ARCA ni para borrar.** Es a propósito: está fijado por un test.

---

## HiGestio (Chile)

### La empresa que vende: el tenant

**`tenancy_tenants`**

| Campo | Tipo | Qué es |
|---|---|---|
| `id` | uuid | Es el `tenant_id` de todas las demás tablas |
| `nombre` | texto | |
| `subdominio` | texto, único | `<subdominio>.higestio.com` |
| `rut` | texto 12 | |
| `rubro` | texto | |
| `plan`, `estado` | texto | Plan y estado de la suscripción |
| `trial_hasta`, `pagado_hasta` | fecha | |
| `fecha_creacion` | fecha | |

**`fiscal_emisores`** (una fila por tenant): `rut`, `razon_social`, `giro`, `actividad_economica`, `direccion_origen`, `comuna_origen`, `fecha_resolucion` y `numero_resolucion` (la del SII).

**`tenancy_configuraciones.jsonb_negocio`**: `nombreFantasia`, `rut`, `razonSocial`, `giro`, `tipoContribuyente`, `direccion`, `telefono`, `email` y `rutVerificadoEl`. Además `moneda` y `rubro`.

**`tenancy_sucursales`** (los locales): `nombre`, `codigo_sii`, `direccion`, `comuna`, `es_casa_matriz`, `activa` y `hora_de_cierre`.

### Clientes: `clientes_clientes`

| Campo | Tipo | Qué es |
|---|---|---|
| `id`, `tenant_id` | uuid | |
| `nombre` | texto 255 | Como lo conoce el negocio ("Don Luis") |
| `rut` | texto 20, único por tenant si está | |
| `razon_social`, `giro` | texto | Para emitirle factura |
| `direccion`, `direccion_contacto`, `comuna`, `ciudad` | texto | |
| `email`, `telefono` | texto | |
| `correo_intercambio` | texto | Donde recibe sus DTE |
| `es_consumidor_final` | sí/no | El "cliente boleta" |
| `activo` | sí/no | |
| `notas` | texto | |
| `tope_fiado` | entero, opcional | Cuánto se le puede fiar como máximo |

### Contabilidad

**Ventas: `comprobantes_venta` y `lineas_venta`**

| Campo | Tipo | Qué es |
|---|---|---|
| `id`, `tenant_id`, `sucursal_id` | uuid | |
| `tipo_documento` | texto | `boleta`, `factura`, `ticket` |
| `cliente_id` | uuid, obligatorio | El consumidor final también es un cliente (`es_consumidor_final`) |
| `usuario_id` | uuid | Quién vendió |
| `fecha` | fecha y hora | |
| `estado` | texto | `borrador`, `emitida`, `anulada`, `congelada`, `rechazada` |
| `correlativo`, `folio` | entero | Número interno y folio del SII |
| `forma_pago` | texto | `contado`, `credito` (fiado), `sin_costo` |
| `receptor` | jsonb | Copia de los datos del cliente al emitir |
| `clave_idempotencia` | texto | |

**La cabecera no guarda el total: se suma de los renglones.** `lineas_venta` tiene:

- `documento_id` y `documento_tipo` (`comprobante`, `nota_credito` o `nota_debito`);
- `producto_id`, `descripcion`, `cantidad` (decimal 14,3) y `unidad_medida`;
- `precio_unitario`, `descuento`, `redondeo` y `tasa_iva`;
- **`costo_unitario`, con el que sale el margen**.

**`notas_credito`** apunta a `comprobante_id`. Su `forma_devolucion` es `efectivo`, `tarjeta` o `a_favor`. Sus renglones van en `lineas_venta`.

**Estado en el SII: `documentos_tributarios`**

- `tipo_dte` (33 factura, 39 boleta, 61 nota de crédito…), `documento_origen_id` (la venta) y `folio`.
- `estado`, `ambiente`, `timbrado_en`, `track_id` y `motivo_rechazo`.
- `datos_origen` (jsonb) y `xml_firmado`.

**Fiado: `tesoreria_cuentas_corrientes` y `tesoreria_movimientos_cta_cte`**

- `tesoreria_cuentas_corrientes`: una por cliente, con `cliente_id` y `saldo_deudor` (entero). **Es lo que debe hoy.**
- `tesoreria_movimientos_cta_cte`:
  - `tipo`: `cargo` (sube la deuda) o `abono` (la baja);
  - `origen`: `venta`, `nc`, `nd`, `cobro`, `anulacion` o `ajuste`;
  - también `monto`, `referencia_id`, `fecha` y `sucursal_id`.

**Cobros: `tesoreria_cobros` y `tesoreria_imputaciones_cobro`**

| Campo | Tipo | Qué es |
|---|---|---|
| `cliente_id` | uuid | |
| `cuenta_destino_id` | uuid | Caja o banco donde entra |
| `medio_pago` | texto | `efectivo`, `transferencia`, `debito`, `credito`, `cheque` |
| `fecha`, `fecha_pago` | fecha y hora | |
| `estado` | texto | `borrador`, `pagado`, `anulado` |
| `usuario_id` | uuid | Quién cobró |
| `autorizacion`, `marca`, `ultimos4` | texto | Datos del voucher de tarjeta |
| `clave_idempotencia`, `intento_pos_id` | | |

`tesoreria_imputaciones_cobro`: `cobro_id`, `venta_id` y `monto`. Dice qué parte del cobro pagó cada venta.

**Cuentas de plata: `tesoreria_cajas` y `tesoreria_movimientos_caja`**

| Campo | Tipo | Qué es |
|---|---|---|
| `nombre` | texto 150 | |
| `tipo` | texto | `caja`, `banco`, `billetera_digital` |
| `sucursal_id` | uuid, opcional | |
| `saldo_actual` | entero | |
| `activa`, `es_principal` | sí/no | |
| `categoria_id` | uuid | A `tesoreria_categorias_caja` |
| `fondo_fijo`, `tope_de_efectivo` | entero | |

`tesoreria_movimientos_caja` es **el libro de cada cuenta**:

- `cuenta_id` y `sucursal_id`;
- `delta` (positivo entra, negativo sale) y `saldo_resultante`;
- `concepto` y `medio_pago`;
- `fecha`;
- `referencia_id` (único: la operación que lo causó).

**Para un banco es la tabla más útil.**

**Cierres de caja: `tesoreria_cierres_caja`**

- `cuenta_id`, `fecha`, `estado` (`abierto`, `cerrado` o `reemplazado`) y `saldo_al_abrir`.
- Los resúmenes: `resumen_cobros`, `resumen_egresos`, `resumen_ventas_del_dia`, `resumen_saldo_inicial` y `resumen_saldo_final`.
- `lineas`: lo esperado contra lo declarado, por medio de pago.
- `billetaje` (el conteo de billetes) y `retiro_al_cerrar`.

**Otros de tesorería**

- `tesoreria_destino_por_medio`: a qué cuenta va cada medio de pago.
- `tesoreria_servicios_terceros`, `tesoreria_operaciones_servicio` y `tesoreria_servicios_rendiciones`: lo que el local cobra por otros, como recargas o pagos de cuentas, con su comisión.

**Egresos**

- `compras_categorias_gasto`: `nombre` y `activa`.
- `compras_gastos`:

| Campo | Tipo | Qué es |
|---|---|---|
| `proveedor_id` | uuid, **opcional** | |
| `categoria_id` | uuid, obligatorio | La categoría es del gasto, no del proveedor |
| `descripcion` | texto | |
| `fecha` | fecha | |
| `monto_total` | entero | |
| `iva_factura` | entero, opcional | IVA si vino con factura |
| `estado` | texto | `registrado`, `anulado` |
| `cuenta_id`, `medio_pago` | uuid, texto | De dónde salió la plata |
| `sucursal_id`, `registrado_por` | uuid | |

- `compras_facturas`: una factura de compra, con renglones.

| Campo | Tipo | Qué es |
|---|---|---|
| `proveedor_id`, `sucursal_id` | uuid | |
| `fecha`, `fecha_vencimiento` | fecha | |
| `tipo_documento` | texto | `factura`, `factura_exenta`, `boleta`, `sin_documento`, `nota_credito` |
| `numero_documento` | texto | Folio; único por proveedor y tipo mientras no esté anulada |
| `estado` | texto | `pendiente`, `pagada`, `anulada`, `aplicada` |
| `neto`, `iva`, `otros_impuestos`, `total` | entero | |
| `ila_por_codigo` | jsonb | Impuesto a las bebidas alcohólicas, por código |
| `abonos` | jsonb | Pagos parciales: `fecha`, `monto`, `cuentaId`, `medioPago` |
| `cuenta_id`, `medio_pago` | | Del pago completo |
| `desde_xml` | sí/no | Si vino del DTE recibido |
| `factura_referencia_id`, `devuelve_mercaderia` | | Para notas de crédito del proveedor |

- `compras_facturas_lineas`: `producto_id`, `descripcion`, `cantidad`, `precio_unitario`, `tasa_iva`, `impuesto_adicional` y `codigo_ila`.
- `fiscal_dte_recibidos`: las facturas que los proveedores le mandan al SII a nombre del negocio.
  - Campos: `tipo_dte`, `folio`, `rut_emisor`, `razon_social_emisor`, `monto_total`, `fecha_emision`, `estado_recepcion`, `decision_comercial` y `xml`.
  - **Sirven para cruzar las compras declaradas contra las reales.**

### Proveedores: `compras_proveedores`

| Campo | Tipo | Qué es |
|---|---|---|
| `id`, `tenant_id` | uuid | |
| `nombre` | texto 255 | |
| `rut` | texto 12, único por tenant | |
| `telefono`, `email` | texto | |
| `notas` | texto | |
| `activo` | sí/no | |

### Usuarios: `identidad_usuarios` e `identidad_auditoria`

`identidad_usuarios`:

| Campo | Tipo | Qué es |
|---|---|---|
| `id`, `tenant_id` | uuid | |
| `username`, `nombre`, `email` | texto | |
| `password_hash` | texto | **No se expone nunca** |
| `es_dueno`, `es_admin` | sí/no | |
| `activo` | sí/no | |
| `modulos_permitidos` | jsonb (lista) | |
| `sucursal_id`, `otros_locales` | uuid, lista de uuid | Dónde trabaja |
| `comision_porcentaje` | decimal 5,2 | Comisión del vendedor |
| `email_verificado_el`, `credenciales_cambiadas_el` | fecha | |

`identidad_auditoria`:

- `usuario_id`, `usuario_nombre`, `accion`, `entidad`, `objeto_id`, `detalle`, `occurred_on`, `que`, `sucursal_id` y `datos` (jsonb);
- `origen`: `evento` o `accion`.

### Cómo se lee HiGestio desde afuera

Con sesión de un usuario del negocio (`POST /api/auth/login`). El negocio se indica con el subdominio o con el encabezado `X-Tenant`. Rutas reales que sirven para esto:

- **Clientes y deudas:**
  - `GET /api/clientes`, `/api/clientes/:id` y `/api/clientes/:id/datos-fiscales`;
  - `GET /api/cuentas-corrientes/deudores` y `/api/cuentas-corrientes/:clienteId`;
  - `GET /api/ventas-sin-cobro`.
- **Ventas:**
  - `GET /api/ventas`, `/api/ventas/:id` y `/api/ventas/resumen`;
  - `GET /api/reportes/ventas` y `/api/reportes/ventas/productos`;
  - `GET /api/reportes/libros?desde=&hasta=`: libro de ventas y de compras. Necesita el módulo `libro_iva`, que se contrata aparte. Con fechas inválidas devuelve las dos listas vacías.
- **Plata:**
  - `GET /api/cuentas`, `/api/cuentas/:id` y `/api/cuentas/:id/movimientos`;
  - `GET /api/cobros/:id`;
  - `GET /api/cierre-caja` y `/api/cierre-caja/:id`.
- **Egresos:**
  - `GET /api/gastos` y `/api/categorias-gasto`;
  - `GET /api/facturas-compra`;
  - `GET /api/proveedores` y `/api/proveedores/saldos` (lo que se le debe a cada uno).
- **Usuarios:** `GET /api/usuarios` y `GET /api/auditoria`.
- **Planillas:** `GET /api/informes/ventas.xlsx` y `/api/informes/reportes.xlsx`.

---

## Lo que pide un banco o un fondo, y de dónde sale en cada uno

| Lo que pide | SUCY | HiGestio |
|---|---|---|
| Quién es la empresa | `Configuracion` (CUIT, razón social, condición IVA, inicio de actividades) | `fiscal_emisores` + `tenancy_tenants` (RUT, razón social, giro, actividad) |
| Ventas por mes | `/api/reportes/libro-iva-ventas` o facturas con CAE − notas de crédito | `/api/reportes/libros` o `comprobantes_venta` emitidas + `lineas_venta` |
| Egresos por mes | `gastos` pagados + `facturas-compra`, o `/api/reportes/resultados` | `compras_gastos` registrados + `compras_facturas` no anuladas |
| Margen | `/api/reportes/resultados` (las categorías marcadas son costo de mercadería) | `lineas_venta.costo_unitario` contra precio |
| Cuentas por cobrar | `/api/reportes/cuenta-corriente` (facturas con `saldo_pendiente`) | `tesoreria_cuentas_corrientes.saldo_deudor` + `/api/ventas-sin-cobro` |
| Días reales de cobro | `Boleta.fecha` contra la `fecha_cobro` de sus imputaciones (y `dias_pago` como lo pactado) | Fecha de la venta contra la del cobro, por `tesoreria_imputaciones_cobro` |
| Cuentas por pagar | `facturas-compra` pendientes con `fecha_vencimiento` | `compras_facturas` pendientes con `fecha_vencimiento` y `abonos`; `/api/proveedores/saldos` |
| Caja y bancos hoy | `cuentas.saldo` | `tesoreria_cajas.saldo_actual` |
| Flujo de caja día a día | Se arma con órdenes de pago, gastos y facturas de compra pagadas | `tesoreria_movimientos_caja` (ya viene) |
| Concentración de clientes | Facturas agrupadas por cliente | Ventas agrupadas por `cliente_id` |
| Concentración de proveedores | Gastos y facturas de compra por proveedor | Compras por `proveedor_id` |
| Calidad de los datos | `HallazgoConsistencia`, auditoría | Cierres con descuadre, auditoría, cruce con `fiscal_dte_recibidos` |
| **Deudas con bancos, activos y patrimonio** | **No está** | **No está** |

Lo último sale del banco (en Chile, Finanzas Abiertas parte en julio de 2027; mientras tanto, Fintoc o cartolas) o se le pregunta a la empresa.

## Modelo común para el conector (propuesta)

Lo mínimo que el conector puede pedirle a cualquier ERP, sea SUCY, HiGestio u otro, para que el resto del sistema no sepa de cuál vino:

| Entidad común | Campos | SUCY | HiGestio |
|---|---|---|---|
| `empresa` | id fiscal, país, razón social, actividad, inicio | `Configuracion` | `fiscal_emisores` |
| `contraparte` | id, tipo (`cliente` o `proveedor`), id fiscal, nombre, contacto | `Empresa`, `Proveedor` | `clientes_clientes`, `compras_proveedores` |
| `documento` | id, tipo (`venta`, `nota_credito`, `nota_debito`, `compra`), contraparte, fecha, neto, impuesto, total, estado, vencimiento, número fiscal | `Boleta`, `NotaCredito`, `NotaDebito`, `FacturaCompra`, `Gasto` | `comprobantes_venta` + `lineas_venta`, `notas_credito`, `compras_facturas`, `compras_gastos` |
| `pago` | id, documento, contraparte, fecha, monto, medio, cuenta | `OrdenPago` + `ImputacionCobro`; pago de `Gasto` y `FacturaCompra` | `tesoreria_cobros` + imputaciones; `abonos` y pago de compras |
| `cuenta` | id, tipo (caja, banco o billetera), saldo, moneda | `Cuenta` | `tesoreria_cajas` |
| `movimiento` | cuenta, fecha, monto con signo, concepto, referencia | Se arma con los pagos | `tesoreria_movimientos_caja` |
| `usuario` | id, nombre, rol, activo | `auth_user` | `identidad_usuarios` |

Para pasar todo a una sola moneda: `moneda` = ARS con 2 decimales (SUCY) o CLP sin decimales (HiGestio). Guardar en centavos enteros evita errores de redondeo.
