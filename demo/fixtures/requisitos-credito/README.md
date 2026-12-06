# Requisitos de crédito pyme en Chile (base de datos)

Investigación del 6-dic-2026, complementada el mismo día con Firecrawl en sitios que antes bloqueaban la lectura. Datos públicos de bancos, cooperativas, CORFO, fintech y documentos oficiales. `null` = no se encontró el dato (no se inventa).

## Archivos
| Archivo | Qué es | Ítems |
|---|---|---|
| `financistas.json` | Financistas y productos: requisitos, documentos, montos, plazos, canal, cuándo recomendarlo, y desde el 06-12 `en_simple` (qué es, en una frase), `costo` (lo publicado) y `notas` (lo que no se pudo confirmar) | 29 |
| `checklist.json` | Embudo "¿estoy lista?": eliminatorios primero, luego puntaje, con `regla_maquina` | 18 |
| `areas.json` | Áreas de puntaje alineadas al cap. B-1 de la CMF + comportamiento de pago + garantías y destino | 6 |
| `preguntas_entrevista.json` | Preguntas para la entrevista de voz simulada, con repregunta cuando no calza con Payku/SII | 15 |
| `fuentes_documentos.json` | Cómo conseguir cada documento (carpeta SII, Informe CMF, TGR, Previred, DICOM, Boletín Comercial, escritura, patente, cédula, F29, F22, balance…), con `en_simple` y `pasos` | 30 |
| `seed.sql` | Schema `requisitos` con una tabla por archivo; columnas principales + `datos jsonb` con el objeto completo | — |
| `tipos.ts` | Interfaces TypeScript de los JSON | — |

## Cómo cargar
```bash
psql -h localhost -p 5434 -U <usuario> -d <base> -f demo/fixtures/requisitos-credito/seed.sql
```
Crea el schema `requisitos` (idempotente: borra y recrea sus tablas). Ejemplo: `SELECT datos FROM requisitos.financistas WHERE 'micro' = ANY(segmento) AND (ventas_uf_max IS NULL OR ventas_uf_max >= 1500);`
O importar el JSON directo: `import financistas from './financistas.json'` con los tipos de `tipos.ts`.
Para regenerar `seed.sql` tras editar un JSON: `python -I gen_seed.py demo/fixtures/requisitos-credito` (el script está en esta misma carpeta). Investigación completa con fuentes: `docs/financiamiento/requisitos-credito-pyme.md`.

## Calidad de la fuente (`fuentes[].tipo`)
1. `oficial_navegador`: página del banco leída en un navegador real el 6-dic (máxima prioridad).
2. `oficial`: sitio oficial leído completo (fetch o PDF).
3. `oficial_snippet`: solo el resumen del buscador de una página oficial (el sitio bloqueó la lectura).
4. `comparador`, `prensa`, `blog`: secundarias.

`verificado=true` si el núcleo viene de 1 o 2. `campos_no_verificados` lista los campos que, aun así, salen de fuentes de menor calidad.

## Advertencias principales
- **Cobertura FOGAPE resuelta** con el reglamento de la CMF (fogape.cl, versión del 24-02-2022, arts. 2 y 16): **80%** en créditos de hasta UF 5.000 a empresas con ventas ≤ UF 25.000; **50%** en créditos de hasta UF 15.000 a empresas con ventas de UF 25.000 a 100.000; tope **UF 15.000** por deudor. El 85% y las UF 25.000 de la ficha de BancoEstado probablemente son de un programa especial (Reactiva o Chile Apoya), sin verificar. Comisión: BCI cobra 1% anual sobre lo garantizado y el reglamento pone un techo de 2%.
- **Circular UAF**: la Circular 62 de la UAF reemplazó a la 57. Esto viene del equipo y no aparece en las notas de investigación, así que no está verificado aquí.
- **Cap. B-1 de la CMF**: el texto leído es la versión SBIF de 2009 (Circular 3.476). La CMF consultó en ago-2026 un nuevo cap. 21-9 de la RAN.
- **Finanzas abiertas para empresas**: la CMF confirmó que entra en vigor en julio de 2027 (NCG 514 modificada; Carey la llama NCG 569). La fecha por tipo de cliente (empresas) **no está verificada**, y una lámina de la CMF dice "03 JUL 2028".
- **RNDPA** (deudores de pensión de alimentos, Ley 21.389): es una obligación general para todo crédito ≥ UF 50 (el banco retiene hasta 50%). Por eso en el checklist es `puntaje`. **Conflicto nuevo:** Santander lo pone como requisito de su crédito FOGAPE y la FAQ de fogape.cl como exclusión de Chile Apoya, así que para FOGAPE podría ser `eliminatorio`. Lo deciden Marco y Danilo.
- **Ley 21.848** (DO 17-10-2026) solo extiende hasta el 31-12-2028 el aporte fiscal a FOGAPE; no cambia coberturas.
- **Sin umbrales oficiales** de DSCR ni de endeudamiento en Chile. El 1,2–1,3x es práctica internacional. Los pesos de `areas.json` son hipótesis.
- **Las preguntas de entrevista son inferencia**: no hay una guía chilena publicada. Salen del B-1, de los motivos de rechazo de la ELE (datos 2013 y 2017) y de las causas que citan las fuentes.
- **Cumplo cambió**: la página oficial vigente pide persona jurídica con **$1.500.000** de facturación mensual, no los $5 millones del snippet anterior.
- **Huecos**: BICE (bloqueo anti-bot), Falabella y Ripley no publican requisitos pyme, y MACH no tiene crédito pyme. Faltan las APIs de Equifax y CCS, el estado de REDEC y datos oficiales de Tanner, Factotal, RedCapital, Incofin, Detacoop y Coopeuch.

## Cómo se usa en el producto
- `checklist.json` → **resumen gratis "¿estoy lista?"**: se evalúan los `eliminatorio` en orden. El primero que falla muestra su `mensaje_si_falla`. Los ítems de `puntaje` dicen qué le falta.
- `financistas.json` → **"dónde tienes más chance"** (pagado): se filtra por segmento, antigüedad, ventas, inicio de actividades y cliente, y se ordena con `cuando_recomendar`. La recomendación no depende de quién nos paga.
- `areas.json` → **puntaje por áreas** de `modules/riesgo` (Marco): las señales y los factores del B-1 hacen el puntaje defendible ante un comité de riesgo.
- `preguntas_entrevista.json` → **agente de voz** (ElevenLabs): guion por área. `repregunta_si` indica cuándo contrastar la respuesta con los datos de Payku/SII.
- `fuentes_documentos.json` → la sección "qué te falta y cómo conseguirlo".
