# Obtención de los datos primarios y arquitectura hasta el puntaje por área

Autor: Marco. Estado: **implementado en Python con mocks** (D-015, propuesta); los clientes reales no se han probado contra las APIs. Las formas exactas de entrada y salida están en [`CLAUDE.md`](CLAUDE.md) y en el código; donde este documento difiera, manda el código.
Cubre los pasos 1 a 3 de [`MODELO.md`](MODELO.md) ("En corto"):
1. Juntar y normalizar las fuentes.
2. Pasar las compuertas duras.
3. Calcular el puntaje por área con su confianza.

Las variables están en [`VARIABLES.md`](VARIABLES.md). Diagrama: [`diagramas/obtencion-arquitectura.png`](diagramas/obtencion-arquitectura.png).

## Diagrama

```mermaid
flowchart TD
  classDef ext fill:#eceff1,stroke:#607d8b,color:#263238
  classDef danilo fill:#e3f2fd,stroke:#1e88e5,color:#0d47a1
  classDef marco fill:#e8f5e9,stroke:#43a047,color:#1b5e20
  classDef guard fill:#ffebee,stroke:#e53935,color:#b71c1c
  classDef persona fill:#fff8e1,stroke:#f9a825,color:#5d4037
  classDef base fill:#fffde7,stroke:#fbc02d,color:#5d4037

  PYME["Pyme<br/>acepta el alcance · llena monto, plazo y destino<br/>conecta ERP y Payku · entrega Clave SII"]:::persona
  CONS{"Consentimiento<br/>guardado con alcance y fecha"}:::guard

  subgraph OBT["1 · Obtención (riesgo/obtencion · USE_MOCKS=1 lee demo/fixtures/pymes)"]
    DEC["DEC · formulario<br/>monto, plazo, destino"]:::danilo
    KYC["KYC · identidad<br/>kyc_ok, representante"]:::danilo
    ERP["ERP · adaptador al modelo común<br/>13 meses: documento, pago,<br/>cuenta, movimiento"]:::danilo
    PK["Payku<br/>GET transaction · POST conciliation"]:::danilo
    subgraph FAS["Fapro"]
      FL["login → Bearer 9 h<br/>estado de la empresa"]:::danilo
      FE{"¿enrolada?"}:::guard
      FEN["create_from_password<br/>Clave SII directo a Fapro, sin guardarla"]:::danilo
      FCT["carpeta tributaria ~20 s<br/>F29 por casillas · en paralelo"]:::danilo
      FR["perfil, estatutos, socios, representantes,<br/>ventas y compras por mes, documentos,<br/>clientes, proveedores, cesiones,<br/>NC y reclamos, monto a pagar, TGR"]:::danilo
    end
    CR["Croma · por nombre<br/>sanciones CMF y sentencias PJUD<br/>razón social, representante, socios ≥10 %<br/>caché 7 días · 100 por día"]:::danilo
  end

  EST["Estado por fuente y por parte<br/>conectada · vacía · fallida + motivo<br/>timeout 60 s por llamada, 3 min por fuente"]:::guard
  EXP[("Expediente versionado<br/>foto fija · crudo por endpoint<br/>sin credenciales · RUT enmascarado en el trace")]:::base

  subgraph RIE["modules/riesgo · evaluarPyme(expediente) · funciones puras"]
    VAL["validar<br/>forma, consentimiento, período"]:::marco
    NOR["normalizar por fuente<br/>texto a CLP · % a fracción · 12 meses cerrados<br/>casillas F29 a conceptos · terceros agregados"]:::marco
    subgraph GATES["2 · Compuertas"]
      G1{"G1 identidad"}:::guard
      G2{"G2 socios<br/>vacío ≠ no tiene"}:::guard
      G3{"G3 historia<br/>≥ 6 meses y ventas verificables"}:::guard
    end
    SC["Sin calificación<br/>+ faltantes de la compuerta"]:::persona
    VARS["Variables<br/>código, valor o null, fuente, período,<br/>calidad: verificado · declarado · derivado"]:::marco
    CONF[("Configuración de scorecards<br/>tramos y pesos por variable<br/>archivo, no código")]:::base
    subgraph AREAS["3 · Puntaje por área"]
      AR["por área: 100 × Σ puntos / Σ máximos con dato<br/>cobertura × calidad = confianza<br/>cobertura < 0,4 → sin dato"]:::marco
      OUT["Area: puntaje, confianza, cobertura,<br/>aportes por variable, faltantes"]:::marco
    end
  end

  NEXT["Paso 4 en adelante: disparadores T1–T13,<br/>primera calificación, base de faltantes (MODELO.md)"]:::ext

  PYME --> CONS
  CONS --> DEC & KYC & ERP & PK & FL
  FL --> FE
  FE -- no --> FEN --> FCT & FR
  FE -- sí --> FCT & FR
  FR -- "nombres" --> CR
  DEC & KYC & ERP & PK & FCT & FR & CR --> EST --> EXP
  EXP --> VAL --> NOR --> G1
  G1 -- sí --> G2
  G2 -- sí --> G3
  G1 -- no --> SC
  G2 -- no --> SC
  G3 -- no --> SC
  G3 -- sí --> VARS --> AR
  CONF --> AR
  AR --> OUT --> NEXT
```

## 0. Reglas de diseño

1. **La evaluación no llama a ninguna API.** `evaluar_pyme` recibe un **expediente** ya armado y devuelve la evaluación. Las llamadas viven aparte, en `riesgo/obtencion/` (`armar_expediente`), mientras Danilo no tenga dónde ponerlas (D-015); las capas puras no importan nada de `obtencion/`, así que moverla es solo mover archivos.
2. **Nada sin consentimiento.** Ninguna fuente se consulta antes de que la pyme acepte, y se guarda qué aceptó y cuándo.
3. **El expediente es una foto fija.** Cada obtención crea un expediente nuevo, con versión y fecha. La misma foto siempre da la misma evaluación, así se puede explicar y auditar.
4. **Tres capas, cada una pura:** crudo → normalizado → variables → puntaje. El crudo se guarda tal como llegó, para poder recalcular sin volver a llamar a la fuente.
5. **Cada fuente trae su estado:** `conectada`, `vacia` o `fallida`, más el motivo. Una fuente que falla no bota el expediente: lo deja parcial.
6. **Mocks primero.** Con `USE_MOCKS=1`, cada fuente lee su respuesta grabada en `demo/fixtures/pymes/<pyme>/`, con la forma real.
7. **Datos de terceros solo agregados.** Los RUT y nombres de clientes y proveedores se usan para agregar (participación, recurrencia) y no pasan a la capa de variables.
8. **Credenciales nunca en el expediente.** La Clave SII va directo a Fapro para enrolar a la pyme: no se guarda, no se registra en el trace y no pasa por el modelo ni por el agente.

## 1. Obtención de los datos primarios

### 1.1 Las fuentes

| Código | Fuente | Requisito | Autenticación | Tiempo y límites |
|---|---|---|---|---|
| **DEC** | Lo que declara la pyme en pantalla | consentimiento | sesión de la app | inmediato |
| **KYC** | `modules/identidad` | consentimiento + KYC del representante | interna | depende del proveedor de KYC |
| **ERP** | Adaptador del ERP de la pyme (modelo común) | la pyme conecta su ERP | depende del ERP: SUCY con token, HiGestio con sesión + `X-Tenant` | de segundos a minutos, según el volumen |
| **PK** | Payku | la pyme autoriza su cuenta | token de la pyme | paginación **por verificar** |
| **FA** | Fapro | la pyme **enrolada con su Clave SII** | `POST /api/v1.0/login` con la cuenta de Fapro del equipo → Bearer de 9 h | la carpeta tributaria tarda ~20 s |
| **CR** | Croma | nombres que vienen de FA | key de organización | 100 consultas cada 24 h por endpoint chileno; 1 crédito por consulta |

### 1.2 Qué se pide a cada fuente

**DEC (formulario):** monto solicitado, plazo, destino de los fondos, rubro declarado y aceptación del alcance. Si la pyme no los llena, quedan para la entrevista (T11).

**KYC (`identidad`):** `kyc_ok`, el representante verificado (RUT, nombre) y la fecha.

**ERP (adaptador → modelo común):** los últimos **13 meses cerrados** (12 para las series y 1 para comparar):
- `empresa`;
- `documento` de venta, nota de crédito, nota de débito y compra, con `costo` y `categoria_gasto` si existen;
- `pago`;
- `cuenta` con su saldo y si es conciliado o manual;
- `movimiento`;
- `contraparte`, solo para agregar.

**PK (Payku):**
- `GET /api/transaction` de 13 meses: monto, fecha, estado y medio.
- `POST /api/conciliation`: depósitos y comisiones.

**FA (Fapro)**, en este orden:

| Paso | Endpoint | Para qué |
|---|---|---|
| 1 | `POST /api/v1.0/login` | token del equipo (se guarda en memoria 9 h y se renueva) |
| 2 | `GET /api/v2/empresas/:rut/estado` | ¿la pyme ya está enrolada? |
| 3 | `POST /api/v1.0/company/create_from_password` | enrolar con la Clave SII (solo si no estaba enrolada) |
| 4 | `company/profile`, `company/certificate`, `empresas/:rut/categoria`, `empresas/:rut/actividades-economicas`, `empresas/:rut/tipo-contribuyente/sii` | identidad tributaria, vigencia, estatutos, tramo y actividad |
| 5 | `company/socios`, `company/representante` | socios y representantes (**vacío ≠ no tiene**: ver 1.4) |
| 6 | `company/consolidated_summaries_month_closed`, `company/boletas_venta` (12 períodos), `company/total-consolidated` | ventas y compras declaradas por mes, margen |
| 7 | `company/list-docs-sales`, `company/list_docs_purchases` | documentos para los cruces con el ERP (T2, T3) |
| 8 | `company/main_customers`, `company/main_suppliers`, `company/client_debtor_relationship` | concentración y recurrencia (agregadas) |
| 9 | `company/monto_cedido`, `company/cesions` | factoring (T8) |
| 10 | `company/percentage_nc_total_sold`, `company/percentage_claimed_invoices_sale`, `company/cruce_compra_ventas` | calidad de las ventas |
| 11 | `company/monto_pagar?dias=30` | cuentas por pagar a 30 días |
| 12 | `tgr/debt_certificate`, `tgr/quotas` | deuda fiscal y convenios (T6) |
| 13 | `sii/carpeta-tributaria` (~20 s) | F29 por casillas; se pide en paralelo desde el principio porque es la más lenta |
| 14 | `empresas/:rut/bienes-raices` | garantías posibles |

Todo con el RUT en formato `NNNNNNNN-D`, con la K mayúscula.

**CR (Croma)**, después de FA, porque busca por nombre:
- `/cl/cmf/sanctions-search/v1` y `/cl/pjud/*-court-rulings-search/v1` con la razón social, el representante y cada socio con 10 % o más.
- `/cl/sii-mapas/property/v1` para el avalúo de los bienes raíces de FA (opcional).

### 1.3 Orden y paralelismo

```
consentimiento
   ├─ DEC ─────────────────────────────┐
   ├─ KYC ─────────────────────────────┤
   ├─ ERP ─────────────────────────────┤
   ├─ PK  ─────────────────────────────┼─► cerrar expediente
   └─ FA login → estado → (enrolar) ─┬─ carpeta tributaria (lenta, en paralelo)
                                      └─ resto de FA ─► CR (nombres) ─┘
```

- Cada fuente corre con su **timeout** (propuesta: 60 s por llamada y 3 min por fuente) y hasta 2 reintentos con espera creciente.
- El expediente **se cierra** cuando todas las fuentes terminaron, bien o mal. No se espera indefinidamente a ninguna.
- Toda llamada queda en el trace, con el RUT enmascarado (regla del `CLAUDE.md`).

### 1.4 Cómo se decide el estado de cada fuente

| Estado | Cuándo | Ejemplo |
|---|---|---|
| `conectada` | respondió y trae datos del período | Payku con 13 meses de cobros |
| `vacia` | respondió bien pero sin datos | Payku sin cobros; Fapro enrolada solo con certificado digital, que devuelve socios `[]` |
| `fallida` | error, timeout, credencial rechazada o cuota agotada | Clave SII inválida; Croma sin cuota |

Casos que hay que distinguir a propósito:
- **Socios vacíos en FA.** Si la pyme está enrolada con certificado digital, Fapro devuelve `[]` sin error. Se marca `socios: vacia (método de vinculación)` y **no** "sin socios". Solo cuenta como "no tiene socios" si el certificado de estatutos (`company/certificate`) lo confirma, por ejemplo una EIRL.
- **Croma sin resultados** no es lo mismo que "sin sanciones verificado": queda `conectada` con cero coincidencias, y la confianza del área de identidad lo refleja.
- **Homónimos en Croma.** Si el resultado trae RUT y coincide, cuenta como coincidencia verificada. Si solo coincide el nombre, es una **posible coincidencia**, que va a la base de faltantes como `confirmacion`, no como sanción.

### 1.5 Cuotas y caché

- **Croma:** caché por nombre normalizado durante 7 días y un contador diario por endpoint. Si quedan menos de 10 consultas, se busca solo la razón social y el representante, y los socios quedan como faltante.
- **Fapro:** un token cada 9 h para todo el equipo, no uno por pyme.
- **Recalcular no vuelve a llamar:** si cambian los umbrales o los pesos, se recalcula desde el crudo guardado.

### 1.6 Forma del expediente (lo que recibe `riesgo`)

```
Expediente {
  id, version, creado_en, pyme: { rut, razon_social },
  consentimiento: { alcance: [fuentes], aceptado_en },
  fuentes: {
    DEC: Fuente, KYC: Fuente, ERP: Fuente, PK: Fuente, FA: Fuente, CR: Fuente
  }
}
Fuente {
  estado: conectada | vacia | fallida,
  motivo?,                 // "sin enrolar", "certificado digital", "timeout", "cuota"
  obtenido_en, periodo: { desde, hasta },
  detalle_por_parte?: { socios: estado, carpeta_tributaria: estado, ... },
  crudo: { ... }           // las respuestas tal como llegaron, por endpoint
}
```

`detalle_por_parte` existe porque FA puede estar conectada y aun así tener partes vacías: socios vacíos y ventas conectadas, por ejemplo.

## 2. Arquitectura dentro de `modules/riesgo` (pasos 1 a 3)

### 2.1 Capas

| Capa | Entra | Sale | Qué hace |
|---|---|---|---|
| **validar** | `Expediente` | `Expediente` válido o error | revisa la forma, el consentimiento y el período |
| **normalizar** (una por fuente) | `crudo` | `Normalizado` | montos de texto a CLP enteros; `"12.000"` a 0,12; 12 meses cerrados alineados; casillas del F29 a conceptos; terceros agregados |
| **compuertas** | `Normalizado` + estados | `pasa` o `sin_calificacion` + faltantes | G1 identidad, G2 socios, G3 historia (ver `MODELO.md` §1.2) |
| **variables** | `Normalizado` | `Variable[]` | las de `VARIABLES.md`, por área, más los cruces y la calidad del dato |
| **puntaje por área** | `Variable[]` + configuración | `Area[]` | un scorecard por área, con confianza |

Cada capa es una función pura: no lee el reloj, no llama a la red y no lee variables de entorno. La fecha de corte viene en el expediente.

### 2.2 Una variable

```
Variable {
  codigo,          // "ventas_tendencia"
  area,            // "flujo_de_caja"
  valor | null,    // null = sin dato
  unidad,          // "CLP", "fraccion", "dias", "meses"
  fuente,          // "PK+FA"
  periodo,
  calidad: verificado | declarado | derivado,
  motivo_sin_dato? // "FA vacía", "ERP sin costo"
}
```

Calidad:
- **verificado**: lo registra un tercero (Payku, SII vía Fapro, CMF o PJUD vía Croma).
- **declarado**: lo dice la pyme (su ERP con saldos manuales, el formulario).
- **derivado**: se calcula de otras variables y toma la calidad más baja de ellas.

### 2.3 Scorecard por área

La configuración va en un archivo (tabla), no en el código, para poder calibrar sin reprogramar:

```
area: flujo_de_caja
peso_global: 30
variables:
  - codigo: ventas_tendencia
    peso: 3
    tramos: [ {hasta: -0.20, puntos: 0}, {hasta: 0, puntos: 4}, {hasta: 0.10, puntos: 7}, {sobre: 0.10, puntos: 10} ]
  - codigo: meses_de_caja
    peso: 2
    tramos: [ ... ]
```

Cálculo:
- **Puntos de una variable** = puntos del tramo × peso.
- **Puntaje del área** = 100 × Σ puntos obtenidos / Σ puntos máximos, **solo sobre las variables con dato**.
- **Cobertura** = Σ peso de las variables con dato / Σ peso de todas.
- **Calidad** = promedio ponderado de la calidad de las variables con dato: verificado 1,0, derivado 0,8, declarado 0,6.
- **Confianza del área** = cobertura × calidad.
- **Sin dato**: si la cobertura queda bajo 0,4, el área sale `sin_dato` y no se puntúa. Así un área con una sola variable no se presenta como sólida.

Salida por área, lista para el informe y para "qué pulir":

```
Area {
  area, puntaje | sin_dato, confianza, cobertura,
  aportes: [ { codigo, valor, tramo, puntos, puntos_max, accionable } ],
  faltantes: [ codigos sin dato ]
}
```

`aportes` permite explicar cada punto: qué variable, en qué tramo cayó y cuánto le faltó para el siguiente.

### 2.4 Punto de entrada

`modules/riesgo/index.*` expondría una sola función para estos pasos:

```
evaluarPyme(expediente) -> {
  version_modelo,
  compuertas: { G1, G2, G3 },
  estado: calificable | sin_calificacion,
  variables: Variable[],
  areas: Area[],
  faltantes: Faltante[]   // los de las compuertas y las variables sin dato; los disparadores T1–T13 vienen en el paso 4
}
```

Cambia la firma del borrador de `shared/CONTRATOS.md`. **No lo edito sin acordarlo con Danilo.**

### 2.5 Mocks y fixtures

```
demo/fixtures/pymes/panaderia-los-aromos/
  expediente.json            // el expediente completo, con crudo por fuente
  esperado.json              // compuertas, variables y áreas esperadas
```

- Primero la Panadería Los Aromos (ficticia). Sus resultados no se documentan: se obtienen corriendo el modelo.
- El crudo de cada fuente va con la forma real de su API, para que el mismo `riesgo` funcione con mocks y con datos reales.
- `esperado.json` sirve de prueba: mismo expediente, misma salida.

## 3. Decisiones abiertas

| Decisión | Recomendación |
|---|---|
| Lenguaje de `riesgo` (D-001 sigue abierta) | El mismo de quien lo llama, para no sumar un servicio. Si es TypeScript, `index.ts` |
| Timeouts y reintentos | 60 s por llamada, 3 min por fuente, 2 reintentos |
| Umbral de "sin dato" por área | cobertura < 0,4 |
| Pesos de la calidad | verificado 1,0, derivado 0,8, declarado 0,6 |
| Caché de Croma | 7 días por nombre normalizado |

## 4. Preguntas para Danilo

1. ¿Qué módulo arma el expediente? ¿Un orquestador nuevo o `senales`?
2. ¿Dónde vive el crudo, en Postgres (`hack-postgres`) o en archivos? Propuesta: una tabla `expediente` con el crudo en JSONB.
3. ¿Quién guarda la cuenta de Fapro del equipo y cómo se maneja la Clave SII de la pyme? Propuesta: un formulario que la envía directo a `create_from_password`, sin guardarla ni registrarla.
4. ¿Payku entrega el token de la pyme con una autorización tipo OAuth, o la pyme lo pega? ¿Cómo pagina `GET /api/transaction`?
5. ¿Cambiamos juntos la firma de `evaluarPyme` en `shared/CONTRATOS.md` a la de §2.4?
