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
    KYC["KYC<br/>representante"]:::ext
  end

  CONS{"Consentimiento<br/>de la pyme"}:::guard

  subgraph S1["1 · Normalización"]
    NORM["montos y % de texto a números · series de 12 meses<br/>casillas del F29 a conceptos · terceros solo agregados"]:::marco
  end

  subgraph S2["2 · Compuertas duras"]
    G1{"kyc_ok y<br/>representante vigente"}:::guard
    G2{"socios disponibles<br/>(leídos o confirmado que no hay)"}:::guard
    G3{"6 meses o más de datos y<br/>una serie de ventas verificable (PK o FA)"}:::guard
  end
  SINCAL["Sin calificación<br/>con lo que falta"]:::persona

  subgraph S3["3 · Variables (VARIABLES.md)"]
    VAR["por área + cruces + calidad del dato"]:::marco
    IND["Indicadores estándar y 5 C<br/>DSCR, deuda/EBITDA, márgenes,<br/>DSO, DPO, concentración"]:::marco
  end

  subgraph S4["4 · Puntaje por área, 0 a 100, con su confianza"]
    A1["Flujo de caja<br/>peso 30"]:::marco
    A2["Uso de fondos y<br/>capacidad de pago · peso 25"]:::marco
    A3["Industria y negocio<br/>peso 15"]:::marco
    A4["Gestión y visión<br/>peso 10"]:::marco
    A5["Identidad y socios<br/>peso 20"]:::marco
  end

  subgraph S5["5 · Cruces y umbrales"]
    DUD["Dudas<br/>tipo, severidad, fuente"]:::marco
    EST["Estrés EBA<br/>ventas −20 % · tasa +2 pp<br/>DSCR estresado"]:::marco
    TRIG["Disparadores T1 a T13<br/>T1 Payku sobre SII · T2 ERP frente a SII<br/>T3 deuda oculta · T4 caída de ventas · T5 mes atípico<br/>T6 deuda TGR · T7 atraso a proveedores · T8 factoring<br/>T9 concentración · T10 cobertura de cuota<br/>T11 monto, plazo o destino sin declarar<br/>T12 fuente sin conectar · T13 contradicción interna"]:::guard
  end

  subgraph S6["6 · Primera calificación"]
    GLOB["Global = Σ peso × puntaje<br/>ajustado por confianza"]:::marco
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

  FIL{"9 · Filtro de calidad<br/>verificada y completa"}:::guard
  OUTP["Pyme<br/>informe por áreas, qué pulir,<br/>sensibilidad CMF, bancos"]:::persona
  OUTB["Banco<br/>ficha: 5 C, indicadores,<br/>PD, categoría y EL"]:::persona

  ERP & PK & FA & CR & KYC --> CONS --> NORM --> G1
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
  A1 & A2 & A3 & A4 & A5 --> GLOB --> PD --> SEM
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

Un **expediente** por pyme con una sección por fuente: ERP (conector genérico), Payku, Fapro, Croma y KYC. Cada sección trae su **estado**: `conectada`, `vacia` o `fallida`. "Vacía" y "fallida" no son lo mismo: Fapro sin Clave SII devuelve listas vacías sin error.

### 1. Normalización
> En código: `normalizar.py` (el mapeo del F29 sigue pendiente).

- Montos de texto (Fapro, SUCY) a enteros en CLP.
- Porcentajes de texto (`"12.000"`) a fracciones (0,12).
- Todas las series mensuales a los mismos 12 meses cerrados, **desde el primer mes con datos** en alguna fuente (0.5.0): los meses antes de que la pyme tenga historia no son ventas en 0.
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
- Con menos de 12 meses de historia, la confianza de flujo de caja y de capacidad de pago se multiplica por meses / 12 (`scorecards.json` → `historia`).

| Área | Peso inicial | Variables principales |
|---|---|---|
| Flujo de caja | 30 | `ventas_nivel`, `ventas_tendencia`, `ventas_volatilidad`, `meses_sin_ventas`, `tasa_anulacion`, `margen_bruto`, `margen_ebitda`, `flujo_neto_mes`, `meses_de_caja`, `dso`, `cxc_vencidas` |
| Uso de fondos y capacidad de pago | 25 | `cobertura_cuota` (DSCR con las cuotas vigentes), `cobertura_cuota_estresada`, `deuda_financiera_ebitda`, `carga_cuota_ventas`, `monto_sobre_ventas`, `dpo`, `cxp_pendiente`, `dias_atraso_prov`, `pct_atraso_30d`, `facturas_propias_cedidas`, `facturas_cedidas_por_prov`, `deuda_tgr`, `convenio_tgr_atrasado`, `contribuciones_atrasadas`, `f29_al_dia` |
| Industria y negocio | 15 | `antiguedad_meses`, `tramo_ventas_sii`, `concentracion_cliente_top1`, `top5_clientes`, `hhi_clientes`, `recurrencia_clientes`, `concentracion_prov_top1` |
| Gestión y visión | 10 | `uso_erp`, `orden_contable`, `pct_nc_sobre_ventas`, `pct_facturas_reclamadas`, `respuestas_entrevista` |
| Identidad y socios | 20 | `pct_capital_validado`, `sanciones_socios`, `sentencias_en_contra`, `cobranza_laboral`, `estatutos_vigentes`, `observaciones_sii` |

Versión 0.3.0 de `scorecards.json`: tramos recalibrados con los rangos de la investigación (`investigacion/variables-analista.md` §2); cada variable cambiada o nueva lleva su `"fuente"`. Son rangos típicos de mercado, no norma: se calibran con datos reales.

### 5. Cruces y umbrales
> En código: `disparadores.py` (T1–T13, umbrales en `scorecards.json` → `disparadores`; castigos en `castigos`).

Los disparadores T1 a T13 (§3 de este documento) revisan las variables y los cruces. Cada disparador que se activa crea una **duda** con su tipo (fiscal, bancaria, operacional o identidad), severidad, fuente y evidencia.

### 6. Primera calificación
> En código: `calificacion.primera` (verde = tramo bajo o medio y la base sin filas).

- **Global** = Σ (peso × puntaje del área × confianza) / Σ (peso × confianza). Un área sin dato entra con un puntaje conservador (25) y la mitad de su peso (`calificacion.sin_dato`): no cuenta como 0, pero esconder una fuente nunca sube la nota.
- **Topes** (`calificacion.topes`, 0.5.0): reglas de analista que el promedio no puede compensar. Miran datos, no dudas: explicar en la entrevista no los quita (explica, no borra).
  - `no_cubre_cuota`: si P(DSCR < 1) > 50 % (o DSCR puntual < 1 sin distribución), el global queda en 49,9 como máximo: tramo alto y semáforo rojo.
  - `capacidad_sin_verificar`: sin flujo de caja (sin ERP), igual que si no cubriera.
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

- Pasan las pymes **verificadas y completas, de cualquier tramo**: compuertas en verde, sin dudas de severidad alta abiertas y con las fuentes esperadas conectadas.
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
| T1 | Payku por sobre el SII | cobrado (PK) > declarado (FA) en más del 10 % en 12 meses, o en más del 25 % en algún mes (desde 0.4.0 la evidencia suma P(cociente > umbral) e IC 90 % por bootstrap de los días de Payku; no cambia cuándo se activa) | `x_payku_vs_sii` | Flujo de caja | alta | duda |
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
| T12 | Fuente no conectada | una fuente esperada vacía o fallida (por ejemplo, Fapro sin Clave SII) | `fuentes_conectadas` | la de la fuente | media | dato_faltante |
| T13 | Contradicción interna | margen negativo con flujo neto positivo, o caja negativa | `margen_bruto`, `flujo_neto_mes`, `caja_hoy` | Flujo de caja | baja | confirmacion |

Notas:
- **T11 se activa casi siempre** al principio, porque el monto y el destino no salen de ninguna fuente. Por eso casi toda pyme tendrá al menos una pregunta.
- **T1 compara dos fuentes independientes** (cobrado por Payku y declarado al SII): es el cruce que más información aporta cuando ambas están conectadas.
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
