# Modelo de evaluación de riesgo por pyme

Autor: Marco. Estado: **estructura propuesta para revisar**. Las etapas 0 a 9 ya están en código con mocks (cada etapa dice dónde); los umbrales y castigos son iniciales, en `scorecards.json`.
Base: D-013 (puntaje por áreas) y D-014 (el banco ve lo que la pyme decidió compartir). Las variables y sus fuentes están en [`VARIABLES.md`](VARIABLES.md). Se supone que los datos de Croma y Fapro sí se pueden obtener.
Diagrama general en imagen: [`diagramas/modelo-general.png`](diagramas/modelo-general.png).

## En corto
1. Se juntan las fuentes de la pyme y se normalizan.
2. Las compuertas deciden si se puede calificar.
3. Se calcula un puntaje por área, de 0 a 100, con su confianza.
4. Los cruces entre fuentes y los umbrales generan **dudas**.
5. Sale la primera calificación: puntaje global, probabilidad de incumplimiento, tramo y el semáforo "¿lista para pedir crédito?".
6. Todo lo que falta o no calza va a la **base de faltantes**. Un agente la lee y **genera las preguntas** de la entrevista de voz.
7. Después de la entrevista se revisa si los datos quedaron **satisfactoriamente recopilados**. Si sí, se recalcula (segunda calificación) con la regla **explica, no borra**. Si no, el perfil se **rechaza con la justificación** de por qué.
8. El filtro de calidad decide qué va al informe de la pyme y qué a la ficha del banco.

> **0.5.0 (D-016: lo decidió Danilo el dom 06-12 a las 05:15 con Marco durmiendo; Marco lo revisa).** Cuatro cambios:
> 1. **El banco por Fintoc** entra como fuente opcional `BA` (`obtencion/fintoc.py`, `normalizar.banco`): entradas, salidas, flujo, abonos de Payku y depósitos en efectivo por mes, sin los traspasos entre cuentas de la misma pyme ni los desembolsos de préstamos. Sin ERP, el flujo, la caja y los egresos salen del banco.
> 2. **El filtro** pide el SII, Croma y al menos una fuente de cobros reales: Payku **o** el banco. Antes pedía ERP, Payku, SII y Croma. Sin ERP ya no se excluye: baja el global (punto 3).
> 3. **Lo que falta por la pyme baja el global.** Si no conectó una fuente (ni su alternativa) o no declaró algo, el global baja hacia un piso de 40 en proporción al peso de lo que falta (§1.6). Nunca sube a quien ya está bajo el piso. Lo que no existe aunque las fuentes estén (no vende a crédito, F29 sin mapear) no castiga.
> 4. **Calzar con el SII suma.** `coherencia_con_sii` (peso 3 en flujo de caja) es la fracción de los cruces con el SII que calzan: Payku, ERP, compras y banco, con los mismos topes que activan T1–T3. T1 también compara el banco con el SII cuando Payku no está o no muestra la diferencia.
>
> Con la población sintética de 150 pymes (`pruebas/riesgo/validar_poblacion.py`): llegan al banco 72 → 103, Spearman PD vs. verdad 0,68 → 0,71, AUC 0,58 → 0,62. Sin ERP el global medio bajó de 82,7 a 72,5.

> **0.5.1 (D-017: pedido por Danilo el dom 06-12 con Marco durmiendo; Marco lo revisa). Pesos calibrados con 93 mil pymes sintéticas.** `pruebas/riesgo/calibrar.py` ajusta pesos de áreas y variables, castigos, piso y los cortes de la volatilidad de ventas para que el global ordene mejor a las que no pagan, contra la verdad de `generar_poblacion.prob_no_pago`. Prueba cada cambio con 60 mil pymes (*entrenar*), decide qué queda con otras 20 mil (*validar*) y mide una sola vez al final con 18.609 que nunca vio (*test*). No se mueven los cortes con sentido financiero o regulatorio (DSCR, deuda/EBITDA, DPO, antigüedad, HHI, coherencia con el SII) ni los tramos y la PD: el nivel de la PD no se puede medir con datos inventados, así que sigue anclado en la CMF.
>
> | Qué | 0.5.0 | 0.5.1 |
> |---|---|---|
> | Pesos de las áreas (de 100) | flujo 30 · uso de fondos 25 · industria 15 · gestión 10 · identidad 20 | 26,12 · 24,48 · 16,32 · 5,22 · 27,86 |
> | Castigo por duda alta / media / baja | 10 / 5 / 2 | 20 / 6,4 / 2 |
> | Piso cuando falta lo de la pyme (§1.6) | 40 | 60 |
> | Suben | | `coherencia_con_sii` 3 → 6; `pct_atraso_30d`, `deuda_tgr`, `convenio_tgr_atrasado`, `concentracion_cliente_top1` 2 → 3,2; `facturas_propias_cedidas` 1 → 1,6 |
> | Bajan | | `ventas_tendencia` 3 → 1,8; `orden_contable` 3 → 1,8; `meses_sin_ventas`, `cobertura_cuota_estresada`, `deuda_financiera_ebitda`, `uso_erp` 2 → 1,2; `dso`, `cxc_vencidas`, `dias_atraso_prov` 1 → 0,6 |
> | Cortes de `ventas_volatilidad` | 0,20 / 0,40 | 0,12 / 0,24 |
> | Tramos, pendiente y ancla de la PD | 75 / 50 · 0,08 · 4,91 % | sin cambio |
>
> Con las 18.609 pymes de *test*: AUC esperado 0,692 → 0,723 (el techo, ordenando con la probabilidad real, es 0,755), AUC con quién no pagó 0,697 → 0,730, Spearman PD vs. verdad 0,72 → 0,86. Gana en 30 de 30 verdades perturbadas (cada coeficiente de la verdad × 0,5–1,5): +0,022 a +0,037 de AUC. Con el flujo completo de 150 pymes (`validar_poblacion.py`, `reporte-v051.md`): Spearman 0,71 → 0,83, AUC de la primera calificación 0,62 → 0,66 y de la segunda (las que llegan al banco) 0,58 → 0,67. La panadería del demo pasa de 67,1 (PD 3,5 %) a 61,6 (PD 5,3 %): sigue medio y amarilla, porque sus dos dudas altas ahora restan 20 cada una; con las respuestas buenas queda en 66,1, medio y verde.
>
> **Abierto para Marco:** con los tramos 75/50, 3.417 de las 7.105 pymes de *test* cuyo flujo no cubre la cuota (DSCR < 1) quedan en tramo bajo (en las 150: 22 de 53), y la PD media da 1,7 % contra 16,9 % de la verdad sintética. La calibración completa pone los tramos donde la PD cruza la PI de la CMF al día (4,91 %) y con mora 1–29 (22,93 %): 88,1 / 72,8, pendiente 0,114 y ancla 11 %. Así quedan 46 en vez de 3.417 y el error de la PD baja de 15 a 0,7 puntos, pero la PD queda pegada a una verdad que inventamos (17 % no paga) y la panadería del demo queda en tramo alto, roja, con PD 52 %. Está en `pruebas/riesgo/scorecards-calibrado-completo.json`; para medirla: `RIESGO_SCORECARDS=pruebas/riesgo/scorecards-calibrado-completo.json RIESGO_ETIQUETA=completo python3 pruebas/riesgo/validar_poblacion.py`. Cómo rehacer la calibración: docstring de `pruebas/riesgo/calibrar.py`.
>
> **También abierto:** la cobertura de un área depende de los pesos. Con `concentracion_cliente_top1` en 3,2, una pyme que vende solo con boleta (sin concentración de clientes, que no existe) baja en industria de 44 % a 39 % de cobertura. Queda bajo el mínimo de 40 % y sale la fila `area-industria_y_negocio`, una pregunta que la pyme no puede contestar. Le pasa a la panadería que arma el analista con los adaptadores (63,8 → 62,9), no a la de `demo/fixtures`. La población sintética no trae pymes que vendan solo con boleta, así que la calibración no lo vio. En las 150 pymes, 0.5.1 no agrega ninguna fila `area-` y saca 24 de gestión. Arreglado el 06-12 en `evaluar.py`: si todo lo que le falta al área no existe para el negocio (`castiga` falso), no se abre la fila; el área sigue sin dato y fuera del global. Con eso la panadería del analista vuelve a cerrar la entrevista en verde (65,6). Queda por decidir si lo que no existe debería contar para la cobertura.

> **0.5.3 (D-020, Marco, dom 06-12): correcciones del estrés de V6 con 500 datasets** (`modules/riesgo/estres/`; los sets están en `resultados/estres/datos/`). Contra la verdad estructural (caja a 12 meses), en los 250 sets completos: **AUC 0,75 → 0,86**, Spearman 0,49 → 0,64, verdes falsos 3 → 0, gemelos bien ordenados 33 → 40 de 77; excepciones sin control con datos corruptos 14 → 5 (las 5 que quedan son el `ValueError` documentado de un estado inválido en la entrevista). Los 145 tests anteriores y las 31 revisiones de la panadería siguen en verde; `tests/test_053.py` suma 15.
> 1. **Capacidad de pago simétrica** (`variables.py`): el servicio de la deuda vigente es el mayor entre lo declarado, los pagos financieros del ERP y los del banco (glosas de cuota, leasing, interés). Antes el numerador sumaba de vuelta los financieros del ERP y el denominador usaba lo declarado: declarar menos subía el DSCR, y la deuda que solo pagaba el banco no se veía. "Compra a crédito" es compra, no pago financiero (inflaba el DSCR de 1,03 a 4,88).
> 2. **Tope `no_cubre_cuota` proporcional y con caja** (`calificacion.topes`): el máximo es 49,9 × DSCR (piso 0,4 → 20), así que bajo el tope se conserva el orden por capacidad de pago (antes todo empataba en 49,9); y no se aplica si la caja, sin los préstamos de los últimos 3 meses, paga el déficit de todo el plazo y aún deja 3 meses de egresos. Sin flujo verificable (`capacidad_sin_verificar`) el máximo baja a 20: esconder el ERP y el banco no puede quedar mejor que mostrar un flujo corto. **La panadería del demo sigue roja** (global 40,1 en vez de 49,9; DSCR 0,80 y su caja no alcanza con holgura).
> 3. **Datos malos que botaban o distorsionaban** (`normalizar.py`, `scorecard.py`, `obtencion`): "inf" y NaN no son montos; el plazo acepta "24 meses" y descarta lo que no está entre 1 y 360; `nullify`, `overdue_count`, `tipo` "Venta" y `tramo` como texto ya no botan; `has_tgr_agreement` "false" ya no borra la deuda TGR; `kyc_ok` "true" cuenta como sí; Fapro con `partes: {}` deduce las partes del crudo; un fixture con JSON roto deja la fuente `fallida` (`fixture_invalido`).
> 4. **Entrevista** (`entrevista.py`, `scorecards.json` → `entrevista.limites_datos`): con un id repetido vale la primera respuesta; un id que no es fila de la base no aporta datos; los datos se validan (plazo hasta 120 meses, monto desde 500 mil, montos no negativos) y los inválidos se ignoran con aviso, así un plazo de 600 meses ya no levanta el tope; `dato_aportado` sin datos válidos cuenta como `explicada`.
>
> **Abierto (0.5.3):** (a) con la deuda leída del banco aparece un incentivo nuevo: esconder el banco sube la nota en los sets con deuda que solo está ahí (de ~30 a ~85); en V6 esos sets ya quedaban así mostrándolo. Arreglarlo pide el informe de deudas de la CMF o exigir el banco cuando hay deuda declarada. (b) T1 salta sin subdeclaración en servicios y construcción (desfase de cobro) y T4 con estacionalidad. (c) Los eventos únicos todavía mueven el flujo promedio (P03, AUC 0,63). (d) G1 no compara el RUT entre fuentes.

> **0.5.2 (D-019, Marco, dom 06-12): reglas de analista sobre la calibración de 0.5.1.** Responde al "abierto para Marco" sin tocar tramos ni PD: el promedio compensatorio dejaba en tramo bajo a pymes cuyo flujo no cubre la cuota, y eso un analista no lo firma. Cuatro cambios, todos en `scorecards.json`:
> 1. **Topes** (`calificacion.topes`, §1.6): no cubrir la cuota (P(DSCR < 1) > 50 %) o no poder verificarlo (sin ERP ni banco) deja el global en 49,9 como máximo; ventas en caída (T4), en 74,9. Van después del piso y miran datos, no dudas: la entrevista no los quita.
> 2. **Esconder una fuente no conviene**: una fuente esperada sin conectar (T12) resta `castigos.fuente_faltante` a su área, además de bajar la confianza.
> 3. **Historia corta sin ceros**: las series parten en el primer mes con datos (`normalizar.recortar_historia`, incluye el banco) y la confianza de flujo y capacidad de pago se multiplica por meses / 12 (`historia`).
> 4. La calificación trae `global_sin_tope` y `topes`, para explicarle a la pyme qué la frena.
>
> Se descartó imputar un puntaje a las áreas sin dato (era de la rama de Marco): el piso de 0.5.0 ya cobra lo que falta por la pyme. Pruebas: `tests/test_consistencia.py` (invariancia, monotonía, degradación e historia).

## Diagrama general

```mermaid
flowchart TD
  classDef ext fill:#eceff1,stroke:#607d8b,color:#263238
  classDef danilo fill:#e3f2fd,stroke:#1e88e5,color:#0d47a1
  classDef marco fill:#e8f5e9,stroke:#43a047,color:#1b5e20
  classDef guard fill:#ffebee,stroke:#e53935,color:#b71c1c
  classDef persona fill:#fff8e1,stroke:#f9a825,color:#5d4037
  classDef agente fill:#f3e5f5,stroke:#8e24aa,color:#4a148c
  classDef base fill:#fffde7,stroke:#fbc02d,color:#5d4037

  subgraph S0["0 · Fuentes de la pyme (cada una con estado: conectada, vacía o fallida)"]
    ERP["ERP por API<br/>conector genérico<br/>documentos, pagos, cuentas, movimientos"]:::ext
    PK["Payku<br/>cobros y conciliación"]:::ext
    FA["Fapro<br/>SII: ventas, compras, F29, socios,<br/>representantes, TGR, cesiones"]:::ext
    CR["Croma<br/>sanciones CMF y sentencias"]:::ext
    BA["Banco por Fintoc (opcional)<br/>entradas, salidas, abonos de Payku,<br/>sin traspasos propios ni préstamos"]:::ext
    KYC["KYC<br/>representante"]:::ext
  end

  CONS{"Consentimiento<br/>de la pyme"}:::guard

  subgraph S1["1 · Normalización"]
    NORM["montos y % de texto a números · series de 12 meses<br/>desde el primer mes con datos (sin ceros antes)<br/>casillas del F29 a conceptos · terceros solo agregados"]:::marco
  end

  subgraph S2["2 · Compuertas duras"]
    G1{"kyc_ok y<br/>representante vigente"}:::guard
    G2{"socios disponibles<br/>(leídos o confirmado que no hay)"}:::guard
    G3{"6 meses o más de datos y<br/>una serie de ventas verificable (PK o FA)"}:::guard
  end
  SINCAL["Sin calificación<br/>con lo que falta"]:::persona

  subgraph S3["3 · Variables (VARIABLES.md)"]
    VAR["por área + cruces + calidad del dato<br/>coherencia con el SII: Payku, ERP, compras y banco<br/>falta_castiga: lo que no conectó o no declaró la pyme"]:::marco
    IND["Indicadores estándar y 5 C<br/>DSCR, deuda/EBITDA, márgenes,<br/>DSO, DPO, concentración"]:::marco
  end

  subgraph S4["4 · Puntaje por área, 0 a 100, con su confianza (pesos calibrados 0.5.1)"]
    A1["Flujo de caja<br/>peso 26,12 · confianza × meses / 12"]:::marco
    A2["Uso de fondos y<br/>capacidad de pago · peso 24,48<br/>confianza × meses / 12"]:::marco
    A3["Industria y negocio<br/>peso 16,32"]:::marco
    A4["Gestión y visión<br/>peso 5,22"]:::marco
    A5["Identidad y socios<br/>peso 27,86"]:::marco
  end

  subgraph S5["5 · Cruces y umbrales"]
    DUD["Dudas<br/>castigo alta 20 · media 6,4 · baja 2<br/>fuente sin conectar (T12) −15 a su área"]:::marco
    EST["Estrés EBA<br/>ventas −20 % · tasa +2 pp<br/>DSCR estresado"]:::marco
    TRIG["Disparadores T1 a T13<br/>T1 Payku o banco sobre SII · T2 ERP frente a SII<br/>T3 deuda oculta · T4 caída de ventas · T5 mes atípico<br/>T6 deuda TGR · T7 atraso a proveedores · T8 factoring<br/>T9 concentración · T10 cobertura de cuota<br/>T11 monto, plazo o destino sin declarar<br/>T12 fuente sin conectar (Payku y banco como grupo) · T13 contradicción interna"]:::guard
  end

  subgraph S6["6 · Primera calificación"]
    GLOB["Global = Σ peso × puntaje<br/>ajustado por confianza<br/>lo que falta por la pyme lo acerca al piso 60"]:::marco
    TOPE{"Topes de analista<br/>P(DSCR < 1) > 50 % o sin flujo verificable: ≤ 49,9<br/>ventas en caída (T4): ≤ 74,9"}:::guard
    PD["PD logística<br/>tramo medio anclado a 4,91 % (CMF)"]:::marco
    SEM["Tramo y semáforo<br/>¿lista para pedir crédito?"]:::marco
    CMF["Referencia CMF B-1<br/>PI estándar, categoría A1–B4<br/>EL = PD × LGD × EAD"]:::marco
  end

  ACT{"¿Hay filas en la<br/>base de faltantes?"}:::guard

  subgraph S7["7 · Entrevista"]
    BASE[("Base de faltantes<br/>id, área, tipo, variable, evidencia,<br/>severidad, impacto, pregunta_objetivo, estado<br/>ordenada por prioridad")]:::base
    AG["Agente de preguntas<br/>redacta 3 a 5 preguntas"]:::agente
    VOZ["Entrevista de voz<br/>ElevenLabs"]:::danilo
    RESP["Respuestas estructuradas<br/>explicada, contradicha o sin respuesta"]:::danilo
  end

  SAT{"¿Datos recopilados<br/>satisfactoriamente?<br/>filas altas resueltas · T11 aportado<br/>sin contradicción alta"}:::guard
  RECH["Perfil rechazado<br/>con justificación: filas sin resolver,<br/>evidencia y qué aportar para reintentar"]:::persona

  subgraph S8["8 · Segunda calificación"]
    REC["Recalcular<br/>explicada: recupera hasta 50 % del castigo<br/>contradicha: el castigo sube<br/>sanciones y sentencias no cambian"]:::marco
  end

  FIL{"9 · Filtro de calidad<br/>verificada y completa:<br/>SII, Croma y Payku o banco"}:::guard
  OUTP["Pyme<br/>informe por áreas, qué pulir,<br/>sensibilidad CMF, bancos"]:::persona
  OUTB["Banco<br/>ficha: 5 C, indicadores,<br/>PD, categoría y EL"]:::persona

  ERP & PK & FA & CR & KYC & BA --> CONS --> NORM --> G1
  G1 -- sí --> G2
  G2 -- sí --> G3
  G1 -- no --> SINCAL
  G2 -- no --> SINCAL
  G3 -- no --> SINCAL
  SINCAL -. "lo que falta" .-> BASE
  G3 -- sí --> VAR
  VAR --> A1 & A2 & A3 & A4 & A5
  VAR --> TRIG --> DUD
  VAR --> EST --> TRIG
  VAR --- IND
  A1 & A2 & A3 & A4 & A5 --> GLOB --> TOPE --> PD --> SEM
  PD --> CMF
  DUD --> ACT
  SEM --> ACT
  ACT -- sí --> BASE --> AG --> VOZ --> RESP --> SAT
  SAT -- sí --> REC
  SAT -- no --> RECH
  RECH -. "a la pyme" .-> OUTP
  REC --> FIL
  ACT -- no --> FIL
  FIL --> OUTP
  FIL -- "si la pyme comparte" --> OUTB
```

## 1. Etapas

### 0. Entrada
> En código: `obtencion/` (`armar_expediente`).

Un **expediente** por pyme con una sección por fuente: ERP (conector genérico), Payku, Fapro, Croma, KYC y, desde 0.5.0, el banco por Fintoc (`BA`, opcional: si falta no invalida el expediente). Cada sección trae su **estado**: `conectada`, `vacia` o `fallida`. "Vacía" y "fallida" no son lo mismo: Fapro sin Clave SII devuelve listas vacías sin error.

### 1. Normalización
> En código: `normalizar.py` (el mapeo del F29 sigue pendiente).

- Montos de texto (Fapro, SUCY) a enteros en CLP.
- Porcentajes de texto (`"12.000"`) a fracciones (0,12).
- Todas las series mensuales a los mismos 12 meses cerrados, **desde el primer mes con datos** en alguna fuente (0.5.2): los meses antes de que la pyme tenga historia no son ventas en 0.
- Casillas del F29 (`REGISTRO`) a conceptos: débito, crédito, PPM y total a pagar. **El mapeo está por verificar contra el formulario del SII.**
- Datos de terceros (clientes y proveedores de la pyme): solo agregados (participación, cantidad, recurrencia). Ningún RUT ni correo de un tercero pasa al modelo.

### 2. Compuertas duras
> En código: `compuertas.py`.

Cortan antes de calcular. Si una falla, la salida es **"sin calificación"**, no un puntaje malo, y lo que falta entra a la base de faltantes.

| Compuerta | Pasa si | Fuente |
|---|---|---|
| Identidad | `kyc_ok` y `representante_vigente` | KYC, FA `representante` |
| Socios | `socios_disponibles`: Fapro devolvió socios o se confirmó que no hay | FA `socios`, estado de la fuente |
| Historia | `meses_con_datos ≥ 6` y al menos una serie de ventas verificable (Payku o SII) | PK, FA |

### 3. Variables
> En código: `variables.py`.

Las de [`VARIABLES.md`](VARIABLES.md) §3 (por área), §4 (cruces) y §5 (calidad).

### 4. Puntaje por área
> En código: `scorecard.py` (`puntaje`) y `calificacion.ajustar_areas` (`puntaje_ajustado`, con el castigo de las dudas).

- **Cinco scorecards aditivos**, uno por área. Cada variable se corta en tramos y cada tramo da puntos. Los puntos los fijamos con criterio experto, porque no hay historia de incumplimientos.
- Cada área va de 0 a 100 y lleva su **confianza** de 0 a 1. La confianza baja cuando faltan fuentes o el dato es dudoso: saldos manuales, documentos sin costo o pocos meses.
- Un área sin ningún dato queda **"sin dato"**: no cuenta como 0, y se anota en la base de faltantes.
- Con menos de 12 meses de historia, la confianza de flujo de caja y de capacidad de pago se multiplica por meses / 12 (`scorecards.json` → `historia`, 0.5.2).

| Área | Peso inicial (0.5.1 calibrado, de 100) | Variables principales |
|---|---|---|
| Flujo de caja | 30 (26,12) | `ventas_nivel`, `ventas_tendencia`, `ventas_volatilidad`, `meses_sin_ventas`, `tasa_anulacion`, `margen_bruto`, `margen_ebitda`, `flujo_neto_mes`, `meses_de_caja`, `dso`, `cxc_vencidas` |
| Uso de fondos y capacidad de pago | 25 (24,48) | `cobertura_cuota` (DSCR con las cuotas vigentes), `cobertura_cuota_estresada`, `deuda_financiera_ebitda`, `carga_cuota_ventas`, `monto_sobre_ventas`, `dpo`, `cxp_pendiente`, `dias_atraso_prov`, `pct_atraso_30d`, `facturas_propias_cedidas`, `facturas_cedidas_por_prov`, `deuda_tgr`, `convenio_tgr_atrasado`, `contribuciones_atrasadas`, `f29_al_dia` |
| Industria y negocio | 15 (16,32) | `antiguedad_meses`, `tramo_ventas_sii`, `concentracion_cliente_top1`, `top5_clientes`, `hhi_clientes`, `recurrencia_clientes`, `concentracion_prov_top1` |
| Gestión y visión | 10 (5,22) | `uso_erp`, `orden_contable`, `pct_nc_sobre_ventas`, `pct_facturas_reclamadas`, `respuestas_entrevista` |
| Identidad y socios | 20 (27,86) | `pct_capital_validado`, `sanciones_socios`, `sentencias_en_contra`, `cobranza_laboral`, `estatutos_vigentes`, `observaciones_sii` |

Versión 0.3.0 de `scorecards.json`: tramos recalibrados con los rangos de la investigación (`investigacion/variables-analista.md` §2); cada variable cambiada o nueva lleva su `"fuente"`. Son rangos típicos de mercado, no norma: se calibran con datos reales.

### 5. Cruces y umbrales
> En código: `disparadores.py` (T1–T13, umbrales en `scorecards.json` → `disparadores`; castigos en `castigos`).

Los disparadores T1 a T13 (§3 de este documento) revisan las variables y los cruces. Cada disparador que se activa crea una **duda** con su tipo (fiscal, bancaria, operacional o identidad), severidad, fuente y evidencia.

### 6. Primera calificación
> En código: `calificacion.primera` (verde = tramo bajo o medio y la base sin filas).

- **Global** = Σ (peso × puntaje del área × confianza) / Σ (peso × confianza), solo sobre las áreas con dato.
- **Desde 0.5.0, lo que falta por la pyme baja el global**: con c = Σ (peso del área × `cobertura_castiga`) / Σ peso, sobre todas las áreas, global = mín(global con datos, c × global con datos + (1 − c) × piso), piso = 60 (`calificacion.faltas.piso`; 40 en 0.5.0). `cobertura_castiga` es la fracción del peso de las variables del área que no faltan por la pyme (`falta_castiga`). Sin faltas, c = 1 y no cambia. La salida trae `global_con_datos` y `cobertura_datos`.
- **Topes** (`calificacion.topes`, 0.5.2): reglas de analista que el promedio no puede compensar; se aplican después del piso. Miran datos, no dudas: explicar en la entrevista no los quita (explica, no borra).
  - `no_cubre_cuota`: si P(DSCR < 1) > 50 % (o DSCR puntual < 1 sin distribución), el global queda en 49,9 como máximo: tramo alto y semáforo rojo.
  - `capacidad_sin_verificar`: sin flujo de caja (ni ERP ni banco), igual que si no cubriera.
  - `ventas_en_caida`: con T4 activo, no llega al tramo bajo (74,9 como máximo).
  - La calificación trae `global_sin_tope` y la lista de `topes` activos, para explicar a la pyme qué la frena (por ejemplo, pedir menos monto o a más plazo).
- **PD**: logística sobre el global. El centro del tramo medio queda anclado en **4,91 %**, la PD estándar de la CMF para cartera comercial grupal al día y sin garantía (Compendio de Normas Contables, cap. B-1). Los otros tramos quedan por debajo y por encima, respetando el orden.
- **Tramo**: bajo, medio o alto.
- **Referencias de la CMF** (`calificacion.cmf`, no cambian la PD): la PI estándar de genéricas según la columna (sin garantía, PTVG ≤ 100 % o > 100 %), la sensibilidad a la mora (1–29, 30–59 y 60–89 días) y a una garantía real, y la **categoría equivalente** de la cartera individual (A1…B4, la de menor PI que cubre la PD). Tablas literales en `scorecards.json` → `cmf_b1`.
- **Pérdida esperada** (`calificacion.perdida_esperada`): EL = PD × LGD × EAD, con EAD = monto solicitado y LGD de referencia 45 % (Basilea F-IRB, sin garantía). Es una referencia: la PDI de genéricas de la CMF está por verificar (hoja 14 del cap. B-1).
- **Semáforo "¿lista para pedir crédito?"**:
  - verde: tramo bajo o medio y ninguna duda de severidad alta;
  - amarillo: tiene dudas o faltantes que se pueden resolver;
  - rojo: falla una compuerta o es tramo alto (incluye los topes de capacidad de pago).

### 7. Base de faltantes y entrevista
> En código: `faltantes.py` (`prioridad`, `ordenar`); `evaluar_pyme` devuelve la base ordenada y `requiere_entrevista`.

Ver §2. El modelo **no redacta preguntas**. Entrega la base al agente de la entrevista, que redacta las preguntas, y la entrevista de voz (ElevenLabs, `modules/entrevista`) las hace.

### 8. ¿Datos recopilados satisfactoriamente?
> En código: `entrevista.revisar` dentro de `aplicar_respuestas` (sin la histéresis de 30 días).

Las respuestas vuelven como filas de la base con un nuevo `estado`. Antes de recalcular, se revisa la base completa.

**Pasa a la segunda calificación** si se cumplen las cuatro condiciones (criterio confirmado por Marco el 06-12):
1. Ninguna fila de severidad **alta** queda `abierta` ni `sin_respuesta`: todas quedaron `explicada` o `dato_aportado`.
2. T11 quedó en `dato_aportado`: hay monto, plazo y destino de los fondos.
3. Ninguna fila de severidad alta quedó `contradicha`.
4. Las compuertas de la etapa 2 siguen pasando con los datos nuevos.

**Si no se cumple alguna, el perfil se rechaza con justificación.** La justificación es una lista armada desde la base de faltantes, no texto libre del modelo. Por cada fila que causó el rechazo trae:
- la condición que no se cumplió;
- el área y la variable;
- la evidencia (fuente, valor, meses);
- qué tendría que aportar la pyme para reintentar (por ejemplo, conectar Fapro o explicar la diferencia de marzo a junio).

Notas:
- El rechazo es del **perfil**, no una negativa de crédito. Significa que no está listo para mostrarse a un banco. Prestar sigue siendo decisión de una persona del banco.
- La pyme recibe la justificación en su informe. Un perfil rechazado **no va a la base de bancos** (D-014).
- La pyme puede reintentar cuando aporte lo que falta. Se recalcula desde la etapa 1 y se respeta la histéresis de 30 días para lo ya explicado.
- Las filas de severidad media o baja sin resolver no rechazan el perfil: siguen castigando el puntaje y quedan en "qué pulir".

### 8b. Segunda calificación
> En código: `entrevista.aplicar_respuestas` (factores en `scorecards.json` → `entrevista`).


| Estado | Efecto en el puntaje | La alerta |
|---|---|---|
| `explicada` (la respuesta calza con los datos) | recupera hasta el **50 %** de los puntos que restaba la duda | sigue visible, con la explicación |
| `contradicha` (la respuesta choca con los datos) | el castigo sube un 50 % | sigue visible y se marca |
| `sin_respuesta` | sin cambio | sigue abierta |
| `dato_aportado` (un dato faltante, por ejemplo el monto solicitado) | se recalculan las variables que lo usan | se cierra |

Lo verificado por terceros (una sanción, una sentencia o la deuda con la TGR) **no cambia** con la entrevista.

### 9. Filtro de calidad y salidas
> En código: `entrevista.filtro` y `salidas` de `aplicar_respuestas` (los bancos con más chance, D-014, no).

- Pasan las pymes **verificadas y completas, de cualquier tramo**: compuertas en verde, sin dudas de severidad alta abiertas, con el SII y Croma conectados y al menos una fuente de cobros reales, Payku o el banco (`filtro.al_menos_una_de`, desde 0.5.0; antes se pedían ERP, Payku, SII y Croma).
- **A la pyme**: el informe por áreas, qué pulir (las variables accionables que más suben el puntaje) y los bancos donde tiene más chance (D-014, otro modelo).
- **Al banco**: solo la ficha que la pyme aceptó compartir (D-014). Desde la versión 0.3.0 trae las 5 C, los indicadores estándar de un analista (DSCR, DSCR estresado, deuda/EBITDA, márgenes, DSO, DPO, ciclo de caja, concentración, PTVG…; `estandar.py`), las referencias de la CMF, la pérdida esperada y el escenario de estrés (ventas −20 %, tasa +2 pp). Desde la 0.4.0 suma `capacidad_pago`: la probabilidad de no cubrir la cuota (Monte Carlo por bloques del flujo, también bajo estrés) y el punto de equilibrio en ventas; el informe de la pyme lo dice como texto accionable ("necesitas vender X al mes; hoy vendes Y").
- En el informe de la pyme va la sensibilidad de la CMF como texto accionable: "con 1 día de mora tu PD estándar sube de 4,91 % a 22,93 %"; "con garantía real que cubra el crédito baja a 1,86 %".
- Prestar es siempre decisión de una persona del banco.

## 2. Base de "faltantes"

Es la salida que alimenta al agente que genera las preguntas de la entrevista. Hay una fila por ítem.

| Campo | Qué es | Ejemplo |
|---|---|---|
| `id` | identificador estable del ítem | `T1-2026-03-06` |
| `area` | área de D-013 | `flujo_de_caja` |
| `tipo` | `dato_faltante` (falta un dato), `duda` (los datos no calzan), `confirmacion` (se pide confirmar un dato débil) | `duda` |
| `disparador` | T1 a T13, o la compuerta | `T1` |
| `variable` | variable de `VARIABLES.md` | `x_payku_vs_sii` |
| `evidencia` | `{fuente, valor, referencia}`, con lo que se vio | `{PK+FA, "cobrado 5,5 M, declarado 4,1 M", "mar–jun"}` |
| `severidad` | alta, media o baja | `alta` |
| `impacto_puntos` | cuántos puntos del área depende de este ítem | `-12` |
| `pregunta_objetivo` | **qué** hay que averiguar, no la pregunta literal | "explicar por qué lo cobrado supera a lo declarado entre marzo y junio" |
| `accionable` | si la pyme puede cambiarlo | `sí` |
| `estado` | abierta, explicada, contradicha, sin_respuesta o dato_aportado | `abierta` |

**Reglas:**
- **Prioridad** = peso de la severidad (alta 3, media 2, baja 1) × |impacto_puntos| × (1 − confianza del área). El agente recibe la base completa ordenada. El modelo sugiere de 3 a 5 preguntas; el agente decide cuántas hace.
- **No entran como pregunta** los datos verificados que la pyme no puede cambiar (sanciones y sentencias): van al informe como información.
- **Histéresis**: una duda ya explicada no se reactiva en 30 días, salvo que su variable cambie más de un 10 %.
- **Privacidad**: la evidencia lleva montos y meses de la pyme, nunca datos de sus clientes ni de sus proveedores.

## 3. Parámetros de activación de la entrevista

Cada disparador que se activa crea una fila en la base de faltantes. **Si la base queda vacía, la pyme pasa directo al filtro, sin entrevista.** Los umbrales son iniciales y se calibran con datos reales.

| # | Disparador | Regla (umbral inicial) | Variables | Área | Severidad | Tipo |
|---|---|---|---|---|---|---|
| T1 | Cobros por sobre el SII | cobrado (PK) > declarado (FA) en más del 10 % en 12 meses, o en más del 25 % en algún mes (desde 0.4.0 la evidencia suma P(cociente > umbral) e IC 90 % por bootstrap de los días de Payku; no cambia cuándo se activa). Desde 0.5.0, si Payku no está o no muestra la diferencia: entradas del banco (BA, neto de IVA, sin traspasos propios ni préstamos) > declarado en más del 20 % en 12 meses o del 40 % en algún mes (fila con `fuente: BA+FA`, sin bootstrap) | `x_payku_vs_sii`, `x_banco_vs_sii` | Flujo de caja | alta | duda |
| T2 | ERP frente al SII | ventas del ERP / ventas declaradas fuera de [0,85 ; 1,15] | `x_erp_vs_sii`, `orden_contable` | Gestión | media | duda |
| T3 | Deuda oculta | facturas recibidas en el SII que no están en el ERP > 10 % de las compras | `x_compras_sii_vs_erp` | Capacidad de pago | alta | duda |
| T4 | Caída de ventas | último trimestre < 70 % del promedio de 12 meses, o tendencia < −20 % anual | `ventas_tendencia` | Flujo de caja | media | duda |
| T5 | Mes atípico | 2 o más meses sin ventas, o un mes > mediana + 3 × 1,4826 × MAD (≈ 3 desviaciones; `mad_escala` en `scorecards.json`, desde 0.4.0) | `meses_sin_ventas` | Flujo de caja | media | duda |
| T6 | Deuda fiscal | deuda con la TGR sin convenio > 0, o un convenio con cuotas vencidas | `deuda_tgr`, `convenio_tgr_atrasado` | Capacidad de pago | alta | duda |
| T7 | Atraso con proveedores | más del 20 % de las facturas con más de 30 días sin pagar (plazo de la Ley 21.131) | `pct_atraso_30d` | Capacidad de pago | media | duda |
| T8 | Factoring intenso | facturas de venta cedidas > 30 % de las ventas | `facturas_propias_cedidas` | Capacidad de pago | media | duda |
| T9 | Concentración | el cliente principal > 40 % de las ventas | `concentracion_cliente_top1` | Industria | media | duda |
| T10 | Capacidad de pago | DSCR (flujo antes de la deuda / cuota nueva + cuotas vigentes) < 1,25 (puntual; la probabilidad del Monte Carlo es informativa) | `cobertura_cuota` | Capacidad de pago | alta | duda |
| T11 | Dato clave faltante | monto solicitado, plazo o destino de los fondos sin declarar | `monto_solicitado`, `destino_fondos` | Uso de fondos | **siempre** | dato_faltante |
| T12 | Fuente no conectada | una fuente esperada vacía o fallida (por ejemplo, Fapro sin Clave SII). Desde 0.5.0 se esperan ERP, SII y Croma una a una, y Payku y el banco como grupo: la fila `T12-cobros` sale solo si no está ninguno de los dos | `fuentes_conectadas` | la de la fuente | media | dato_faltante (desde 0.5.2 resta `castigos.fuente_faltante` a su área) |
| T13 | Contradicción interna | margen negativo con flujo neto positivo, o caja negativa | `margen_bruto`, `flujo_neto_mes`, `caja_hoy` | Flujo de caja | baja | confirmacion |

Notas:
- **T11 se activa casi siempre** al principio, porque el monto y el destino no salen de ninguna fuente. Por eso casi toda pyme tendrá al menos una pregunta.
- **T1 compara dos fuentes independientes** (cobrado por Payku o, desde 0.5.0, lo que entró al banco, contra lo declarado al SII): es el cruce que más información aporta cuando ambas están conectadas.
- Una compuerta que falla también crea filas: `dato_faltante` con el disparador `G1`, `G2` o `G3`.

## 4. Decisiones abiertas

| Decisión | Recomendación |
|---|---|
| Pesos por área | Los de §1.4 como punto de partida experto; se recalibran cuando haya pymes con resultado conocido |
| Cuánto recupera una explicación | 50 % del castigo, con la alerta visible |
| Cuántas preguntas | El agente decide; el modelo sugiere de 3 a 5 y ordena por prioridad |
| Mapeo de casillas del F29 | Verificarlo contra el formulario del SII antes de usar T6 o `f29_al_dia` |

## 5. Preguntas para Danilo
No se edita `shared/CONTRATOS.md` sin acuerdo.
1. ¿Dónde vive la base de faltantes? ¿La guarda `modules/entrevista`?
2. ¿En qué forma vuelven las respuestas? Propuesta: las mismas filas, con `estado` y un `resumen` de la respuesta.
3. ¿Cómo llega el estado de cada fuente (conectada, vacía o fallida) en el expediente?
4. ¿El monto, el plazo y el destino se piden en pantalla antes de la entrevista, o los pregunta la entrevista (T11)?
