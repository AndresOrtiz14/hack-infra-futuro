# Módulo: riesgo

Claude Code carga este archivo cuando trabajas dentro de esta carpeta.

- **Dueño**: Marco
- **Qué hace**: obtiene los datos primarios de la pyme (Payku, Fapro, Croma, ERP y, desde 0.5.0, el banco por Fintoc); calcula compuertas, variables, puntaje por área con confianza, disparadores T1–T13, primera calificación (global, PD, tramo, semáforo) y la base de faltantes ordenada; después de la entrevista, rechaza con justificación o hace la segunda calificación y el filtro de calidad.
- **Estado**: pasos 1 a 9 de `MODELO.md` en código con mocks (`USE_MOCKS=1`), versión del modelo 0.5.3 (0.3.0: variables de analista, referencias CMF, pérdida esperada, 5 C y estrés; 0.4.0: variables como distribución, `estocastico.py`; 0.5.0, D-016, Danilo: el banco por Fintoc, filtro con Payku o el banco, lo que falta por la pyme baja el global, calzar con el SII suma; 0.5.1, D-017, Danilo: `scorecards.json` calibrado con 93 mil pymes sintéticas (`pruebas/riesgo/calibrar.py`), tramos y PD sin cambio; 0.5.2, D-019, Marco: sobre esa calibración, topes de capacidad de pago y caída de ventas, castigo de una fuente sin conectar (T12), historia corta sin ceros y con menos confianza, con `tests/test_consistencia.py`; 0.5.3, D-020, Marco: correcciones del estrés de V6 con 500 datasets, `estres/` y `tests/test_053.py`: servicio de la deuda simétrico y leído también del banco, tope `no_cubre_cuota` proporcional al DSCR y sin aplicar si la caja paga el déficit con holgura, datos malos que ya no botan el modelo y entrevista que valida ids y datos). Los clientes reales están escritos pero **no se han probado contra las APIs reales**. Faltan: la histéresis de 30 días, los bancos con más chance (D-014) y acordar con Danilo el contrato de `shared/CONTRATOS.md`.
- **Lenguaje**: Python 3.9+, solo biblioteca estándar (D-015, propuesta).
- **Diseño**: `MODELO.md` (modelo completo), `ARQUITECTURA.md` (obtención y capas) y `VARIABLES.md` (inventario de variables).

## Lo que expone (único punto de entrada: `__init__.py`)

| Función | Recibe | Devuelve | Notas |
|---|---|---|---|
| `armar_expediente(pyme, *, consentimiento, declarado=None, kyc=None, conexiones=None, corte=None, usar_mocks=None)` | `pyme` = `{rut, razon_social, slug}`; `consentimiento` = `{alcance: [fuentes], aceptado_en}` (obligatorio; un alcance vacío no consulta nada) | expediente: `{id, version, corte, periodo, pyme, consentimiento, fuentes: {DEC, KYC, ERP, PK, FA, CR, BA}, trace}` (`BA` es opcional: `FUENTES_OPCIONALES`; sin fixture queda `fallida` con `sin_fixture` y no invalida el expediente); cada fuente trae `{estado, motivo, partes, crudo, mock}` | sin consentimiento o sin alcance lanza `SinConsentimiento`; con mocks lee `demo/fixtures/pymes/<slug>/<fuente>.json`, pero `declarado` y `kyc`, si vienen, reemplazan al fixture; una fuente que falla o pasa de 3 min queda `fallida` sin botar el expediente |
| `evaluar_pyme(expediente, scorecards=None)` | el expediente | `{version_modelo, version_scorecards, expediente_id, corte, estado: calificable \| sin_calificacion, compuertas, fuentes, variables, areas, disparadores, calificacion, informe, faltantes, requiere_entrevista, indicadores_estandar, cinco_c, estres}` | función pura; lanza `ExpedienteInvalido` (o `SinConsentimiento`) si falta algo o el `corte` es inválido. `faltantes` va ordenada por `prioridad`. Con una compuerta caída: semáforo rojo, sin global y `disparadores: []` |
| `aplicar_respuestas(evaluacion, respuestas, *, expediente=None, scorecards=None)` | la salida de `evaluar_pyme` y `[{id, estado: explicada\|contradicha\|sin_respuesta\|dato_aportado, resumen, datos?}]` | `{estado: rechazado \| segunda_calificacion, justificacion, faltantes, areas, calificacion, filtro, salidas: {pyme: {informe, que_pulir, justificacion}, banco: ficha \| None}, compuertas, fuentes, recalculada, avisos, respuestas_ignoradas, version_modelo, expediente_id, indicadores_estandar, cinco_c, estres}` | las filas que no vienen quedan `sin_respuesta`; `datos` (monto_solicitado, plazo_meses, destino_fondos, deuda_financiera, cuotas_vigentes_mes, garantia_valor, garantia_tipo) se mezclan en DEC y se reevalúa si viene `expediente` (no lo modifica); un estado inválido lanza `ValueError` |
| `Conexiones` | credenciales del equipo y de la pyme | — | `Conexiones.desde_entorno(...)` lee las variables de abajo |

## Formas que cruzan el módulo
- **Variable**: `{codigo, area, grupo: area|cruces|calidad, valor | null, unidad, fuente, calidad: verificado|declarado|derivado, motivo_sin_dato, falta_castiga}`. Los sí/no van como 0/1; `destino_fondos` es texto. `falta_castiga` (0.5.0): true si no hay dato porque la pyme no conectó la fuente (ni su alternativa: Payku ↔ banco) o no declaró algo.
  - 0.5.0: `fuente` puede traer `BA` (flujo, caja y egresos sin ERP salen del banco). Cruces nuevos `x_banco_vs_sii`, `x_banco_vs_sii_max_mes` y `x_payku_llega_al_banco`. Variable nueva `coherencia_con_sii` (fracción, área flujo de caja) con `chequeos` (cuántos cruces con el SII se pudieron hacer).
  - Opcional desde 0.4.0, solo en `cobertura_cuota` y `ventas_cv_robusto`: `distribucion | null` y `motivo_sin_distribucion | null`. El `valor` sigue siendo el punto que puntúa; la distribución no cambia tramos ni disparadores.
  - `cobertura_cuota.distribucion`: `{metodo: "montecarlo_bloques", granularidad: "mes", n_obs, bloque_meses, horizonte_meses, n_simulaciones, semilla, nivel_ic, p10, p50, p90, ic90: [p5, p95], prob: {bajo_1, bajo_1_25}, estres: {caida_ventas, alza_tasa_anual, p10, p50, p90, ic90, prob: {bajo_1, bajo_1_2, bajo_1_25}} | null, suficiente: true, nota}`. Cada escenario arma `horizonte_meses` meses con bloques circulares del flujo antes de la deuda (flujo del ERP + pagos financieros) y DSCR = media / (cuota nueva + cuotas vigentes); el estrés resta 20 % de las ventas del mes × margen bruto y usa la cuota con tasa +2 pp. Con menos de `min_obs.montecarlo` (12) meses de movimientos: `null` y `motivo_sin_distribucion` = `menos_de_12_meses_de_flujo (n)`.
  - `ventas_cv_robusto.distribucion`: `{metodo: "bootstrap_bloques", granularidad, n_obs, bloque_meses, n_simulaciones, semilla, nivel_ic, p10, p50, p90, ic90, suficiente}`.
  - `ventas_equilibrio_cuota` (CLP/mes, DSCR = 1) trae `detalle`: `{ventas_necesarias: {dscr_1, dscr_1_25}, ventas_mediana, ventas_media, brecha_vs_mediana: {dscr_1, dscr_1_25} (positiva = falta vender), margen_contribucion, cuota_total}` | null.
  - Parámetros en `scorecards.json` → `estocastico` (semilla 20261206, n_sim 10.000, n_boot 2.000, bloques de 3 meses, horizonte 12, mínimos). Misma entrada y semilla, mismo resultado; otra semilla mueve las probabilidades ±0,02.
- **Area**: `{area, peso_global, puntaje | null, puntaje_ajustado | null (con castigos, mínimo 0), castigo, sin_dato, cobertura, calidad, confianza, aportes: [{codigo, valor, calidad, indice_tramo, puntos, puntos_max, mejora_posible: {hacia: subir|bajar, limite, puntos} | null}], variables_sin_dato: [{codigo, motivo, peso, castiga}], cobertura_castiga}` (0.5.0: `cobertura_castiga` = fracción del peso que no falta por la pyme).
- **Faltante** (fila de la base): `{id, area (o varias), tipo, disparador: G1|G2|G3|cobertura|T1..T13, variable | null, evidencia: {fuente, valor, referencia} (T1 suma `distribucion`: `{metodo: "bootstrap_dias_payku", granularidad: "dia", n_obs (días), meses, n_simulaciones, semilla, nivel_ic, punto, ic90, p50, prob: {sobre_1_1, sobre_1_25}, umbral, prob_sobre_umbral} | null`, y el texto de `valor` dice "cociente 1,31 (IC 90 % 1,21 a 1,40), P(cociente > 1,25) = 83,6 %"), severidad: alta|media|baja|siempre (T11), impacto_puntos | null, pregunta_objetivo, accionable, estado, prioridad}`; después de la entrevista suma `resumen` e `impacto_inicial`. Ids estables: `T1-2026-03-06` (meses), `T10`, `T12-FA`, `T12-cobros` (0.5.0: ni Payku ni el banco), `G1-kyc`, `area-<area>`. 0.5.0: T1 por el banco trae `evidencia.fuente: "BA+FA"`, `variable: "x_banco_vs_sii"` y `distribucion: null`.
- **Disparador**: `{id: T1..T13, nombre, regla, activo, valor (texto legible), severidad, tipo, area, variable, filas: [ids]}`; siempre los 13.
- **Calificación**: `{global | null, confianza_global, pd | null, tramo: bajo|medio|alto | null, semaforo: verde|amarillo|rojo, motivos, cmf, perdida_esperada, global_con_datos, cobertura_datos, global_sin_tope, topes: [{id, global_max, motivo}]}`. 0.5.0: `global_sin_tope` = mín(`global_con_datos`, c × `global_con_datos` + (1 − c) × piso (`calificacion.faltas.piso`: 60 desde 0.5.1)), c = `cobertura_datos`. 0.5.2: `global` = mín(`global_sin_tope`, `global_max` de los topes activos: `no_cubre_cuota`, `capacidad_sin_verificar`, `ventas_en_caida`); la PD y el tramo salen de `global`. También en 0.5.2: castigo de una fuente sin conectar (T12, `castigos.fuente_faltante` al área de la fuente), series desde el primer mes con datos y confianza de las áreas de flujo × meses / 12 (`historia`).
- **Filtro** (0.5.0): `scorecards.json` → `filtro.fuentes_requeridas` (FA, CR) y `filtro.al_menos_una_de` ([PK, BA]); motivo "ninguna fuente de cobros conectada (PK o BA)".
  - `cmf`: `{pi_estandar, columna: sin_garantia|ptvg_hasta_100|ptvg_sobre_100, sensibilidad: [{escenario, pi}], categoria_equivalente: A1..B4 | null, nota}`. Sensibilidad: mora 1–29, 30–59 y 60–89 en la misma columna y, si no la tiene, "con garantía real, PTVG <= 100 %". Supone 0 días de mora (sin informe de deuda de la CMF). No cambia la PD.
  - `perdida_esperada`: `{pd, lgd, lgd_fuente, ead, el_clp, el_pct, nota}`; EL = PD × LGD × EAD, EAD = monto solicitado, LGD de referencia 0,45 (Basilea; PDI de la CMF por verificar).
- **Indicador estándar** (`estandar.py`): `{codigo, nombre, cinco_c: capacidad|caracter|capital|colateral|condiciones, valor | null, unidad, umbral (texto), lectura: sano|medio|alerta|sin_dato, motivo_sin_dato, fuente}`. No suma al puntaje.
- **5 C**: `[{c, cobertura: alta|media|baja (fracción de sus indicadores con dato: >= 0,67 alta, >= 0,34 media), lectura: sano|medio|alerta|sin_dato (la peor con dato), conteo: {sano, medio, alerta}, indicadores: [codigos], falta}]` en orden capacidad, carácter, capital, colateral, condiciones.
- **Estrés**: `{supuestos: {caida_ventas, alza_tasa_anual, dscr_minimo, fuente}, dscr_base, dscr_estresado, pasa: bool | null, prob_bajo_1 | null, prob_bajo_minimo | null, metodo_prob: "montecarlo_bloques" | null}` (pasa = DSCR estresado puntual >= 1,2; las probabilidades salen de `cobertura_cuota.distribucion.estres` y no cambian `pasa`).
- **Ficha del banco**: `{expediente_id, corte, version_modelo, calificacion, areas, dudas, informe, cmf, perdida_esperada, cinco_c, indicadores_estandar, estres, capacidad_pago, fuentes, nota}`.
  - `capacidad_pago`: `{dscr, prob_no_cubre_cuota, prob_bajo_1_25, dscr_p10, dscr_p50, dscr_p90, prob_no_cubre_cuota_estresada, metodo, n_simulaciones, semilla, motivo_sin_distribucion, equilibrio (el detalle de ventas_equilibrio_cuota)}` | null sin DSCR.
- **Informe de la pyme** (`salidas.pyme.informe`): lo de Croma más filas `{id: CMF-..., area, fuente: "CMF cap. B-1", tipo: sensibilidad_cmf, texto, pi, accionable}` ("con 1 día de mora tu PD estándar sube de 4,91 % a 22,93 %…"), y desde 0.4.0 `{id: MC-cuota, tipo: probabilidad_cuota, texto, prob, accionable: true}` ("en X de cada 100 escenarios… el flujo no alcanza para la cuota") y `{id: EQ-cuota, tipo: equilibrio_cuota, texto, ventas_necesarias, accionable: true}` ("necesitas vender V M al mes… hoy vendes M M"). Van en los dos caminos (rechazado y segunda calificación).
- **Informe**: sanciones y sentencias de Croma (`{id, area, fuente, tipo, rol, exacta, fecha, referencia, resultado, texto, accionable: false}`); no son preguntas.
- **Justificación del rechazo**: `[{condicion, fila_id, area, variable, evidencia, estado, que_aportar}]`, armada desde la base.
- **Estrés** (`estres/`, 0.5.3): 500 datasets sintéticos (`resultados/estres/datos/`, 250 de guardrail y 250 de precisión) con su verdad estructural en `meta.json`. `python3 estres/correr_estres.py` corre contra la copia fija de V6 (0.5.2, e6bf4a1); con `ESTRES_MODELO=actual`, contra el árbol de trabajo. `python3 estres/contraste.py --resumen` imprime el contraste. `estres/guardrails.py` es un prototipo de avisos fuera del modelo.
- **Castigos**: solo las dudas y confirmaciones castigan su área (alta 10, media 5, baja 2); los `dato_faltante` (T11, T12, G*, cobertura) no, porque ya bajan la confianza. Explicada recupera 50 %, contradicha sube 50 %, dato_aportado cierra; T6 (verificado por la TGR) no cambia.
- **Contrato con Danilo**: esta salida todavía no es la de `shared/CONTRATOS.md` (`evaluarPyme` con puntaje 0-1.000). Falta acordarlo entre los dos.

## Estructura

```
__init__.py        punto de entrada
comun.py           estados, fuentes, RUT, nombres y personas de Fapro (lo comparten obtención y evaluación)
obtencion/         llamadas a las fuentes (lo único que toca la red)
  http.py          timeout 60 s, 2 reintentos, trace con RUT y correos enmascarados
  payku.py         GET /transaction paginado, POST /conciliation en ventanas de 30 días
  fapro.py         login de 9 h, enrolamiento con Clave SII (no se guarda), 19 partes + 12 meses de boletas
  croma.py         sanciones CMF y sentencias PJUD por nombre, caché de 7 días, reserva de cuota
  erp.py           interfaz AdaptadorERP al modelo común (faltan los adaptadores reales de SUCY y HiGestio)
  fintoc.py        0.5.0: movimientos de la cuenta (300 por página, hasta 30 páginas) y la cuenta, número enmascarado
normalizar.py      crudo -> números (CLP, fracciones, 12 meses)
compuertas.py      G1 identidad, G2 socios, G3 historia
variables.py       variables de VARIABLES.md, cruces y calidad del dato
scorecard.py       puntaje 0-100 por área, cobertura, calidad y confianza
scorecards.json    tramos (con "fuente"), pesos, umbrales T1–T13 (T5 con `mad_escala`), castigos, calificación (LGD), estrés, estocástico, tablas CMF B-1, estándar, entrevista y filtro
disparadores.py    T1–T13 (los 13 siempre), filas de la base y el informe de Croma
calificacion.py    puntaje ajustado por castigos, global, PD logística, tramo, semáforo, referencias CMF y pérdida esperada
estocastico.py     variables como distribución: Monte Carlo por bloques del DSCR, punto de equilibrio, CV robusto, bootstrap de T1
estandar.py        indicadores estándar de un analista y las 5 C (para el informe y la ficha; no suman puntaje)
faltantes.py       forma de una fila, castigo base, prioridad y orden
evaluar.py         une las capas (pasos 1 a 7)
entrevista.py      revisión de §8, rechazo justificado, segunda calificación, filtro y salidas (pasos 8 y 9)
tests/             python3 -m unittest discover -s modules/riesgo/tests
```

## Depende de
- Módulos: ninguno.
- Sistemas externos: Payku, Fapro, Croma, Fintoc y el ERP de la pyme. Variables de entorno: `PAYKU_BASE_URL`, `FAPRO_EMAIL`, `FAPRO_PASSWORD`, `CROMA_API_KEY`, `CROMA_CACHE`, `FINTOC_BASE_URL`, `FINTOC_SECRET_KEY`, `USE_MOCKS`. El token de Payku, la Clave SII, el adaptador del ERP y el `link_token` y la cuenta de Fintoc son de cada pyme y se pasan en `Conexiones`.

## Mock
- Con `USE_MOCKS=1` (por defecto), cada fuente responde desde `demo/fixtures/pymes/<slug>/`.
- La Panadería Los Aromos se regenera con `python3 demo/fixtures/pymes/generar_panaderia.py`. Declara 6 M de deuda financiera y 180 mil al mes por el leasing de un horno (visible en el ERP como "cuota leasing horno"), sin garantía.
- Respuestas de la entrevista para el demo (escritas a mano, no las genera el script): `respuestas-buenas.json` (respuestas coherentes con los datos) y `respuestas-malas.json` (una respuesta que contradice los datos). El resultado de cada escenario no se documenta aquí: se obtiene corriendo el modelo (pruebas ciegas).

## Supuestos por verificar
- El mapeo de las casillas del F29 no está hecho, así que `f29_al_dia` siempre queda sin dato.
- Las ventas declaradas suman el resumen mensual de Fapro y las boletas. Falta confirmar que el resumen no incluya ya las boletas.
- Payku se compara con el SII dividiendo por 1,19 (IVA). Las ventas exentas bajan el cociente.
- La paginación de los documentos de venta y compra de Fapro no está confirmada.
- Umbrales, castigos, pendiente de la PD (0,08) y tramos (75/50) son iniciales, sin calibrar. Los de 0.3.0 son rangos de mercado de la investigación; los marcados "por verificar" no tienen fuente primaria.
- El EBITDA proxy y el DSCR clasifican los egresos del ERP por palabras del `concepto` (compra, impuesto, financiero, operativo). Falta una categoría de gasto en el modelo común.
- La LGD de 45 % es Basilea, no la PDI de la CMF para genéricas (imagen en la hoja 14 del cap. B-1, por leer a mano).
- `crecimiento_anual` necesita 24 meses; hoy se normalizan 12.
- Con 12 meses el Monte Carlo por bloques (4 bloques de 3) es orientativo y tiende a quedar angosto. No supone ninguna distribución, pero repite los meses observados: no ve escenarios peores que los vividos. El estructural (t₅, parámetros inciertos) quedó para después (propuesta §5).
- `normalizar` agrega `pk.cobrado_dias_mes` (montos por día con cobros) y `erp.meses_con_movimientos`.
- 0.5.0 (por calibrar con datos reales): los topes del banco contra el SII (T1: 1,20 en 12 meses y 1,40 en un mes; piso de coherencia 0,70), el piso del global y el peso de `coherencia_con_sii` (0.5.1 los calibró a 60 y 6 con datos sintéticos). Con la población sintética las pymes honestas quedan en 0,97–1,00 y las que esconden ventas en 1,19–1,30, pero el banco real trae más ruido.
- 0.5.1: los pesos se calibraron contra una verdad que inventamos (`generar_poblacion.prob_no_pago`, 17 % no paga). Lo robusto es el orden (gana en 30 de 30 verdades perturbadas); el nivel de la PD no, y por eso los tramos y la PD siguen anclados en la CMF. La calibración completa, con tramos y PD, está en `pruebas/riesgo/scorecards-calibrado-completo.json`.
- 0.5.0: los préstamos se reconocen por palabras de la glosa (préstamo, desembolso, crédito comercial, línea de crédito) y los traspasos propios por el RUT de la contraparte. El cliente de Fintoc no se ha probado contra la API real. La Panadería Los Aromos todavía no trae `ba.json`.

## Reglas locales
- Solo `obtencion/` toca la red. Las demás capas son puras: no leen el reloj, el entorno ni la red.
- No importar archivos internos de otros módulos.
- Nunca guardar la Clave SII ni datos de clientes o proveedores de la pyme en las variables.
