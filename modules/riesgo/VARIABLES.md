# Variables del modelo: inventario por fuente y por área

Autor: Marco. Estado: **inventario para revisar**. No hay código ni diagramas todavía.
Base: D-013 (puntaje por áreas) y D-014 (el banco ve lo que la pyme decidió compartir). El ERP ya no es la copia de HiGestio del repo: es **cualquier ERP existente conectado por API** a través del conector genérico.

## 1. Las fuentes y lo que entregan

| Código | Fuente | Cómo se conecta | Qué aporta |
|---|---|---|---|
| **ERP** | Conector genérico (modelo común de `docs/financiamiento/modelo-de-datos-sucy-y-higestio.md`) | Un adaptador por ERP; hoy están documentados SUCY (`/api/datos`, `/api/reportes`, token) y HiGestio (sesión + `X-Tenant`) | La operación diaria: ventas con costo, cobros, deudas de clientes, deudas con proveedores, caja y movimientos |
| **PK** | Payku | Token público de la pyme: `GET /api/transaction`, `POST /api/conciliation` | Lo que la pyme **cobró de verdad**, registrado por un tercero |
| **FA** | Fapro | `api.fapro.app`, cuenta de Fapro + la pyme enrolada con su Clave SII | Lo que el SII sabe de la pyme: facturas emitidas y recibidas, F29, socios, representantes, deuda con Tesorería, cesiones a factoring, bienes raíces |
| **CR** | Croma | `api.croma.run`, key de organización (1 crédito por consulta, 10 en búsquedas en vivo) | Sanciones de la CMF y sentencias publicadas del Poder Judicial, **buscadas por nombre** |

### El modelo común del conector (lo que cualquier ERP debe entregar)

| Entidad | Campos |
|---|---|
| `empresa` | id fiscal, país, razón social, actividad, inicio |
| `contraparte` | id, tipo (`cliente` o `proveedor`), id fiscal, nombre, contacto |
| `documento` | id, tipo (`venta`, `nota_credito`, `nota_debito`, `compra`), contraparte, fecha, neto, impuesto, total, estado, vencimiento, número fiscal |
| `pago` | id, documento, contraparte, fecha, monto, medio, cuenta |
| `cuenta` | id, tipo (caja, banco, billetera), saldo, moneda |
| `movimiento` | cuenta, fecha, monto con signo, concepto, referencia |
| `usuario` | id, nombre, rol, activo |

**Para el modelo faltan dos campos en el modelo común:**
- `documento.costo`: sin él no hay margen. HiGestio lo tiene por línea (`lineas_venta.costo_unitario`) y SUCY por reporte (`/api/reportes/resultados`).
- `documento.categoria_gasto`: sin él no se separan los gastos fijos de los variables.

Se proponen a Danilo como opcionales.

### Lo que hay que saber de Croma y Fapro (verificado en sus documentaciones el 06-12)

- **Croma no tiene ficha de empresa por RUT para Chile.** Entre sus 48 endpoints chilenos no hay registro de empresas, socios, capital ni Mercado Público.
  - Las causas judiciales son **sentencias publicadas** (`/cl/pjud/*-court-rulings-search/v1`), no causas en trámite. Se buscan por texto en `query`, no por RUT, y muchas vienen anonimizadas.
  - Las sanciones (`/cl/cmf/sanctions-search/v1`) solo cubren entidades reguladas por la CMF, y también se buscan por nombre.
  - El tope es de 100 consultas cada 24 h por endpoint chileno.
  - **Esto choca con lo que asume el repo** ("Croma: empresas" en el caso-3 de `demo/casos.md`, en `docs/idea.md` y en `TODO.md`). Hay que avisar a Danilo y a Martín.
  - Lo que sí sirve: sanciones y sentencias **como señal de alerta, con riesgo de homónimos**, y el avalúo de propiedades (`/cl/sii-mapas/property/v1`).
- **Fapro sí trae socios y representantes**, pero solo si la pyme entregó su Clave SII. Si el método de vinculación no alcanza, devuelve un arreglo vacío sin error. **Un arreglo vacío no significa "no tiene socios"**: hay que distinguirlo, porque si no la compuerta de identidad falla en silencio.
- **El F29 de Fapro viene como casillas del formulario** (`REGISTRO` con llaves `"91"`, `"502"`, `"563"`…) dentro de la carpeta tributaria, que tarda unos 20 segundos. El mapeo de casillas a conceptos lo hacemos nosotros y **está por verificar contra el formulario del SII**.
- Los montos de Fapro vienen en pesos y como texto; los porcentajes, como texto en % (`"12.000"`). Hay que convertirlos.

## 2. Cómo leer las tablas

- **Fuente**: dónde sale la variable, con el campo o endpoint. Si hay varias, la primera es la principal.
- **Efecto**: `↑` sube el riesgo, `↓` lo baja, `∩` los extremos son malos, `—` no suma riesgo y se usa para otra cosa.
- **Demo**: `sí` si hay dato para el demo (real o grabado con la forma real); `pitch` si solo se cuenta.

## 3. Variables por área (D-013)

### A1. Flujo de caja

| Código | Fórmula | Fuente | Efecto | Demo |
|---|---|---|---|---|
| `ventas_cobradas_mes[12]` | Σ cobros pagados y no anulados, por mes | PK `transaction` (monto, fecha, estado) | base | sí |
| `ventas_declaradas_mes[n]` | ventas netas por mes declaradas al SII | FA `consolidated_summaries_month_closed` (`operacion`, `periodo`, `total_neto`); FA `boletas_venta` | base | sí |
| `ventas_erp_mes[12]` | Σ `documento.total` de ventas − notas de crédito, por mes | ERP `documento` | base | sí |
| `ventas_nivel` | mediana de 12 meses de la serie principal | la mejor serie disponible (orden: PK + FA, luego ERP) | ↓ | sí |
| `ventas_tendencia` | pendiente de log(ventas) en 12 meses | ídem | ↓ si sube | sí |
| `ventas_volatilidad` | coeficiente de variación sin la estacionalidad del rubro | ídem | ↑ | sí |
| `ventas_cv_robusto` (0.4.0) | 1,4826 · MAD / mediana de la serie principal (un mes extremo casi no lo mueve; el CV clásico sí). **Informativa: no puntúa** ni reemplaza a `ventas_volatilidad`. Mínimo 6 meses con ventas; trae `distribucion` (bootstrap por bloques de 3 meses: p10, p50, p90, IC 90 %) | ídem | ↑ | sí (informativa) |
| `meses_sin_ventas` | meses con ventas = 0 | ídem | ↑ | sí |
| `tasa_anulacion` | cobros anulados o rechazados / cobros | PK `transaction.estado` | ↑ | sí |
| `ingreso_recurrente` | cobros de suscripciones / cobros | PK suscripciones (requiere token privado: **no se pide**) | ↓ | pitch |
| `comision_pago` | comisión / monto bruto depositado | PK `conciliation` | — (costo) | sí |
| `margen_bruto` | (ventas − costo) / ventas | ERP `documento.costo` (propuesto); FA `total-consolidated.total_gross_profit` (compras como proxy de costo) | ↓ | sí |
| `ebitda_mes` | EBITDA proxy de 12 meses / 12 = (ventas netas − costo de ventas − gastos operativos pagados) / 12. Ventas y costo del ERP si trae costo en la mayoría de las ventas; si no, ventas y compras del SII. Gastos operativos = egresos del ERP que no son compras, impuestos (IVA, PPM, TGR…) ni pagos financieros (cuota, crédito, leasing, intereses…), clasificados por el `concepto` del movimiento. Sin intereses ni impuestos. Si un egreso no trae concepto: sin dato (`egresos_del_erp_sin_clasificar`) | ERP `documento` (costo) + `movimiento` (concepto); FA si no hay costo | ↓ | sí (derivado) |
| `margen_ebitda` | EBITDA de 12 meses / ventas de 12 meses (misma base) | ídem | ↓ | sí (derivado) |
| `dpo` (días de pago) | CxP pendiente del ERP / (compras netas de 12 meses × 1,19) × 365 (ambos con IVA) | ERP `documento` de compra − `pago` | ↑ | sí (declarado) |
| `ciclo_caja` | DSO − DPO, **sin DIO** (el modelo común no trae inventario; en panadería es casi 0) | ERP | ↑ | sí (declarado) |
| `crecimiento_anual` | ventas de los últimos 12 meses / 12 meses anteriores − 1. **Requiere 24 meses**: hoy normalizamos 12, así que queda sin dato con motivo `menos_de_24_meses` | serie principal | ↓ si sube | no (falta pedir 24 meses a Fapro) |
| `egresos_mes[12]` | gastos + compras pagadas, por mes | ERP `pago` de compras y gastos; ERP `movimiento` con signo negativo | base | sí |
| `flujo_neto_mes[12]` | Σ movimientos de las cuentas por mes | ERP `movimiento` | ↓ si es positivo | sí |
| `caja_hoy` | Σ `cuenta.saldo` | ERP `cuenta` (los saldos pueden ser manuales: ver §5) | ↓ | sí |
| `meses_de_caja` | caja_hoy / egresos promedio del mes | ERP | ↓ | sí |
| `dso` (días de cobro) | mediana de (fecha del pago − fecha de la venta) en ventas a crédito | ERP `pago` ↔ `documento` | ↑ | sí |
| `cxc_vencidas` | Σ saldo de ventas con vencimiento pasado / ventas del mes | ERP `documento` (vencimiento, estado) − `pago` | ↑ | sí |

### A2. Uso de fondos y capacidad de pago

| Código | Fórmula | Fuente | Efecto | Demo |
|---|---|---|---|---|
| `monto_solicitado` | lo que la pyme pide | **falta** (formulario o entrevista) | — | sí, si se pide en pantalla |
| `destino_fondos` | capital de trabajo, inversión, deuda… | **falta** (entrevista de voz) | segmenta | sí |
| `cuota_estimada` | cuota de un crédito tipo por monto, tasa y plazo | se calcula con `monto_solicitado` | — | sí |
| `servicio_deuda_vigente` | cuotas que ya paga al mes: `cuotas_vigentes_mes` declarado; si no, el promedio de los egresos financieros del ERP; si tampoco, sin dato (y el DSCR supone 0, lo que se pregunta en la entrevista) | DEC; ERP `movimiento` | — | sí |
| `cobertura_cuota` (DSCR) | flujo antes de la deuda / (cuota nueva + `servicio_deuda_vigente`). Flujo antes de la deuda = flujo neto promedio del ERP + los pagos financieros que el ERP ya descontó | A1 + `cuota_estimada` + DEC | ↓ | sí (derivado) |
| `cobertura_cuota.distribucion` (0.4.0) | Monte Carlo por bloques del flujo antes de la deuda (10.000 escenarios de 12 meses armados con bloques circulares de 3 meses del flujo real, semilla fija): P(DSCR < 1), P(DSCR < 1,25), p10, p50, p90, IC 90 % y el mismo cálculo con ventas −20 % y tasa +2 pp (`estres`). El `valor` puntual, sus tramos y T10 no cambian. Con menos de 12 meses de movimientos: `distribucion` = null y `motivo_sin_distribucion`. Parámetros en `scorecards.json` → `estocastico` | ERP + DEC | — | sí (informativa) |
| `ventas_equilibrio_cuota` (0.4.0) | ventas mensuales (netas de IVA, de la misma fuente del margen) con las que DSCR = 1: V_media + (cuota total − flujo antes de la deuda) / margen bruto. `detalle` trae también DSCR = 1,25, la mediana de ventas y la brecha contra ella. Lineal: cada peso de venta deja su margen bruto y los costos fijos quedan (el supuesto del estrés). **No puntúa**; va al informe de la pyme y a la ficha | ERP (o FA) + DEC | — | sí (informativa) |
| `cobertura_cuota_estresada` | estrés EBA: (flujo antes de la deuda − 0,20 × ventas mensuales × margen bruto) / (cuota nueva a tasa mensual + 2 pp/12 + cuotas vigentes). Supone que al caer las ventas se pierde su margen de contribución y los costos fijos quedan; las cuotas vigentes no se reajustan. Supuestos en `scorecards.json` → `estres` | ídem | ↓ | sí (derivado) |
| `carga_cuota_ventas` | (cuota nueva + cuotas vigentes) / `ventas_nivel` | ídem | ↑ | sí (derivado) |
| `monto_sobre_ventas` | monto solicitado / ventas de 12 meses de la serie principal | DEC + serie principal | ↑ | sí (derivado) |
| `deuda_financiera_ebitda` | `deuda_financiera` declarada / (EBITDA × 12). Sin deuda declarada: sin dato (`deuda_no_declarada`); con EBITDA ≤ 0 y deuda: sin dato (`ebitda_no_positivo`) y el indicador estándar se lee como alerta | DEC + A1 | ↑ | sí (declarado) |
| `ptvg` | monto solicitado / `garantia_valor`, solo con garantía real (hipoteca, prenda o inmueble; aval o FOGAPE no). Elige la columna de la tabla de la CMF. Sin garantía real: sin dato | DEC | ↓ | sí (declarado) |
| `cxp_facturada_30d` | facturas de compra recibidas en 30 días − notas de crédito | FA `monto_pagar?dias=30` | base | sí |
| `cxp_pendiente` | lo facturado por proveedores que el ERP no marca pagado | FA `list_docs_purchases` − ERP `pago` de compras | ↑ | sí |
| `dias_atraso_prov` | mediana de (fecha del pago − vencimiento) | ERP `documento` de compra (vencimiento) ↔ `pago` | ↑ | sí |
| `pct_atraso_30d` | facturas con más de 30 días sin pagar / facturas (plazo legal de la Ley 21.131) | FA + ERP | ↑ | sí |
| `facturas_cedidas_por_prov` | facturas recibidas con `estado_cesion` (la pyme ahora le debe a un factoring) / facturas | FA `list_docs_purchases` (`estado_cesion`, `rz_cesionario`) | ↑ | sí |
| `facturas_propias_cedidas` | ventas cedidas a factoring / ventas (ya adelanta su caja) | FA `list-docs-sales` (`cesiones[]`), `monto_cedido` | ↑ | sí |
| `deuda_tgr` | saldo de deuda fiscal | FA `tgr/debt_certificate` (`saldo`, `debt_interest`, `debt_penalty`) | ↑ | sí |
| `convenio_tgr_atrasado` | cuotas vencidas de convenios con Tesorería | FA `tgr/quotas` (`overdue_count`, `overdue_amount`) | ↑ | sí |
| `contribuciones_atrasadas` | cuotas vencidas de contribuciones | FA `bienes-raices` (`cuotas_vencidas`, `deuda_pendiente_total`) | ↑ | sí |
| `garantia_inmuebles` | Σ avalúo fiscal × % de derecho | FA `bienes-raices` (`avaluo_fiscal`, `porcentaje_derecho`); CR `sii-mapas/property` | ↓ | pitch |
| `iva_por_pagar_mes` | débito − crédito del F29 | FA carpeta tributaria `F29.REGISTRO` (casillas por verificar) | — | sí |
| `f29_al_dia` | meses con F29 presentado / meses | FA carpeta tributaria `F29.EXTRAS.FechaPresentacion` | ↓ | sí |

### A3. Industria y negocio

| Código | Fórmula | Fuente | Efecto | Demo |
|---|---|---|---|---|
| `actividad` | códigos de actividad del SII, con la principal | FA `actividades-economicas` (`codigo`, `glosa`, `fecha_inicio`); ERP `empresa.actividad` | segmenta | sí |
| `antiguedad_meses` | meses desde el inicio de actividades | FA `company/profile.start_activities_date`; ERP `empresa.inicio` | ↓ | sí |
| `tramo_ventas_sii` | tramo SII de 1 a 13 (**el 1 es "sin información"**, no el más chico) | FA `categoria` (`tramo`, `venta_uf`) | segmenta | sí |
| `es_mipyme` | marca de Fapro | FA `company/profile.es_mipyme` | segmenta | sí |
| `concentracion_cliente_top1` | ventas al cliente mayor / ventas (solo facturas, sin boletas) | FA `main_customers`; ERP `documento` por `contraparte` | ↑ | sí |
| `top5_clientes` | participación agregada de los 5 mayores clientes (solo facturas; no se guardan los clientes) | FA `main_customers` | ↑ | sí |
| `hhi_clientes` | Σ (participación de cada cliente)² | ídem | ↑ | sí |
| `recurrencia_clientes` | meses con venta / meses consultados, de los clientes principales | FA `client_debtor_relationship` | ↓ | sí |
| `concentracion_prov_top1` | compras al proveedor mayor / compras | FA `main_suppliers`; ERP | ↑ | sí |
| `pct_ventas_con_factura` | ventas con factura / ventas totales (el resto es boleta) | FA `list-docs-sales` + `boletas_venta` | segmenta (B2B o B2C) | sí |
| `estacionalidad` | perfil mensual normalizado frente al del rubro | A1 + referencia del rubro (**falta**) | — | pitch |

### A4. Gestión y visión

| Código | Fórmula | Fuente | Efecto | Demo |
|---|---|---|---|---|
| `uso_erp` | meses con movimientos registrados en el ERP / meses | ERP `documento`, `movimiento` | ↓ | sí |
| `orden_contable` | ventas del ERP / ventas declaradas al SII (cerca de 1 = ordenado) | ERP vs FA | ∩ | sí |
| `pct_nc_sobre_ventas` | notas de crédito / ventas | FA `percentage_nc_total_sold`; ERP | ↑ | sí |
| `pct_facturas_reclamadas` | facturas de venta reclamadas por el cliente / ventas | FA `percentage_claimed_invoices_sale` | ↑ | sí |
| `n_usuarios_activos` | usuarios activos del ERP | ERP `usuario` | — | pitch |
| `respuestas_entrevista` | por pregunta: categoría, resumen, si explica una diferencia | **falta en el contrato** (`modules/entrevista`, de Danilo) | explica, no borra | sí |

### A5. Identidad y socios

| Código | Fórmula | Fuente | Efecto | Demo |
|---|---|---|---|---|
| `kyc_ok` | representante verificado | KYC (Sumsub o simulado) | compuerta | sí |
| `representante_vigente` | quien entra está entre los representantes vigentes | FA `company/representante` (`vigente`) | compuerta | sí |
| `socios[]` | socios con `porcentaje_capital` y `vigente` | FA `company/socios`; FA carpeta tributaria (`participacionCapital`) | base | sí |
| `socios_disponibles` | Fapro devolvió socios **o** se sabe que no hay (no es lo mismo que un arreglo vacío) | FA `socios` + método de vinculación | compuerta | sí |
| `participacion_efectiva` | producto de los % por el árbol (socios que son empresas se abren) | FA `socios` recursivo | — | sí |
| `pct_capital_validado` | Σ % de los socios ≥10 % validados / Σ % de los socios ≥10 % | FA + KYC | ↓ | sí |
| `sanciones_socios` | resoluciones de la CMF que nombran a la empresa o a un socio ≥10 %, ponderadas por participación | CR `cmf/sanctions-search` (por nombre: **revisar homónimos**) | ↑ | sí |
| `sentencias_en_contra` | sentencias publicadas donde la empresa o un socio aparece como parte, por materia (civil, laboral, cobranza laboral) | CR `pjud/*-rulings-search` (por nombre; publicación con meses de atraso) | ↑ | sí |
| `cobranza_laboral` | sentencias de cobranza laboral (deudas con trabajadores) | CR `pjud/labor-collection-court-rulings-search` | ↑ | sí |
| `estatutos_vigentes` | certificado de vigencia y estatutos al día | FA `company/certificate` (funciona con cualquier RUT) | ↓ | sí |
| `observaciones_sii` | observaciones tributarias en la carpeta | FA carpeta tributaria "Datos del Contribuyente" | ↑ | sí |

### Campos opcionales nuevos del formulario (DEC, versión 0.3.0)

| Campo | Unidad | Uso |
|---|---|---|
| `deuda_financiera` | CLP | deuda con bancos, financieras, leasing y factoring con responsabilidad (no proveedores); `deuda_financiera_ebitda`. Declarado hasta tener el informe de deuda de la CMF |
| `cuotas_vigentes_mes` | CLP/mes | cuotas que ya paga; DSCR, DSCR estresado y carga de cuota |
| `garantia_valor`, `garantia_tipo` | CLP, texto | PTVG y columna de la tabla de la CMF |

Todos se pueden aportar en la entrevista (`dato_aportado` con `datos`).

## 4. Cruces entre fuentes (las señales que nadie más tiene)

Cada cruce genera una **alerta con su fuente** y puede activar la entrevista de voz (paso 3 del roadmap). Lo que la pyme responda explica la diferencia, pero no la borra.

| Código | Cruce | Lectura |
|---|---|---|
| `x_payku_vs_sii` | ventas cobradas (PK) > ventas declaradas (FA), por mes | posibles ventas sin declarar. Al revés no es alerta: vende también en efectivo y por otros medios. Desde 0.4.0, cuando T1 se activa, su evidencia suma el bootstrap de los días con cobros de Payku en los meses señalados: IC 90 % del cociente y P(cociente > 1,10) y P(> 1,25) |
| `x_erp_vs_sii` | ventas del ERP frente a las declaradas | ERP incompleto o desordenado |
| `x_payku_vs_erp` | cada cobro de Payku tiene su pago en el ERP | registro incompleto |
| `x_compras_sii_vs_erp` | facturas recibidas (FA) que no están en el ERP | **deuda oculta** con proveedores |
| `x_cruce_compra_venta` | % de cruce compra-venta con las mismas contrapartes | indicador de fraude de Fapro (`cruce_compra_ventas`): alto es malo |
| `x_payku_vs_banco` | lo depositado por Payku aparece en la cuenta | necesita banco (Fintoc o cartola): **falta** |

## 5. Calidad del dato (no suma riesgo: decide si hay puntaje)

| Código | Qué mide | Uso |
|---|---|---|
| `meses_con_datos` | meses con ventas en la serie principal | compuerta: un mínimo de meses |
| `fuentes_conectadas` | cuáles de ERP, PK, FA y CR respondieron | el puntaje debe correr con una parte de las fuentes (pedido de Payku: modular) |
| `saldos_conciliados` | los saldos del ERP vienen de movimientos y no de ajustes manuales | confianza de `caja_hoy` |
| `pct_documentos_sin_costo` | ventas sin costo / ventas | confianza de `margen_bruto` |
| `metodo_vinculacion_fa` | Clave SII o certificado | qué datos de Fapro se pueden esperar |

## 6. Lo que falta (propuestas)

| Variable | Área | Para qué | Fuente posible | Demo |
|---|---|---|---|---|
| Monto solicitado, plazo y destino | Uso de fondos | sin esto no hay capacidad de pago | pantalla de la pyme o entrevista | sí |
| Deuda con bancos y financieras | Capacidad de pago | apalancamiento y atrasos | informe de deuda de la CMF subido por la pyme; Registro de Deuda Consolidada (Ley 21.680, con consentimiento) | grabado |
| Saldos y movimientos del banco | Flujo de caja | caja real y el cruce con Payku | Fintoc en modo de prueba; cartola | pitch o grabado |
| Morosidad comercial y protestos | Identidad | historial negativo | Boletín Comercial; dequienes Enterprise | pitch |
| Causas en trámite por RUT | Identidad | Croma solo tiene sentencias publicadas | Chapi (por RUT) | simulado |
| Ficha de empresa y malla de socios | Identidad | respaldo si Fapro no trae socios | dequienes; Sumsub KYB | grabado |
| PEP y sanciones internacionales | Identidad | debida diligencia reforzada | Sumsub AML; CR `/us/ofac/sanctions-screen` | sí (sandbox) |
| Balance: activos, pasivos y patrimonio | Capacidad de pago | solvencia | F22 de la carpeta tributaria (casillas por mapear) | pitch |
| Trabajadores y cotizaciones al día | Gestión | tamaño y cumplimiento laboral | Previred; F29 (retenciones, casillas por mapear) | pitch |
| Costo por documento y categoría de gasto | Flujo de caja | margen y gastos fijos | campos opcionales del modelo común | sí |
| Referencias por rubro | Industria | comparar con pares (margen, estacionalidad, mora) | tramos y actividad del SII; estudios públicos | pitch |
| Respuestas de la entrevista | Gestión y visión | segunda calificación | `modules/entrevista` (campo `entrevista[]` en el perfil) | sí |

## 7. Preguntas para Danilo (no se edita `shared/CONTRATOS.md` sin acuerdo)

1. ¿Se agregan `costo` y `categoria_gasto` opcionales al `documento` del modelo común?
2. ¿Cómo llega a `riesgo` el estado de cada fuente (conectada, vacía o fallida), para distinguir "no tiene socios" de "Fapro no los pudo leer"?
3. El caso-3 y el TODO asumen "Croma: empresas", pero Croma no tiene esa ficha para Chile. ¿Los socios salen de Fapro (grabado) y Croma queda solo para sanciones y sentencias?
4. ¿En qué forma llegan al perfil el monto solicitado y las respuestas de la entrevista?
