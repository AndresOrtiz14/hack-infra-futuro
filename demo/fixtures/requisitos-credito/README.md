# Requisitos de crédito pyme en Chile (base de datos)

Investigación del 6-dic-2026. Datos públicos de bancos, cooperativas, CORFO, fintech y documentos oficiales. `null` = no se encontró el dato (no se inventa).

## Archivos
| Archivo | Qué es | Ítems |
|---|---|---|
| `financistas.json` | Financistas y productos: requisitos, documentos, montos, plazos, canal, cuándo recomendarlo | 24 |
| `checklist.json` | Embudo "¿estoy lista?": eliminatorios primero, luego puntaje, con `regla_maquina` | 18 |
| `areas.json` | Áreas de puntaje alineadas al cap. B-1 de la CMF + comportamiento de pago + garantías y destino | 6 |
| `preguntas_entrevista.json` | Preguntas para la entrevista de voz simulada, con repregunta cuando no calza con Payku/SII | 15 |
| `fuentes_documentos.json` | Cómo conseguir cada documento (carpeta SII, Informe CMF, TGR, Previred, DICOM, escritura, patente…) | 12 |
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
- **Cobertura FOGAPE en conflicto**: la ficha de BancoEstado dice hasta **85%** y tope **UF 25.000**; Santander, BCI, Banco de Chile y fuentes secundarias dicen **80% (ventas ≤ UF 25.000) / 50% (UF 25.000–100.000)** y tope **UF 15.000**. La fecha de la ficha es desconocida y el reglamento vigente no se pudo leer. Se priorizó lo leído en navegador y se anotó el conflicto en `bancoestado-fogape`. Comisión: BCI 1% anual sobre lo garantizado; la prima de licitación (0,49%/0,62%) puede ser otra cosa.
- **Circular UAF**: la Circular 62 de la UAF reemplazó a la 57. Esto viene del equipo y no aparece en las notas de investigación, así que no está verificado aquí.
- **Cap. B-1 de la CMF**: el texto leído es la versión SBIF de 2009 (Circular 3.476). La CMF consultó en ago-2026 un nuevo cap. 21-9 de la RAN.
- **Finanzas abiertas para empresas**: la CMF confirmó que entra en vigor en julio de 2027 (NCG 514 modificada; Carey la llama NCG 569). La fecha por tipo de cliente (empresas) **no está verificada**, y una lámina de la CMF dice "03 JUL 2028".
- **RNDPA** (deudores de pensión de alimentos, Ley 21.389): es una obligación general para todo crédito ≥ UF 50 (el banco retiene hasta 50%), no un requisito específico de FOGAPE. Por eso en el checklist es `puntaje` y no `eliminatorio`.
- **Ley 21.848** (DO 17-10-2026) solo extiende hasta el 31-12-2028 el aporte fiscal a FOGAPE; no cambia coberturas.
- **Sin umbrales oficiales** de DSCR ni de endeudamiento en Chile. El 1,2–1,3x es práctica internacional. Los pesos de `areas.json` son hipótesis.
- **Las preguntas de entrevista son inferencia**: no hay una guía chilena publicada. Salen del B-1, de los motivos de rechazo de la ELE (datos 2013 y 2017) y de las causas que citan las fuentes.
- **Huecos**: Security, BICE, Internacional, Falabella, Ripley y MACH no publican requisitos pyme. Faltan proceso y costo del Boletín Comercial, APIs de Equifax/CCS y estado de REDEC. Los umbrales de Sercotec Crece se contradicen.

## Cómo se usa en el producto
- `checklist.json` → **resumen gratis "¿estoy lista?"**: se evalúan los `eliminatorio` en orden. El primero que falla muestra su `mensaje_si_falla`. Los ítems de `puntaje` dicen qué le falta.
- `financistas.json` → **"dónde tienes más chance"** (pagado): se filtra por segmento, antigüedad, ventas, inicio de actividades y cliente, y se ordena con `cuando_recomendar`. La recomendación no depende de quién nos paga.
- `areas.json` → **puntaje por áreas** de `modules/riesgo` (Marco): las señales y los factores del B-1 hacen el puntaje defendible ante un comité de riesgo.
- `preguntas_entrevista.json` → **agente de voz** (ElevenLabs): guion por área. `repregunta_si` indica cuándo contrastar la respuesta con los datos de Payku/SII.
- `fuentes_documentos.json` → la sección "qué te falta y cómo conseguirlo".
