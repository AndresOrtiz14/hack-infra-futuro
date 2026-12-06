# Estrés de V6 (modelo 0.5.2, e6bf4a1): 500 sets sintéticos

Código sin commit (Marco decide). Los datos quedan en `modules/riesgo/resultados/estres/` (ignorado por git).
Todo usa la copia fija de e6bf4a1 (`modelo_v6.py`), no `modules/riesgo` del repo.

- **Guardrail** (G01–G10, 250 sets): datos corruptos o ausentes. **No juzgan la precisión**: sirven para diseñar
  avisos (guardrails). Cada set declara sus defectos y el aviso esperado.
- **Precisión** (P01–P10, 250 sets): pymes completas (7 fuentes conectadas, monto declarado, formatos limpios) pero
  difíciles. La verdad (probabilidad de no pagar en 12 meses) la calcula `verdad.py` desde la economía real.

Cada familia tiene 5 lotes de 5 sets: a y b baja, c media, d 4 media + 1 alta, e alta. Un agente por lote.
Temas de cada lote: `catalogo.md`.

## Reglas para el agente de un lote
1. Escribe solo `estres/familias/<fam>/<fam>_<l>.py` y `estres/familias/<fam>/<fam>_<l>.md` (fam en minúscula,
   p. ej. `familias/p03/p03_c.py`). No modifiques `base.py`, `verdad.py`, `bases.py` ni nada fuera de esas rutas.
2. El script empieza con:
   ```python
   import os, sys
   sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
   import base
   base.limpiar("P03", "c")
   ```
   y genera exactamente 5 sets, n = 1..5, con la complejidad que pide el lote.
3. **Pruebas ciegas**: no llames `evaluar_pyme`, `aplicar_respuestas` ni el modelo. No leas resultados del modelo.
4. Determinista: nada de `random` sin semilla ni la hora. Usa la perilla `semilla`.
5. Antes de terminar: `python3 modules/riesgo/estres/verificar_lote.py P03-c` debe decir `OK P03-c`.
6. El `.md` es una tabla: id, slug, complejidad, qué tiene (defectos o fenómenos) y qué esperas.
7. Sin git, pip ni red.

## API de `base.py`
```python
r = base.nuevo_set(fam, lote, n, slug, **perillas)        # pyme nueva (P y G)
ref = base.nueva_referencia(fam, lote, 6..9, slug, **perillas)   # solo G: pyme limpia propia en _referencias/
r = base.copiar_referencia(ref, n, slug)                  # solo G: copia la referencia como set n
r = base.copiar_base("B03", fam, lote, n, slug)           # solo G: copia una base limpia (B01..B10, ver bases.py)
base.escribir_meta(r, complejidad="baja|media|alta", descripcion="...", ...)   # SIEMPRE, al final de cada set
```
**Precisión**: `escribir_meta(r, complejidad, descripcion, fenomenos=[...], senales_esperadas=[...], gemelo=...)`
- `senales_esperadas`: de `T1`..`T13`, `G1`..`G3`, `no_cubre_cuota`, `capacidad_sin_verificar`, `ventas_en_caida`
  (lo que un buen modelo debería levantar; puede ser `[]`).
- `gemelo`: `None` o `{"de": "P03-c1", "factor": "deuda oculta", "mas_riesgoso": "P03-c2" | "igual"}`. Los gemelos
  son iguales salvo un factor: **misma `semilla`** y mismas perillas menos la que cambia. Cada lote de precisión trae
  al menos 1 par; P10 trae 1 trío (escalera de un factor) y 1 par.
- Solo perillas: nada de mutadores. La verdad (estructural y logística) la calcula `escribir_meta`.

**Guardrail**: `escribir_meta(r, complejidad, descripcion, defectos=[...], esperado={...}, alcance=None, consentimiento=None)`
- `defectos`: `[{"tipo": <catálogo>, "fuente": "ERP"|..|"pyme"|"consentimiento"|"respuestas"|"varias", "campo": str|None, "detalle": str}]`.
  Tipos: fuente_ausente, fuente_vacia, fuente_fallida, fuente_escondida, sin_monto, consentimiento, parte_vacia,
  historia_corta, hueco_meses, ventana_desalineada, fecha_fuera_de_corte, formato_monto, formato_fecha, tipo_invalido,
  json_invalido, forma_produccion, doble_conteo, duplicado, estado_desconocido, monto_cero_o_negativo, valor_imposible,
  valor_implausible, identidad_inconsistente, moneda, entrevista_invalida, volumen.
- `esperado`: `{"excepcion": None | "NombreDeLaExcepcion", "aviso": "bloquear"|"advertir"|"informar"|"ninguno", "nota": "..."}`.
  bloquear = no se debe calificar; advertir = calificar con alerta visible; informar = dato raro pero legítimo.
  `excepcion` solo si esperas que cargar o evaluar lance (p. ej. `JSONDecodeError`, `SinConsentimiento`).
- `alcance`: lista de fuentes consentidas (esconder una fuente = sacarla del alcance). `consentimiento`: el dict
  completo `{alcance, aceptado_en}` si quieres romperlo.

**Mutadores** (solo guardrail; `c = r["carpeta"]`; fuente = "DEC","KYC","ERP","PK","FA","CR","BA" o "pyme"):
`base.leer(c, f)` → archivo completo `{estado, motivo, partes, crudo, ...}`; `base.escribir(c, f, d)`;
`base.mutar(c, f, fn)` (fn modifica el dict); `base.poner_estado(c, f, "fallida"|"vacia", motivo, vaciar=False)`;
`base.borrar_fuente(c, f)` (queda fallida "sin_fixture"); `base.escribir_texto(c, f, "texto")` (JSON inválido);
`base.recortar_meses(c, ["2026-03", ...], fuentes=None)`; `base.escribir_expediente(c, exp)` (expediente ya armado,
forma de senales: `base.cargar(otra_carpeta)` te da uno para modificar); `base.escribir_respuestas(c, lista)` (G08:
`[{id, estado, resumen, datos?}]`, ids con marcadores `"$FILA[0]"`, `"$TODAS"`, `"$FILA_TIPO[T1]"`).
`base.cargar(c)` arma el expediente (no evalúa): sirve para mirar la forma.

Formas útiles del crudo: PK `transacciones[{id,status,created_at,amount,nullify,...}]`, `conciliaciones[...]`;
FA `resumen_mensual.data.data[{operacion,periodo,total_neto}]`, `boletas_AAAAMM.data[{monto_neto,...}]`,
`socios.data.Socios[...]`, `tgr_deuda`, `perfil.data.company`; ERP `documentos`, `pagos`, `movimientos[{fecha,monto,concepto}]`,
`cuentas`; BA `movimientos[{amount,description,post_date,pending,sender_account{holder_id}}]`, `cuentas`;
DEC `{monto_solicitado, plazo_meses, destino_fondos, deuda_financiera, cuotas_vigentes_mes}`; CR `busquedas[...]`.

## Perillas de `nuevo_set` (todas opcionales)
| Perilla | Defecto | Qué es |
|---|---|---|
| semilla | índice del set | azar de ventas y documentos; gemelos: la misma |
| rubro | comercio | comercio, almacen, panaderia, ferreteria, restaurante, servicios_ti, construccion (fija compras, gastos, ruido, share_factura y pk_share por defecto) |
| razon_social | del slug | nombre de la empresa |
| ventas | 9.000.000 | venta neta mensual real a nov-2025 (1 a 5e9) |
| tendencia | 0,06 | crecimiento anual lineal de la historia |
| estacional | "comercio" | plano, comercio, heladeria, jugueteria, cosecha, turismo, uniformes, o 12 factores ene..dic |
| ruido | del rubro | desviación mensual de las ventas |
| n_meses | 13 | meses de historia hasta nov-2026 |
| caida_trimestre | 1,0 | factor de las ventas de sep–nov 2026 |
| compras / costo / gastos | del rubro | compras/ventas, costo de venta del ERP, gastos variables/ventas |
| gastos_fijos | 0 | CLP/mes fijos |
| share_factura | del rubro | fracción de ventas con factura (el resto boletas) |
| clientes | (0,32, 0,26, 0,22, 0,20) | reparto de las ventas con factura (suma 1) |
| dias_cobro | 30 | días para cobrar facturas (desfase de caja, DSO, CxC vencidas) |
| pk_share | del rubro | fracción de las ventas cobrada por Payku |
| n_transacciones | ~40/mes | transacciones Payku totales (hasta 20.000) |
| efectivo | 0,3 | fracción de lo no-Payku que entra como depósito en efectivo |
| declarado_factor | 1,0 | ventas declaradas al SII / reales: número, `{"2026-05": 0.6}` o 13 valores (0 = no declara) |
| cuota / cuota_rel | 0 | servicio mensual de la deuda vigente (CLP o × ventas); va al ERP y al banco |
| declara_cuota | 1,0 | fracción de la cuota que declara en DEC; None = no declara el campo |
| deuda / deuda_rel | cuota × 24 | deuda financiera declarada |
| monto / monto_rel | ventas × 1,1 | monto solicitado (CLP o × ventas) |
| plazo | 24 | meses |
| destino | capital_de_trabajo | capital_de_trabajo, inversion, refinanciar (refinanciar paga la deuda declarada) |
| garantia | None | `{"valor": CLP, "tipo": "hipoteca"}` |
| saldo_banco / saldo_rel | ventas × 0,8 | saldo de la cuenta (la caja inicial de la verdad, + caja_efectivo) |
| caja_efectivo | 500.000 | caja chica del ERP |
| kyc_ok | True | |
| socio_sancionado | False | agrega un socio jurídico sancionado por la CMF |
| socios | None | `[{"nombre": "ANA PEREZ SOTO", "pct": 50, "juridica": False, "sancionado": False}, ...]` |
| sentencias | 0 | sentencias civiles contra la razón social (Croma) |
| prob_atraso | 0 | fracción de facturas de proveedores pagadas 42 días tarde |
| erp_omite_compras | False | compras del SII que el ERP no tiene |
| tgr_deuda | 0 | deuda con la TGR sin convenio |
| tgr_convenio | None | `{"total": CLP, "cuota": CLP/mes, "atrasado": bool}` (la cuota sale de la caja) |
| cedido | 0 | fracción de ventas cedida a factoring (costo 2 %/mes, glosa "descuento factoring") |
| nc_ventas / reclamadas | 0,012 / 0 | notas de crédito y facturas reclamadas sobre ventas |
| inicio_actividades | 2018-05-01 | "AAAA-MM-DD" |
| tramo_sii / observaciones_sii | 5 / "No tiene observaciones." | |
| payku_no_llega | 0 | fracción de los depósitos de Payku que va a otra cuenta (el ERP lo anota como retiro socio) |
| conceptos | None | glosas del ERP: `{"compras": "compra a credito", "cuota": "pago leasing", ...}` (llaves: compras, remuneraciones, arriendo, servicios, fijos, impuestos, pasarela, factoring, retiro, tgr, cuota) |
| eventos | () | `[{"mes": "2026-08", "monto": ±CLP, "glosa": "venta camioneta", "fuentes": ["ERP","BA"], "factura": False}]` hechos únicos del pasado |
| banco_extra | () | `[{"tipo": t, "monto": CLP>0, "mes": "AAAA-MM", "glosa": str, "en_erp": bool, "concepto_erp": str}]`; t: desembolso, cuota_oculta (mensual; `desde`/`hasta` opcionales; cuenta en el servicio real), aporte_socio, devolucion_socio, traspaso_propio, ingreso_otro, egreso_otro |
| conducta | None | `{"perfil": "impecable"|"normal"|"mala"|"fraudulenta"}` y otras llaves de verdad.CONDUCTA |
| futuro | None | solo lo ve la verdad: `{"tendencia": -0.2, "volatilidad": 1.5, "recesion": {"inicio": 2, "meses": 4, "caida": 0.3}, "pierde_cliente": {"mes": 3, "fraccion": 1.0}, "eventos": [{"mes": 6, "monto": -5e6}], "nivel_factor": 0.8}` (meses 1..12 desde dic-2026) |

`base.monto_para_dscr(objetivo, **perillas)` da el monto que deja el DSCR que ve V6 en `objetivo` (P08).

## La verdad (resumen de `verdad.py`)
Caja mes a mes 12 meses hacia adelante con 2.000 caminos de shocks comunes (AR(1), t₅), la misma identidad contable
que escribió las fuentes, la cuota nueva (2 % mensual) y el servicio real (declarado + oculto). No paga si la caja
queda bajo 0 dos meses seguidos, o por conducta (tabla `CONDUCTA`). Ojo: es casi determinista alrededor de DSCR real
1 con poca caja; para que un set sea "riesgoso" en la verdad, la economía real (no lo que ve el modelo) tiene que serlo.
