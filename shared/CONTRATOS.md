# Contratos entre módulos

Se acuerdan entre 17:30 y 18:30, apenas estén las piezas de `docs/idea.md`. Con esto cada dueño avanza en paralelo contra mocks.
Cambiar un contrato = avisar al equipo y anotarlo en `DECISIONS.md`. Claude Code no cambia este archivo sin que el humano lo pida.

## Formatos comunes (cualquier stack)

**Resultado de una herramienta o integración**
- `ok`: sí/no
- `data`: el resultado, si `ok`
- `error`: mensaje legible, si no `ok`
- `source`: de dónde vino (`croma`, `firecrawl`, `mock`, …)
- `ms`: cuánto tardó

**Evento de trace** (lo que la interfaz muestra del agente trabajando)
- `t`: timestamp
- `kind`: `tool_call` | `tool_result` | `llm` | `error`
- `name`: herramienta o paso
- `detail`: datos resumidos

**Endpoint del agente**
- Entrada: `input` (texto del usuario), `sessionId` opcional
- Salida: `answer` (texto) y `trace` (lista de eventos)

## Contratos de la idea elegida
Borrador de las 21:15 del sábado. **Marco y Danilo lo confirman juntos** antes de programar contra él; si cambian algo, lo anotan aquí.

### `modules/riesgo` (dueño Marco) → lo usa Danilo (`agente`, `carteras`, interfaz)
Regla de privacidad: `riesgo` **nunca recibe RUT, nombres ni teléfonos**. Solo un `id` anónimo y números.

**`evaluarPyme(perfil) → evaluacion`**

Entrada `perfil` (la arma Danilo desde `identidad` y `senales`):
- `id`: texto anónimo (por ejemplo `pyme_017`)
- `rubro`: texto (`alimentos`, `comercio`, …)
- `antiguedadMeses`: número
- `kyc`: `{ ok: sí/no }`
- `accionistas`: lista de `{ id, porcentaje, tipo: persona | empresa, validado: sí/no, sanciones: número, causas: número }` (solo los de más de 10%, abiertos recursivamente)
- `cobros`: `{ ventasMes: lista de 12 montos en CLP, tasaAnulacion: 0 a 1, pctRecurrentes: 0 a 1, concentracionTop1: 0 a 1 }`

Salida `evaluacion`:
- `puntaje`: 0 a 1.000
- `tramo`: `bajo` | `medio` | `alto` (riesgo)
- `probIncumplimiento`: 0 a 1
- `razones`: las 3 principales, cada una `{ codigo, texto, impacto }` (`impacto` en puntos, con signo)
- `comoSubir`: lista de textos cortos para la pyme
- `alertas`: lista de `{ tipo: fraude | sancion | causa | dato_raro, texto, fuente }`
- `version`: versión del modelo (va al trace y a la auditoría)

**`resumirCartera(evaluaciones, condiciones) → resumen`**

Entrada: la lista de `evaluacion` de las pymes de una cartera y `condiciones = { tasaAnual, plazoMeses }` de la oferta (opcional).
Salida:
- `n`: cuántas pymes tiene
- `rubro`, `tramo`
- `probIncumplimientoPromedio`
- `rentabilidadEsperada`: la define Marco (por ejemplo, tasa menos pérdida esperada) y la explica en una frase en `nota`
- `nota`: texto
- Si `n < 10`, **falla** con error `CARTERA_MUY_CHICA`: nunca se muestra una cartera menor al mínimo (D-012).

Mientras el modelo no esté listo, `modules/riesgo` devuelve valores fijos con esta misma forma.

### `modules/carteras` (dueño Danilo) → lo usa la interfaz del financista
- `listarCarteras()` → lista de `resumen` (sin ningún `id` de pyme).
- `ofertar(carteraId, condiciones)` → `{ ofertaId, estado }`.
- `aceptarOferta(pymeId, ofertaId)` → recién aquí el financista puede ver la identidad de **esa** pyme (doble consentimiento, D-012).
