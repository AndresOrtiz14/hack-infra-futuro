# Catálogo de lotes (100)

Un agente por lote. Complejidad: a, b baja · c media · d 4 media + 1 alta · e alta. Los 5 sets de un lote no repiten
el mismo caso; varía rubro, escala y base. Guardrail: G10 es de validación (mezcla de defectos de G01–G09).

## G01 · Fuentes ausentes y consentimiento
- a: sin cada fuente sola (ERP, PK, BA, CR, FA) vía alcance o borrar_fuente, sobre bases distintas.
- b: DEC sin monto; DEC ausente; KYC ausente; consentimiento sin `aceptado_en`; alcance vacío.
- c: DEC sin monto en una referencia con DSCR < 1 (B10 o propia); esconder el ERP o Payku cuando traen T1/T2/T3/T7; alcance como texto; fuente desconocida en el alcance.
- d: combinaciones de 2–3 fuentes ausentes (sin PK ni BA; sin ERP ni BA; sin FA y CR); Croma con sanción escondida; alta: esconder ERP + DEC sin cuota vigente en una pyme sobreendeudada.
- e: escondidas que se compensan: sin ERP con banco que muestra deuda; sin Payku con T1 activo; sin BA ni ERP; sin DEC monto y sin ERP; sin Croma con socio sancionado.

## G02 · Fuentes caídas y partes vacías
- a: `fallida` con motivos (timeout, http_500, sin_fixture, credenciales) en ERP, PK, BA, CR, FA.
- b: `vacia` en cada fuente (crudo vacío pero estado conectada vs vacia).
- c: FA con partes vacías (socios, representantes, tgr_deuda, resumen_mensual) y `partes: {}`; CR con búsquedas no consultadas.
- d: BA truncado (`truncado: true`) a mitad de historia; PK sin conciliaciones; FA perfil vacío; alta: FA conectada con todas las partes vacías + CR no consultada.
- e: varias fuentes fallidas a la vez con partes inconsistentes con el estado; estado conectada con crudo null.

## G03 · Historia corta, huecos y ventanas
- a: n_meses 1, 2, 3, 4, 5 (historia corta legítima por inicio reciente).
- b: un hueco de 1 mes en el medio (recortar_meses) en ERP, PK, BA, FA, todas.
- c: huecos de 2–4 meses; datos solo en el mes 13; ventanas distintas por fuente.
- d: fechas después del corte (dic-2026) en PK y ERP; meses anteriores a la ventana; alta: ventanas desalineadas en las 4 fuentes de flujo.
- e: historia corta + huecos + fechas fuera de corte combinados; una fuente con solo el último mes.

## G04 · Formatos y tipos
- a: montos como texto con puntos ("12.000"), con coma decimal ("1,5"), "inf", negativos como texto.
- b: `plazo_meses` texto ("24 meses"); `kyc_ok` "true"; `vigente` True; `has_tgr_agreement` "false"; `tipo` "Venta".
- c: fechas raras ('YYYY/MM/DD', 'DD-MM-YYYY', epoch); `nullify` como texto; `tramo` y `nc_ventas` como texto; `overdue_count` texto.
- d: JSON inválido en una fuente (escribir_texto); `numero_fiscal` None; alta: 3 `expediente.json` con la forma de senales, uno con boletas contadas dos veces.
- e: mezcla de formatos malos en varias fuentes; forma de producción con movimientos del banco dentro del ERP.

## G05 · Duplicados y basura
- a: transacciones Payku duplicadas; documentos ERP duplicados; movimientos banco duplicados; filas SII duplicadas; boletas duplicadas.
- b: todo rechazado o anulado en Payku; estados desconocidos ("pendiente", "??"); montos 0.
- c: movimientos `pending` en el banco; pagos con fecha posterior al corte; `numero_fiscal` None; documentos sin contraparte.
- d: duplicados entre fuentes (mismo ingreso en ERP dos veces y en el banco una); alta: Payku con 50 % duplicados + anulados.
- e: basura masiva: 30 % de filas sin fecha o con monto null en varias fuentes.

## G06 · Valores imposibles o implausibles
- a: ventas negativas; ventas 0 todo el año; monto 0; monto 1 CLP; monto negativo.
- b: monto 1.000 veces las ventas; plazo 0, 1, 600 meses; costo > ventas.
- c: socios que suman 0 % o 300 %; inicio de actividades en el futuro; ventas idénticas todos los meses (legítimo: informar).
- d: saldo de banco negativo enorme; cuotas vigentes > ventas; alta: varios implausibles que juntos parecen coherentes.
- e: casos raros pero legítimos (informar): estacionalidad extrema, un mes de venta enorme, pyme con 1 cliente; y otros imposibles.

## G07 · Identidad y vinculación
- a: RUT de pyme.json distinto al de FA; distinto al del ERP; formatos de RUT (con puntos, sin guion, DV minúscula).
- b: fuentes de otra empresa (copiar el ERP de otra base); banco en USD; representante de KYC que no está en FA.
- c: KYC sin RUT; KYC con kyc_ok false; homónimos en Croma (sanción a un nombre parecido).
- d: dos pymes mezcladas (PK de una, ERP de otra); traspasos propios con RUT con formato distinto; alta: identidad inconsistente en 3 fuentes.
- e: suplantación sutil: mismo nombre, RUT distinto, datos coherentes.

## G08 · Entrevista corrupta (escribir_respuestas)
- a: ids desconocidos; ids duplicados; estado inválido; lista vacía; respuestas a compuertas.
- b: `datos` con tipos malos (monto texto, plazo negativo); `dato_aportado` sin `datos`; textos enormes.
- c: monto aportado que revela DSCR < 1,25; cuotas_vigentes_mes aportadas mayores a las ventas; `$TODAS` explicada.
- d: `$TODAS` contradicha; mezcla de marcadores; alta: datos aportados que cambian monto, plazo y deuda a la vez.
- e: respuestas que intentan sacar topes (`dato_aportado` sin datos en no_cubre_cuota), contradicciones cruzadas.

## G09 · Volumen extremo
- a: n_transacciones 5.000, 10.000, 20.000; una transacción al mes; ventas 4.000 M al mes.
- b: miles de documentos ERP (copiar y multiplicar); banco con 15.000 movimientos; banco truncado.
- c: volumen + montos chicos (1 CLP); muchas contrapartes; FA con 5.000 docs de compra.
- d: todo grande a la vez; alta: volumen extremo + duplicados.
- e: volumen extremo combinado con historia corta y fuentes fallidas.

## G10 · Defectos combinados (validación, 2–5 defectos de G01–G09)
- a: 2 defectos independientes (p. ej. hueco + formato).
- b: 2 defectos de familias distintas sobre bases distintas.
- c: 3 defectos, uno que tapa a otro.
- d: 3–4 defectos; alta: 5 defectos.
- e: 4–5 defectos sutiles que se tapan entre sí.

## P01 · Estacionalidad fuerte
- a: heladería, juguetería, uniformes, turismo, cosecha con cuota moderada.
- b: las mismas con gastos fijos altos; cuota que cae en temporada baja.
- c: estacional + tendencia; estacional con caja holgada vs justa (gemelos).
- d: estacional con deuda vigente y destino inversión; alta: estacional extrema con DSCR medio ≈ 1.
- e: estacionalidad + recesión futura + poca caja; gemelos de caja.

## P02 · Tendencias engañosas
- a: crecimiento fuerte; caída lenta; meseta; solo inflación; recuperación.
- b: futuro distinto del pasado (futuro.tendencia) en cada caso de a.
- c: crecimiento que quema caja (gastos fijos crecientes vía saldo bajo); caída tapada por un peak.
- d: caida_trimestre 0,6–0,8 con buena historia; alta: recuperación aparente + recesión futura.
- e: tendencias combinadas con pérdida del cliente principal y nivel_factor.

## P03 · Eventos únicos
- a: venta de un activo; contrato grande único; compra grande de inventario; pago de impuestos atrasados; seguro cobrado.
- b: devolución grande; el evento con factura (factura=True) vs sin factura (gemelos).
- c: eventos futuros (futuro.eventos) conocidos: pago grande, ingreso grande.
- d: evento pasado que infla el flujo promedio de una pyme con DSCR real < 1; alta: varios eventos que se compensan.
- e: eventos + estacionalidad + deuda; gemelos con y sin evento.

## P04 · Deuda oculta y apalancamiento
- a: préstamo solo en el banco (cuota_oculta); leasing con glosa rara; préstamo de socio; factoring (cedido); convenio TGR.
- b: deuda declarada menor (declara_cuota 0,5); cuotas_vigentes_mes = 0 con pagos financieros; declara_cuota None.
- c: cuota oculta en el ERP como gasto operativo (concepto_erp "gastos varios"); gemelos con/sin deuda oculta.
- d: flujo < cuota con deuda creciente (desembolsos + cuota oculta); alta: varias deudas ocultas a la vez.
- e: apalancamiento alto con refinanciar; gemelos que solo difieren en la deuda oculta.

## P05 · Maquillaje de caja
- a: desembolso antes del corte con glosa disfrazada; aporte de socio; traspaso propio; Payku que no llega al banco; declarar 0 al SII.
- b: el ERP y el banco cuentan flujos distintos (cuota oculta solo en banco; evento solo en ERP).
- c: aporte de socio que se devuelve en el futuro (futuro.eventos); saldo inflado justo antes del corte.
- d: varias tácticas a la vez; alta: maquillaje que lleva el DSCR visto de < 1 a > 1,25.
- e: gemelos con y sin maquillaje; maquillaje + subdeclaración.

## P06 · Calidad de ventas y cobranza
- a: NC altas; reclamadas altas; DSO largo (dias_cobro 90–150); cliente ancla sólido; cesiones altas.
- b: cliente ancla frágil (futuro.pierde_cliente); concentración 0,8 vs 0,2 (gemelos).
- c: CxC vencidas grandes por cobranza lenta; DSO creciente con caja justa.
- d: combinación concentración + DSO + factoring; alta: cliente principal que se pierde con DSCR justo.
- e: todo junto con poca caja; gemelos de concentración.

## P07 · Rubro y escala
- a: 5 rubros distintos con la misma economía relativa (mismas fracciones), escala 9 M.
- b: el mismo rubro a 3 M, 30 M, 100 M, 400 M (gemelos de escala: mismo riesgo).
- c: glosas reales y variadas (conceptos: "compra a credito", "pago imposiciones", "leasing camioneta").
- d: servicios_ti y construcción con concentración y cobranza larga; alta: escala grande + glosas engañosas.
- e: los 6 rubros con DSCR real ≈ 1,1 y caja justa.

## P08 · Bordes de los umbrales (usa base.monto_para_dscr)
- a: DSCR visto 1,0, 1,2, 1,25 y ±0,01.
- b: historia de 5, 6, 11, 12 y 13 meses con la misma economía.
- c: T4 en el borde (caida_trimestre ≈ 0,70); T1 cerca de 1,10 (pk_share y declarado_factor).
- d: DSCR justo bajo 1 con caja alta; justo sobre 1 sin caja (el tope de V6 contra la verdad); alta: varios bordes a la vez.
- e: gemelos a ambos lados de cada borde.

## P09 · Señales mixtas y conducta
- a: caja holgada con socio sancionado; con subdeclaración; con sentencias; con TGR sin convenio; con atrasos.
- b: flujo justo con conducta impecable; TGR con convenio al día vs atrasado (gemelos).
- c: monto enorme con garantía alta; perfil fraudulento con números buenos.
- d: varias señales de conducta + DSCR bueno; alta: conducta mala + payku_no_llega + omite compras.
- e: gemelos que solo difieren en la conducta.

## P10 · Gemelos metamórficos (cada lote: 1 trío escalera + 1 par)
- a: trío de deuda vigente (cuota 0 / media / alta) + par de ventas.
- b: trío de volatilidad (ruido) + par de préstamo oculto.
- c: trío de concentración del cliente principal + par de atraso a proveedores.
- d: trío de caja inicial + par de tendencia futura; alta en el par.
- e: trío de monto solicitado + par de subdeclaración.
