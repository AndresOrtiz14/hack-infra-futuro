---
name: datos-publicos-chile
description: APIs y datos públicos de Chile que un agente puede consultar (MINSAL farmacias de turno, datos.gob.cl, Mercado Público y Compra Ágil, indicadores UF/UTM/dólar, Ley Chile, CMF, transporte, clima, sismos y más), cómo envolverlos como servidor MCP y qué falta para que el Estado sea "agent-ready". Úsala para el track agent-ready government, cuando haya que conseguir un dato oficial chileno, armar una herramienta sobre un servicio del Estado o pensar ideas para ciudadanos y pymes frente al Estado.
---

# Datos públicos de Chile para agentes

- **Catálogo verificado** (endpoint, auth, ejemplo curl, rarezas, estado de cada API probado con fecha): `docs/referencias/apis-publicas-chile.md`. Léelo antes de prometer una fuente en la demo.
- **Servidor MCP de ejemplo, probado** contra las APIs reales: `kit/mcp-estado-chile/` (farmacias de turno, indicadores, datos.gob.cl, licitaciones). Está conectado a Claude Code por `.mcp.json` como `datos-publicos-chile`; antes hay que correr una vez `npm install` en esa carpeta. Desde Claude Code sirve para explorar las fuentes; usarlo dentro del producto depende de que la apertura permita traer plantilla (ver `CLAUDE.md`). Si no, se reescribe en el evento con lo aprendido.
- **Croma** (sponsor): API de datos de gobierno para agentes (causas judiciales, empresas, sanciones, vehículos, licitaciones, leyes; 9 países), 20.000 créditos gratis para participantes. Su enlace está en la landing del evento; revisar si trae MCP. Puede ahorrar horas de scraping.

## Lo probado el 05-12-2026 (madrugada)

| Fuente | Endpoint | Auth | Nota |
|---|---|---|---|
| Farmacias de turno (MINSAL) | `GET https://midas.minsal.cl/farmacia_v2/WS/getLocalesTurnos.php` | ninguna | JSON con `content-type: text/html`, ~150 locales de todo Chile, tarda ~3 s (cachear). **Mezcla dos cosas sin decirlo**: turnos rotativos con la fecha del turno y horario `09:00`→`08:59` (vigente hasta las 9 del día siguiente), y farmacias 24 horas (`00:00`→`23:59`) que quedan con la fecha de carga (julio de 2026 en la prueba: 69 de 147 registros). Teléfonos basura como `"+560"`. Filtrar por `comuna_nombre` normalizado |
| Indicadores | `GET https://mindicador.cl/api` (y `/api/uf/DD-MM-YYYY`) | ninguna | No oficial pero estable; replica al Banco Central. Oficiales: CMF (`api.cmfchile.cl`, key gratis) y BCCh SIE (registro) |
| Catálogo de datos abiertos | `GET https://datos.gob.cl/api/3/action/package_search?q=...&rows=5` | ninguna | CKAN. La relevancia de la búsqueda es mala: filtra por institución o tag (`fq=organization:...`). Muchos recursos son CSV/XLSX viejos |
| Licitaciones | `GET https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json?estado=activas&ticket=...` | ticket gratis (con ClaveÚnica, en chilecompra.cl/api) | Lenta; trae solo código, nombre y cierre en el listado; el detalle va por `codigo=` |
| Compra Ágil | `GET https://api2.mercadopublico.cl/v2/compra-agil?...` y `/v2/compra-agil/{codigo}` | header `ticket` | Corta a los 30 s si se busca por palabra; pedir por tramos de fecha y con pausas |
| Filas de datos.gob.cl (DataStore) | `GET https://datos.gob.cl/api/3/action/datastore_search?resource_id=...&q=...` | ninguna | 7.597 recursos consultables sin descargar. Los que sirven: **urgencias** (SAPU/SAR/hospital con dirección y coordenadas), **Registro de Empresas** (RUT, razón social, comuna) y **Registro Nacional de Trámites** (con enlace a la ficha de ChileAtiende; datos de 2023). Los `resource_id` están en el catálogo |
| Comuna desde coordenadas (MOP) | `GET https://rest-sit.mop.gob.cl/arcgis/rest/services/INTEROP/SERVICIO_DPA/MapServer/1/query?geometry=LON,LAT&geometryType=esriGeometryPoint&inSR=4326&outFields=CUT_COM,COMUNA&returnGeometry=false&f=json` | ninguna | 0,1 s. Reemplaza la DPA de Gobierno Digital, que ya no existe. Útil para "estoy aquí" desde el GPS del teléfono |
| Ley Chile (BCN) | `GET https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=...` | ninguna por ahora | Texto completo en XML para citar el artículo exacto. Da **401 intermitentes** y anuncian API-KEY con límites: cachear las normas que use la demo |
| Feriados | `GET https://api.boostr.cl/holidays.json` | ninguna | **No oficial.** `apis.digital.gob.cl` ya no existe (el dominio no resuelve) |
| Otras sin key | SINCA (calidad del aire en tiempo real), sismos (`api.xor.cl/sismo/recent`, USGS), Bencina en Línea, recorridos de Red, GTFS DTPM, InfoLobby/InfoProbidad (SPARQL), Cámara opendata | ninguna | Ver fichas 7 a 18 del catálogo |
| Con key que no alcanza a llegar | ChileAtiende (token: hasta 5 días hábiles), CMF (formulario), ClaveÚnica (solo instituciones: en la demo se simula) | — | Banco Central SIE sí da registro inmediato |

**Trampas transversales** (sección "Trampas transversales" del catálogo):
- **Errores que vuelven como éxito:** Mercado Público responde 203 con un ticket inválido; CNE, Meteochile y el Banco Central responden 200 con el error en el cuerpo. Siempre hay que revisar el cuerpo.
- **Encoding:** INE, CPLT y SII traen BOM; el Banco Central viene en latin-1; Bencina en Línea manda gzip aunque no se pida (`--compressed`).
- **Datos viejos sin aviso:** el INE en `stat.ine.cl` llega hasta abril de 2024.
- **Bloqueos:** el Senado tiene desafío de Cloudflare; el SII y el Poder Judicial tienen captcha.
- **Compra Ágil** respondió con el ticket de ejemplo de la documentación oficial, que comparte todo el mundo. Para la demo, mejor uno propio con ClaveÚnica.

**Argumento para el pitch:** Chile todavía no tiene ningún servidor MCP oficial ni `llms.txt` (gob.cl y datos.gob.cl dan 404). **Francia (data.gouv.fr) e India (MoSPI) sí tienen MCP oficial**, probado el 05-12. "Lo que Francia ya tiene, armado para Chile en 24 horas" se entiende en una frase. El catálogo trae además 10 dolores concretos de ciudadanos y pymes, cada uno con la API que lo resuelve (sección "(c)").

## Cómo hacer «agent-ready» una fuente del Estado

Lo que le falta a casi todas, y que el track premia:
1. **Una interfaz para agentes**: MCP (local por stdio y remoto por HTTP) con herramientas de intención («farmacia abierta cerca», no «getLocalesTurnos»).
2. **Normalización**: comunas y nombres sin tildes ni mayúsculas, RUT en un formato, fechas ISO, montos como número, encoding arreglado (latin-1, BOM).
3. **Frescura y procedencia en cada respuesta**: fuente, URL, fecha del dato, `al_dia: true/false` y qué significa cada campo (ej. «abierta 24 horas» vs «de turno»). Un agente que dice «no estoy seguro de que este turno siga vigente» es más confiable que uno que inventa.
4. **Resiliencia**: timeouts, reintentos con espera, caché (los servicios del Estado se caen o son lentos), y un mensaje útil cuando fallan (alternativa humana: Salud Responde 600 360 7777, ChileAtiende 101).
5. **Descubrimiento**: `llms.txt`, OpenAPI y descripciones de herramientas en español claro.
6. **Medición**: un eval que muestre cuánto mejora un agente con la capa vs sin ella.

## Dolores reales para la demo

Farmacia de turno de madrugada · requisitos y horas de un trámite (ChileAtiende) · cuánto es una multa o un pago en UF/UTM · qué ley aplica a un caso (Ley Chile) · oportunidades de venta al Estado para una pyme (Compra Ágil) · si una empresa tiene sanciones o causas (Croma) · alertas de sismos y emergencias · transporte (paraderos, GTFS).

Regla para el demo: que el agente **haga** algo con el dato (mande la dirección por WhatsApp, arme la cotización, compare dos fuentes y marque la inconsistencia), no solo que lo lea.
