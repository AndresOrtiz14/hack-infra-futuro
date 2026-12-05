# APIs y datos públicos de Chile que un agente puede consultar hoy

**Catálogo verificado para el track "Agent-ready government" (Hack Infra Futuro, diciembre 2026).**

- **Cuándo se probó:** el **5 de diciembre de 2026, entre las 00:23 y las 00:50** (hora de Chile, UTC−3).
- **Cómo se probó:** con `curl -s --max-time 15 -A "Mozilla/5.0 (compatible; catalogo-apis/1.0)"`. Todo fue GET, salvo un `initialize` MCP de solo lectura contra data.gouv.fr. No se creó ni se modificó nada.
- **Qué significa cada marca:**
  - ✅ respondió sin key en la prueba.
  - 🔑 pide key, ticket o token. La documentación se revisó y el endpoint respondió con su error de autenticación.
  - ❌ caído, sin API pública o bloqueado para bots.
- **Tamaños y tiempos:** son los de esa prueba. Pueden cambiar a otra hora.

Variable que usan todos los ejemplos:

```bash
UA='Mozilla/5.0 (compatible; catalogo-apis/1.0)'
```

---

## Tabla resumen (ordenada por utilidad para una demo; primero las que no piden key)

| # | Nombre | Estado | Auth | Endpoint de ejemplo |
|---|---|---|---|---|
| 1 | Farmacias de turno y todos los locales (MINSAL) | ✅ | ninguna | `https://midas.minsal.cl/farmacia_v2/WS/getLocalesTurnos.php` (y `getLocales.php`) |
| 2 | Indicadores UF/UTM/dólar (mindicador.cl, **no oficial**) | ✅ | ninguna | `https://mindicador.cl/api/uf/05-12-2026` |
| 3 | datos.gob.cl (CKAN: búsqueda y metadatos) | ✅ | ninguna | `https://datos.gob.cl/api/3/action/package_search?q=farmacias&rows=2` |
| 4 | datos.gob.cl DataStore (consultar filas: urgencias, empresas, trámites) | ✅ | ninguna | `https://datos.gob.cl/api/3/action/datastore_search?resource_id=2c44d782-3365-44e3-aefb-2c8b8363a1bc&limit=1` |
| 5 | Comuna a partir de coordenadas (MOP, ArcGIS REST de la DPA) | ✅ | ninguna | `https://rest-sit.mop.gob.cl/arcgis/rest/services/INTEROP/SERVICIO_DPA/MapServer/1/query?geometry=-73.0498,-36.8270&geometryType=esriGeometryPoint&inSR=4326&outFields=CUT_COM,COMUNA&returnGeometry=false&f=json` |
| 6 | Ley Chile, XML de normas y búsqueda (BCN) | ✅ (a veces da 401, ver ficha) | ninguna por ahora (anuncian API-KEY) | `https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=61438` |
| 7 | datos.bcn.cl, SPARQL (normas, votaciones, presupuesto) | ✅ | ninguna | `https://datos.bcn.cl/sparql` |
| 8 | Cámara de Diputados opendata | ✅ | ninguna | `https://opendata.camara.cl/camaradiputados/WServices/WSLegislativo.asmx/retornarVotacionesXAnno?prmAnno=2026` |
| 9 | SINCA, calidad del aire en tiempo real (MMA) | ✅ | ninguna | `https://sinca.mma.gob.cl/index.php/json/listadomapa2k19/` |
| 10 | Bencina en Línea, precios por estación (API interna de la web de la CNE) | ✅ | ninguna | `https://api.bencinaenlinea.cl/api/busqueda_estacion_filtro` |
| 11 | Red Movilidad, recorridos (API interna de red.cl) | ✅ | ninguna | `https://www.red.cl/restservice_v2/rest/conocerecorrido?codsint=506` |
| 12 | GTFS de Santiago (DTPM) | ✅ | ninguna | `https://www.dtpm.cl/descargas/gtfs/GTFS_20261114_v2.zip` |
| 13 | Sismos: CSN (HTML/RSS), USGS y xor.cl (no oficial) | ✅ | ninguna | `https://api.xor.cl/sismo/recent` |
| 14 | InfoLobby, SPARQL (CPLT) | ✅ | ninguna | `https://datosinfolobby.cplt.cl/sparql` |
| 15 | InfoProbidad, SPARQL (CPLT) | ✅ | ninguna | `https://datos.cplt.cl/sparql` |
| 16 | INE, SDMX (stat.ine.cl) | ✅ (datos atrasados) | ninguna | `https://stat.ine.cl/restsdmx/sdmx.ashx/GetData/ENE_TDD/all` |
| 17 | Feriados (api.boostr.cl, **no oficial**) | ✅ | ninguna | `https://api.boostr.cl/holidays.json` |
| 18 | CPLT, CSV de reclamos y casos | ✅ | ninguna | `https://consejotransparencia.cl/transparencia_activa/datoabierto/archivos/casos.csv` |
| 19 | ClaveÚnica, configuración OIDC | ✅ (integrarse pide credenciales) | OIDC | `https://accounts.claveunica.gob.cl/openid/.well-known/openid-configuration` |
| 20 | **Compra Ágil v2** (ChileCompra) | 🔑 (✅ con el ticket de ejemplo) | ticket en el header | `https://api2.mercadopublico.cl/v2/compra-agil?estado=publicada&region=8&tamano_pagina=10` |
| 21 | **Mercado Público v1**: licitaciones, órdenes de compra y empresas | 🔑 (✅ con el ticket de ejemplo) | `ticket=` en la URL | `https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json?estado=activas&ticket=…` |
| 22 | CMF (UF, dólar, UTM, IPC, TMC…) | 🔑 | apikey (formulario) | `https://api.cmfchile.cl/api-sbifv3/recursos_api/uf?apikey=…&formato=json` |
| 23 | Banco Central, BDE/SIE | 🔑 | registro inmediato y gratis | `https://si3.bcentral.cl/SieteRestWS/SieteRestWS.ashx?user=…&pass=…&function=GetSeries&timeseries=F073.TCO.PRE.Z.D` |
| 24 | CNE, API de combustibles (oficial) | 🔑 | Bearer (registro) | `https://api.cne.cl/api/v4/estaciones` |
| 25 | Meteochile, servicios climáticos (DMC) | 🔑 | usuario + token (registro) | `https://climatologia.meteochile.gob.cl/application/servicios/getDatosRecientesEma/330020` |
| 26 | ChileAtiende, API de fichas de trámites | 🔑 | access_token (formulario, hasta 5 días hábiles) | `https://www.chileatiende.gob.cl/api/fichas` |
| ❌ | Feriados y DPA de Gobierno Digital (`apis.digital.gob.cl`) | ❌ (el dominio no existe) | — | `https://apis.digital.gob.cl/fl/feriados/2026` |
| ❌ | Senado, tramitación (wspublico) | ❌ (desafío de Cloudflare, 403) | — | `https://tramitacion.senado.cl/wspublico/tramitacion.php?boletin=8924` |
| ❌ | API de la Ley del Lobby (leylobby.gob.cl) | ❌ (404) → usar InfoLobby (#14) | — | `https://www.leylobby.gob.cl/api/v1/instituciones` |
| ❌ | SENAPRED, alertas | ❌ (sin API pública; la web usa AppSync interno) | — | `https://senapred.cl/alertas/` |
| ❌ | SII, Poder Judicial, web del Registro de Empresas, EFE, SHOA, Servel, Diario Oficial, DEIS, Mineduc, IDE | ❌ sin API (web, descargas o captcha) | — | ver la sección ❌ |

---

## Sección ✅: responden sin key

### 1. Farmacias de turno (MINSAL) ✅

- **Qué es:** el servicio que alimenta "Farmacias de turno" del MINSAL. `getLocalesTurnos.php` entrega los locales de turno de hoy en todo Chile. `getLocales.php` entrega todos los locales con su horario del día.
- **URL base:** `https://midas.minsal.cl/farmacia_v2/WS/`

```bash
curl -s --max-time 15 -A "$UA" 'https://midas.minsal.cl/farmacia_v2/WS/getLocalesTurnos.php'
curl -s --max-time 15 -A "$UA" 'https://midas.minsal.cl/farmacia_v2/WS/getLocales.php'
```

- **Respuesta:** `HTTP 200`, 63 KB en 2,9 s, 147 locales. `getLocales` pesa 667 KB y trae 1.546 locales.

```json
[{"fecha":"2026-12-04","local_id":"2","fk_region":"6","fk_comuna":"56","fk_localidad":"12",
  "local_nombre":"CRUZ VERDE","comuna_nombre":"LA CALERA","localidad_nombre":"LA CALERA",
  "local_direccion":"AVENIDA JJ PEREZ 202","funcionamiento_hora_apertura":"09:00:00",
  "funcionamiento_hora_cierre":"08:59:00","local_telefono":"2724714",
  "local_lat":"-32.788023","local_lng":"-71.189784","funcionamiento_dia":"viernes"}, ...]
```

- **Auth:** ninguna. `Access-Control-Allow-Origin: *`, detrás de Cloudflare.
- **Límites:** no están documentados. No acepta filtros: siempre entrega todo el país y hay que filtrar en el cliente.
- **Rarezas:**
  - Es JSON, pero llega con `Content-Type: text/html; charset=UTF-8`.
  - **Los dos servicios usan distinto formato de fecha.** `getLocalesTurnos` usa `2026-12-04` y `getLocales` usa `05-12-26`.
  - **El turno cruza la medianoche** (09:00 → 08:59). A las 00:30 del 05-12, 75 locales venían con `fecha` 2026-12-04, es decir, el turno de ayer que sigue vigente, y solo 3 con 2026-12-05.
  - **Hay 69 locales con fecha 2026-07-01.** Son locales de "URGENCIA" (por ejemplo "URGENCIA - CRUZ VERDE") que abren de 00:00 a 23:59. La fecha no significa que el dato esté viejo, pero si el agente compara `fecha == hoy` los va a descartar sin querer.
  - **`fk_region` es un código interno del MINSAL, no el CUT.** Por ejemplo, Valparaíso, Viña y La Calera vienen con `"6"`.
  - `comuna_nombre` viene en mayúsculas y a veces sin tildes (`CONCEPCION`). Hay que normalizar antes de comparar.
  - Los teléfonos vienen en formatos mezclados (`2724714`, `+56332415940`).
  - La cobertura es parcial: 1.546 locales en total.
- **Idea para un agente:** un agente de voz que responde a las 3 a. m. "¿qué farmacia está abierta cerca?".
  1. Pasa la ubicación a comuna con la API #5.
  2. Filtra por comuna.
  3. Ordena por distancia usando `local_lat` y `local_lng`.
  4. Lee la dirección, el horario y el teléfono.
  5. Manda la ubicación por SMS o WhatsApp.

### 2. Indicadores económicos: mindicador.cl ✅ (no oficial)

- **Qué es:** un servicio comunitario muy usado que replica la UF, el IVP, el dólar, el euro, la UTM, el IPC, el IMACEC y la TPM. Las fuentes oficiales son la CMF (#22) y el Banco Central (#23), y ambas piden key.
- **URL base:** `https://mindicador.cl/api`

```bash
curl -s --max-time 15 -A "$UA" 'https://mindicador.cl/api'               # todos los indicadores de hoy
curl -s --max-time 15 -A "$UA" 'https://mindicador.cl/api/uf/05-12-2026' # un día específico
curl -s --max-time 15 -A "$UA" 'https://mindicador.cl/api/utm'           # serie reciente
```

```json
{"version":"1.7.0","autor":"mindicador.cl","codigo":"uf","nombre":"Unidad de fomento (UF)",
 "unidad_medida":"Pesos","serie":[{"fecha":"2026-12-05T03:00:00.000Z","valor":41474.35}]}
```

En la prueba, la UTM de diciembre 2026 fue 72.802 y el dólar observado del 04-12 fue 1.026,10.

- **Auth:** ninguna. CORS `*`. Cada llamada tarda alrededor de 1 s.
- **Límites:** no publicados.
- **Rarezas:**
  - No es una fuente del Estado. Hay que decirlo en la demo.
  - Las fechas vienen en UTC (`T03:00:00.000Z`), que corresponde a la medianoche en Chile. Si se convierten mal, el día queda corrido en uno.
  - La fecha de la URL va en formato `DD-MM-AAAA`.
- **Idea para un agente:** responder "¿cuánto son 12 UF en pesos hoy?" o "¿cuánto es una multa de 3 UTM?" y pasarlo a pesos en la misma respuesta.

### 3. datos.gob.cl: API de CKAN (búsqueda y metadatos) ✅

- **Qué es:** el portal nacional de datos abiertos. Al 05-12 tenía 3.172 datasets.
- **URL base:** `https://datos.gob.cl/api/3/action/`

```bash
curl -s --max-time 15 -A "$UA" 'https://datos.gob.cl/api/3/action/package_search?q=farmacias&rows=2'
curl -s --max-time 15 -A "$UA" 'https://datos.gob.cl/api/3/action/package_show?id=establecimientos-de-salud-vigentes'
curl -s --max-time 15 -A "$UA" 'https://datos.gob.cl/api/3/action/status_show'
```

```json
{"help":"https://datos.gob.cl/api/3/action/help_show?name=package_search","success":true,
 "result":{"count":9,"results":[{"name":"...","title":"...","organization":{...},
 "resources":[{"id":"...","format":"CSV","url":"...","datastore_active":true}]}]}}
```

- **Auth:** ninguna. CORS `*`. Cada llamada tarda unos 0,6 s.
- **Límites:** `rows=1000` funcionó. Bajar todo el catálogo son 4 llamadas de unos 3 s cada una.
- **Rarezas:**
  - La relevancia del buscador es mala. Conviene filtrar por organización o etiqueta.
  - `fq=res_extras_datastore_active:true` devuelve 0 resultados: ese filtro no está indexado. Para saber qué tiene DataStore hay que recorrer `resources[].datastore_active`.
  - Muchos datasets están viejos: 1.187 de 3.172 se modificaron por última vez en 2015.
  - Los formatos más comunes son CSV (5.239), XLSX (2.590), RAR (1.990), XLS y PDF.
- **Idea para un agente:** una herramienta `buscar_dataset(tema)` que devuelve el título, la institución, la fecha de actualización y si se puede consultar en línea (DataStore) o solo descargar.

### 4. datos.gob.cl: DataStore (consultar filas sin descargar) ✅

- **Qué es:** consultas fila a fila sobre recursos cargados al DataStore. **Al 05-12 había 7.597 recursos con DataStore en 1.907 datasets.** Los conté recorriendo los 3.172 datasets.
  - La mayoría son de Dipres (469 datasets).
  - Le siguen municipios como Maule, Aysén y Arica, la DGAC (114), Minería, Subtel, Sernatur, Aduanas, MMA, el IPS y Gobierno Digital.
- **Endpoint:** `datastore_search`. Acepta `q` (texto libre), `filters` (JSON de igualdad), `fields`, `limit` y `offset`.

```bash
# Urgencias (SAPU/SAR/hospital) de una comuna
curl -s --max-time 15 -A "$UA" -G 'https://datos.gob.cl/api/3/action/datastore_search' \
  --data-urlencode 'resource_id=2c44d782-3365-44e3-aefb-2c8b8363a1bc' \
  --data-urlencode 'filters={"ComunaGlosa":"Concepción","TieneServicioUrgencia":"SI"}' \
  --data-urlencode 'fields=EstablecimientoGlosa,TipoUrgencia,NombreVia,Numero' --data-urlencode 'limit=3'
# → total 8: "SAPU O'HIGGINS" (Salas 538), "SAR Víctor Manuel Fernández" (Juan Bosco 406), "SAR Tucapel" (Ejército 1059)…

# Buscar empresas por texto en el Registro de Empresas y Sociedades
curl -s --max-time 15 -A "$UA" -G 'https://datos.gob.cl/api/3/action/datastore_search' \
  --data-urlencode 'resource_id=fd2b91b0-eb8e-45f1-98d0-1f3316bb6468' --data-urlencode 'q=panaderia' \
  --data-urlencode 'fields=RUT,Razon Social,Comuna Social,Anio' --data-urlencode 'limit=2'
# → {"RUT":"76294563-0","Razon Social":"PANADERIA EL CHE LIMITADA","Comuna Social":"TEMUCO","Anio":"2013"}

# Registro Nacional de Trámites (nómina vigente a julio 2023), con enlace a la ficha de ChileAtiende
curl -s --max-time 15 -A "$UA" -G 'https://datos.gob.cl/api/3/action/datastore_search' \
  --data-urlencode 'resource_id=6a0619e4-f7ee-46e5-9b3f-29ac07adab1f' --data-urlencode 'q=licencia de conducir' --data-urlencode 'limit=2'
# → total 7: "Canje de Licencia de Conducir Peruana" (Subsecretaría de Transportes), "Bloqueo de licencia de conducir" (Registro Civil)…
```

- **Recursos con DataStore que valen la pena:**

| Dataset | `resource_id` | Probado |
|---|---|---|
| Establecimientos de salud vigentes (MINSAL/DEIS, actualizado 02-12-2026) | `2c44d782-3365-44e3-aefb-2c8b8363a1bc` | ✅ trae coordenadas, si tiene urgencia, tipo, dependencia y dirección |
| Registro de Empresas y Sociedades (Economía) | `fd2b91b0-eb8e-45f1-98d0-1f3316bb6468` | ✅ este recurso tiene 20.671 filas; el dataset tiene más recursos |
| Registro Nacional de Trámites, nómina vigente a julio 2023 (Gobierno Digital) | `6a0619e4-f7ee-46e5-9b3f-29ac07adab1f` | ✅ trae canales, si hay pago, si pide autenticación y la URL de la ficha de ChileAtiende |
| INAPI: solicitudes de marcas / de patentes | `e0840095-fca1-4934-b50d-aa28bb8df5aa` / `d87e78f5-2197-47c0-8507-8bb4701d576c` | DataStore activo según el catálogo; no lo consulté |
| Establecimientos de óptica (MINSAL) | `65bea04a-062f-4aba-ad68-805040f9037c` | DataStore activo según el catálogo; no lo consulté |

- **Rarezas:**
  - **`datastore_search_sql` está deshabilitado.** Responde `400 "Action name not known: datastore_search_sql"`.
  - Los nombres de campo vienen con espacios y a veces con `?` en lugar de `¿` (por ejemplo `"?Considera pago?"`).
  - Todo llega como texto, incluidos los números.
  - El Registro Nacional de Trámites es de 2023.
  - Los CSV originales varían mucho. Encontré archivos con BOM UTF-8, separador `;`, fin de línea CRLF y hasta filas de título antes del encabezado, como en el CSV de pensiones del IPS. El DataStore entrega todo eso ya normalizado en JSON.
- **Idea para un agente:**
  - Ante "me corté la mano, ¿dónde hay un SAR abierto en Concepción?", filtrar urgencias por comuna y responder con la dirección.
  - Ante "¿qué necesito para renovar la licencia?", buscar en el Registro de Trámites y dar el enlace a la ficha de ChileAtiende.

### 5. Comuna a partir de coordenadas: MOP, ArcGIS REST de la DPA ✅

- **Qué es:** el servicio de interoperabilidad del MOP con la División Político-Administrativa. Tiene 4 capas: 0 entidades rurales, 1 comunas, 2 provincias y 3 regiones. **Reemplaza a la API de DPA de `apis.digital.gob.cl`, que ya no existe** (ver la sección ❌).
- **URL base:** `https://rest-sit.mop.gob.cl/arcgis/rest/services/INTEROP/SERVICIO_DPA/MapServer`

```bash
# ¿En qué comuna cae este punto? (lon,lat en WGS84)
curl -s --max-time 15 -A "$UA" 'https://rest-sit.mop.gob.cl/arcgis/rest/services/INTEROP/SERVICIO_DPA/MapServer/1/query?geometry=-73.0498,-36.8270&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=CUT_COM,COMUNA,PROVINCIA,REGION&returnGeometry=false&f=json'
# Comunas de una región
curl -s --max-time 15 -A "$UA" "https://rest-sit.mop.gob.cl/arcgis/rest/services/INTEROP/SERVICIO_DPA/MapServer/1/query?where=CUT_REG%3D%2708%27&outFields=CUT_COM,COMUNA&returnGeometry=false&f=json"
# Capas y campos
curl -s --max-time 15 -A "$UA" 'https://rest-sit.mop.gob.cl/arcgis/rest/services/INTEROP/SERVICIO_DPA/MapServer/layers?f=json'
```

```json
{"displayFieldName":"CUT_COM", ...,
 "features":[{"attributes":{"CUT_COM":"08101","COMUNA":"Concepción","PROVINCIA":"Concepción","REGION":"Biobío"}}]}
```

- **Auth:** ninguna. Cada consulta tarda unos 0,1 s.
- **Rarezas:**
  - Llega con `Content-Type: text/plain` aunque es JSON.
  - El CUT tiene cero a la izquierda (`"08101"`). Hay que guardarlo como texto.
  - Es el estándar ArcGIS (`where`, `geometry`, `outFields`, `f=json`).
- **Idea para un agente:** pasar la posición GPS del usuario a una comuna normalizada, con el CUT oficial y los nombres con tildes. Con eso se cruza con farmacias, urgencias, calidad del aire o Compra Ágil por región.

### 6. Ley Chile (BCN): XML de normas y búsqueda ✅ (con salvedades)

- **Qué es:** el texto completo y vigente de leyes, decretos y otras normas, más la búsqueda por texto.
- **URL base:** `https://www.leychile.cl/Consulta/obtxml`

```bash
# Texto completo de una norma (Ley 19.496 del Consumidor)
curl -s --max-time 15 -A "$UA" 'https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=61438'
# Búsqueda por texto
curl -s --max-time 15 -A "$UA" 'https://www.leychile.cl/Consulta/obtxml?opt=61&cadena=proteccion%20de%20datos&cantidad=3'
```

Respuesta de `opt=7`: 303 KB, con 170 `EstructuraFuncional`:

```xml
<Norma xmlns="http://www.leychile.cl/esquemas" normaId="1186150" fechaVersion="2022-12-15" derogado="no derogado">
  <Identificador fechaPromulgacion="2022-11-09" fechaPublicacion="2022-12-15">
    <TiposNumeros><TipoNumero><Tipo>Decreto</Tipo><Numero>1119 EXENTO</Numero></TipoNumero></TiposNumeros> ...
  <EstructurasFuncionales><EstructuraFuncional ...><Texto>...</Texto>
```

Respuesta de `opt=61`:

```xml
<Normas total='3885' fechaGeneracion='2026-12-05'><Norma><IdNorma>1209272</IdNorma>
  <TiposNumeros><TipoNumero>...<Compuesto>Ley-21719</Compuesto></TipoNumero></TiposNumeros>
  <FechaPublicacion>13-DIC-2024</FechaPublicacion><TituloNorma>REGULA L...
```

- **`idNorma` útiles:**

| `idNorma` | Norma |
|---|---|
| 61438 | Ley 19.496 del Consumidor |
| 1209272 | Ley 21.719 de Datos Personales |
| 1138479 | Ley 21.180 de Transformación Digital |
| 1169399 | Decreto 20/2021, Política Nacional de IA |

- **Auth:** por ahora ninguna, pero hay cambio en curso (ver Rarezas).
- **Límites:** existen, pero no están publicados.
- **Rarezas:**
  - **Algunas búsquedas devolvieron `HTTP 401` intermitente.** La respuesta fue una página HTML que dice que "se ha implementado una API que reemplazará el acceso actual" y que la nueva versión "requiere el uso de una API-KEY" con límites de uso. Remite a `https://www.bcn.cl/leychile/consulta/legislacion_abierta_web_service`, una página en JavaScript que no pude leer.
  - Una misma consulta dio 401 y minutos después 200. Las URL ya consultadas las sirve el caché de CloudFront (`x-cache: Hit`).
  - CORS solo permite `https://www.bcn.cl`, así que hay que llamar desde el servidor y no desde el navegador.
  - La ruta `www.bcn.cl/leychile/consulta/obtxml` devuelve 401: usar el dominio `www.leychile.cl`.
  - El XML trae entidades HTML (`&#243;`) y textos largos.
- **Idea para un agente:** ante "¿me pueden cobrar por la bolsa?" o "¿cuántos días de feriado me corresponden?", buscar la norma, traer el artículo exacto y **citar el artículo y el `idNorma`**. Cachear las normas más consultadas para no depender del 401.

### 7. datos.bcn.cl: SPARQL ✅

- **Qué es:** el grafo de datos abiertos de la BCN: normas, votaciones de proyectos, sesiones y ejecución presupuestaria.
- **Endpoint:** `https://datos.bcn.cl/sparql` (Virtuoso).

```bash
curl -s --max-time 25 -A "$UA" -G 'https://datos.bcn.cl/sparql' \
  --data-urlencode 'query=SELECT ?c (COUNT(?s) AS ?n) WHERE { ?s a ?c } GROUP BY ?c ORDER BY DESC(?n) LIMIT 8' \
  --data-urlencode 'format=json'
```

Respuesta (resumida), en `application/sparql-results+json`:

| Clase | Cantidad |
|---|---|
| `bcn-resources#VotoProyectoDeLey` | 1.867.716 |
| `bcn-resources#SeccionRecurso` | 1.172.666 |
| `presupuesto/vocabulario/EjecucionPresupuesto` | 902.068 |
| `bcn-norms#Norm` | 748.821 |
| `bcn-sessiondaily#Asistente` | 501.750 |

- **Auth:** ninguna. Responde en menos de 1 s.
- **Rarezas:** hay que conocer la ontología (`http://datos.bcn.cl/ontologies/...`). Lo mejor es explorar primero con consultas de conteo como la del ejemplo.
- **Idea para un agente:** responder "¿cómo votó mi diputado el proyecto X?" uniendo votos y parlamentarios.

### 8. Cámara de Diputados: opendata ✅

- **Qué es:** servicios web ASMX de la Cámara con proyectos, votaciones, mociones y diputados.
- **URL base:** `https://opendata.camara.cl/camaradiputados/WServices/`

```bash
curl -s --max-time 15 -A "$UA" 'https://opendata.camara.cl/camaradiputados/WServices/WSLegislativo.asmx/retornarProyectoLey?prmNumeroBoletin=8924-07'
curl -s --max-time 15 -A "$UA" 'https://opendata.camara.cl/camaradiputados/WServices/WSLegislativo.asmx/retornarVotacionesXAnno?prmAnno=2026'
curl -s --max-time 15 -A "$UA" 'https://opendata.camara.cl/camaradiputados/WServices/WSLegislativo.asmx/retornarMocionesXAnno?prmAnno=2026'
curl -s --max-time 15 -A "$UA" 'https://opendata.camara.cl/camaradiputados/WServices/WSDiputado.asmx/retornarDiputadosPeriodoActual'
```

```xml
<VotacionesColeccion xmlns="http://opendata.camara.cl/camaradiputados/v1">
  <Votacion><Id>91820</Id><Descripcion>Boletín N° 16397-15</Descripcion>
    <Fecha>2026-12-02T13:17:07</Fecha><TotalSi>134</TotalSi><TotalNo>1</TotalNo><TotalAbstencion>0</TotalAbstencion>...
```

- **Auth:** ninguna. CORS `*`. Las votaciones de 2026 pesan 798 KB y llegan en 0,7 s.
- **Métodos de `WSLegislativo`:**

| Proyectos | Votaciones | Períodos y legislaturas | Otros |
|---|---|---|---|
| `retornarProyectoLey` | `retornarVotacionesXAnno` | `retornarLegislaturaActual` | `retornarMaterias` |
| `retornarProyectosLeyxNumeroLey` | `retornarVotacionesXProyectoLey` | `retornarLegislaturas` | `retornarTramitesConstitucionales` |
| `retornarMocionesXAnno` | `retornarVotacionDetalle` | `retornarPeriodoLegislativoActual` | `retornarTramitesReglamentarios` |
| `retornarMensajesXAnno` | | `retornarPeriodosLegislativos` | `retornarDocumentoIngresoProyectoLey` |

- **Rarezas:**
  - Los métodos están repartidos en varios `.asmx`. Si se llama al servicio equivocado, por ejemplo `WSSala.asmx/retornarVotacionesXAnno`, responde `500 text/plain "El nombre de método ... no es válido"`.
  - **Hay un error en los datos:** en `retornarDiputadosPeriodoActual`, 155 diputados vienen con `FechaInicio` 2030-03-10, que parece ser la fecha de término.
  - Es XML con namespace.
- **Idea para un agente:** "¿qué proyectos sobre pesca se presentaron este año y cómo se votaron?".

### 9. SINCA: calidad del aire en tiempo real (Ministerio del Medio Ambiente) ✅

```bash
curl -s --max-time 15 -A "$UA" 'https://sinca.mma.gob.cl/index.php/json/listadomapa2k19/'
```

Trae 121 estaciones en 1,5 MB y tarda unos 1,6 s. Cada estación tiene esta forma:

```json
{"nombre":"Consultorio - San Vicente","comuna":"Talcahuano","latitud":...,"longitud":...,"region":"Región del Biobío",
 "realtime":[{"code":"PM25","name":"MP-2,5","datetime":"2026-12-04 23:40 hrs. UTC-04",
   "tableRow":{"status":"bueno","statuscode":1,"value":9,"unit":"&micro;g&#8725;m<sup>3</sup>","icap":18,"datetime":"2026-12-04 22:00"},
   "info":{"cols":[...],"rows":[/* últimas 24 h */]}}, ...]}
```

- **Auth:** ninguna. CORS `*`.
- **Rarezas:**
  - Las unidades vienen como entidades HTML (`&micro;`) y las tildes escapadas (`ó`).
  - El campo `datetime` trae "UTC-04".
  - Si no hay dato, `tableRow` viene vacío (`{}`).
  - Siempre entrega todo el país.
- **Idea para un agente:** avisar "hoy en Temuco la calidad del aire está en alerta, no prenda la leña" o informar a una persona asmática antes de salir.

### 10. Bencina en Línea: precios por estación ✅ (API interna, sin documentación)

- **Qué es:** la API que usa la web `bencinaenlinea.cl` de la CNE. La versión oficial y documentada es la #24, que pide token.

```bash
curl -s --compressed --max-time 15 -A "$UA" 'https://api.bencinaenlinea.cl/api/busqueda_estacion_filtro'
```

Trae 1.818 estaciones en 213 KB comprimidos:

```json
{"data":[{"id":29,"marca":5,"direccion":"VIVAR 402","latitud":"-20.2133","longitud":"-70.1485","region":"Tarapacá","comuna":"Iquique",
  "combustibles":[{"nombre_corto":"93","nombre_largo":"Gasolina 93","precio":"1620.000","unidad_cobro":"$/L",
   "precio_fecha":"2026-12-03 08:23:12","actualizado":"hace 1 día","tipo_atencion_nombre":"AutoServicio"}, ...]}]}
```

- **Auth:** ninguna. CORS `*`.
- **Rarezas:**
  - **La respuesta llega comprimida con gzip aunque no se pida.** Sin `--compressed` se ven bytes binarios.
  - Los precios vienen como texto (`"1620.000"`).
  - Al ser una API interna, puede cambiar sin aviso.
- **Idea para un agente:** para transportistas o pymes de reparto, responder "¿dónde está el diésel más barato en mi ruta?".

### 11. Red Movilidad (Santiago): recorridos ✅ (API interna de red.cl)

```bash
curl -s --max-time 15 -A "$UA" 'https://www.red.cl/restservice_v2/rest/getservicios/all'          # lista de servicios
curl -s --max-time 15 -A "$UA" 'https://www.red.cl/restservice_v2/rest/conocerecorrido?codsint=506' # recorrido y paraderos
```

```json
{"negocio":{"id":5,"nombre":"Buses Metropolitana S.A.","color":"#0093B3"},
 "ida":{"id":169,"horarios":[{"tipoDia":"Lunes a Viernes","inicio":"00:00","fin":"23:59"}],"paraderos":[{"id":1121, ...
```

- **Auth:** ninguna.
- **Rarezas:**
  - CORS solo permite `https://www.red.cl`, así que hay que llamar desde el servidor.
  - El servidor es `BaseHTTP/0.6 Python`. Es interno y no tiene documentación.
  - **Predicción de llegada a paraderos:** la página `https://www.red.cl/planifica-tu-viaje/cuando-llega/?codsimt=PA433` trae un JWT incrustado (`$jwt`) que usa un servicio interno. No hay API pública ni la usé.
  - El atajo no oficial `https://api.xor.cl/red/bus-stop/PA433` dio **timeout** dos veces ❌.
- **Idea para un agente:** responder "¿qué micro me lleva de X a Y?" combinando estos recorridos con el GTFS (#12).

### 12. GTFS de Santiago (DTPM) ✅

```bash
curl -s -I --max-time 15 -A "$UA" 'https://www.dtpm.cl/descargas/gtfs/GTFS_20261114_v2.zip'
```

- **Respuesta:** `200 application/zip`, 12,8 MB, `Last-Modified: Mon, 16 Nov 2026`. Acepta `Range`, por lo que se puede bajar por partes.
- **Rareza:** el nombre del archivo cambia con cada versión. El enlace vigente hay que leerlo de `https://www.dtpm.cl/index.php/gtfs-vigente`.
- **Idea para un agente:** planificar viajes sin conexión (horarios y paradas) dentro del servidor MCP.

### 13. Sismos ✅

No hay API JSON oficial del CSN. Estas son las opciones probadas:

```bash
curl -s --max-time 15 -A "$UA" 'https://www.sismologia.cl/'   # HTML estático (S3); tabla con los últimos sismos
curl -s --max-time 15 -A "$UA" 'https://www.sismologia.cl/sismicidad/catalogo/2026/12/20261204.html'  # catálogo del día
curl -s --max-time 15 -A "$UA" 'https://evtdb.csn.uchile.cl/feed'   # RSS del CSN, 1,5 MB
curl -s --max-time 15 -A "$UA" 'https://api.xor.cl/sismo/recent'    # JSON no oficial que replica sismologia.cl
curl -s --max-time 15 -A "$UA" 'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=2026-12-01&minlatitude=-56&maxlatitude=-17&minlongitude=-76&maxlongitude=-66&minmagnitude=4'
```

- **sismologia.cl:** una fila de la tabla se ve así: `2026-12-05 00:08:47 · 30 km al SO de San Pedro de Atacama · 127 km · 2.7`. El informe de cada sismo está en `/sismicidad/informes/2026/12/396081.html`.
- **xor.cl:** responde `{"status_code":0,"events":[{"id":"396081","local_date":"2026-12-05 00:08:47",...}]}` con CORS `*`.
- **Rarezas:**
  - El RSS de evtdb viene desordenado: los primeros items son de 2025.
  - `evtdb.csn.uchile.cl/fdsnws/...` da 404, así que no hay FDSN propio.
  - USGS es oficial pero de EE.UU. y solo trae los sismos más grandes.
- **Idea para un agente:** responder por voz "¿fue fuerte el temblor?" con magnitud, epicentro y hora, y enlazar a la ficha oficial del CSN.

### 14 y 15. InfoLobby e InfoProbidad: SPARQL del CPLT ✅

```bash
# InfoLobby: audiencias, viajes y donativos (Ley 20.730)
curl -s --max-time 25 -A "$UA" -G 'https://datosinfolobby.cplt.cl/sparql' \
  --data-urlencode 'query=SELECT ?c (COUNT(?s) AS ?n) FROM <https://datosinfolobby.cplt.cl/infolobby> WHERE { ?s a ?c } GROUP BY ?c ORDER BY DESC(?n) LIMIT 12' \
  --data-urlencode 'format=application/sparql-results+json'
# InfoProbidad: declaraciones de patrimonio e intereses
curl -s --max-time 25 -A "$UA" -G 'https://datos.cplt.cl/sparql' \
  --data-urlencode 'query=SELECT ?g (COUNT(*) AS ?n) WHERE { GRAPH ?g { ?s ?p ?o } } GROUP BY ?g ORDER BY DESC(?n) LIMIT 3' \
  --data-urlencode 'format=application/sparql-results+json'
```

- **InfoLobby:** el grafo `https://datosinfolobby.cplt.cl/infolobby` tiene 299 millones de tripletas. Clases principales: `cplt#Asistencia` (2,8 millones), `RegistroEntidad` (2,5 millones), `RepresentadoAudiencia` (1,7 millones), `AudienciaTiempoInstante` (980 mil), `Gasto` (1,1 millones).
- **InfoProbidad:** el grafo `http://datos.cplt.cl/datos/infoprobidad/` tiene 23,8 millones de tripletas.
- **Auth:** ninguna. Responden en 0,2 a 2,5 s.
- **Rarezas:**
  - La raíz `https://datos.cplt.cl/` da 403, pero `/sparql` funciona.
  - El CSV `https://www.infolobby.cl/VirtuosoLobby/Visualizacion/dataset-audiencias.csv` da **500** ❌.
  - La ontología está en `https://datosinfolobby.cplt.cl/ontologia/cplt#`.
- **Idea para un agente:** responder "¿con quién se reunió el alcalde de mi comuna este año?" o "¿qué declaró como patrimonio el diputado X?".

### 16. INE: SDMX (stat.ine.cl) ✅ (datos atrasados)

```bash
curl -s --max-time 15 -A "$UA" 'https://stat.ine.cl/restsdmx/sdmx.ashx/GetDataStructure/ALL'  # 381 datasets (KeyFamily)
curl -s --max-time 15 -A "$UA" 'https://stat.ine.cl/restsdmx/sdmx.ashx/GetData/ENE_TDD/all'   # tasa de desocupación desestacionalizada
```

```xml
<message:MessageGroup ...><Series><SeriesKey><Value concept="DTI_CL_INDICADOR" value="ENE_TDD"/>
  <Value concept="DTI_CL_TRIMESTRE_MOVIL" value="2010-V02"/><Value concept="DTI_CL_SEXO" value="_T"/></SeriesKey>
  <Obs><ObsValue value="9"/></Obs></Series>...
```

- **Auth:** ninguna. CORS `*`.
- **Rarezas:**
  - **La respuesta de datos trae BOM UTF-8.**
  - Usa SDMX-ML 2.0 genérico.
  - El período es una dimensión (`DTI_CL_TRIMESTRE_MOVIL`) y no un campo de tiempo, por eso `?startTime=2026` responde `400 "Time range filter is not allowed on a non-time dataset"`.
  - **ENE_TDD llega solo hasta 2024-V04.** El .Stat parece estar atrasado: antes de usarlo en la demo, contrastar con ine.gob.cl.
- **Idea para un agente:** comparar con datos oficiales (micro-emprendimiento, ingresos, informalidad) y **avisar la fecha del último dato**.

### 17. Feriados ✅ (solo fuente no oficial)

La API oficial de Gobierno Digital ya no existe (ver la sección ❌). La alternativa comunitaria:

```bash
curl -s --max-time 15 -A "$UA" 'https://api.boostr.cl/holidays.json'
```

```json
{"status":"success","data":[{"date":"2026-01-01","title":"Año Nuevo","type":"Civil","inalienable":true,"extra":"Civil e Irrenunciable"},
 {"date":"2026-04-03","title":"Viernes Santo","type":"Civil","inalienable":false,"extra":"Civil"}, ...]}
```

- **Rarezas:** no es oficial. `/feriados/en.json` devuelve lo mismo. Para la demo conviene una lista fija de 2026 con su base legal citada desde Ley Chile.

### 18. CPLT: CSV de casos y reclamos ✅

```bash
curl -s -I --max-time 15 -A "$UA" 'https://consejotransparencia.cl/transparencia_activa/datoabierto/archivos/casos.csv'
```

- **Respuesta:** `200 text/csv`, 22 MB, `Last-Modified: 12-05-2026`.
- **Rarezas:** **BOM UTF-8, separador `;` y CRLF.** Las columnas son `idcaso;ano;rol;codigoOR;NombreOR;folioSAI;fechaRecepcionCPLT;...;estado;resumen`. Otros CSV del CPLT se enlazan desde `https://www.consejotransparencia.cl/datos-abiertos/`.
- **Idea para un agente:** ante "¿este servicio responde las solicitudes de transparencia?", calcular estadísticas por organismo.

### 19. ClaveÚnica: configuración OIDC ✅ (integrarse pide credenciales)

```bash
curl -s --max-time 15 -A "$UA" 'https://accounts.claveunica.gob.cl/openid/.well-known/openid-configuration'
```

```json
{"issuer":"https://accounts.claveunica.gob.cl/openid","authorization_endpoint":"https://accounts.claveunica.gob.cl/openid/authorize",
 "token_endpoint":"https://accounts.claveunica.gob.cl/openid/token","userinfo_endpoint":"https://accounts.claveunica.gob.cl/openid/userinfo",
 "response_types_supported":["code"],"token_endpoint_auth_methods_supported":["client_secret_post","client_secret_basic"], ...}
```

- **Cómo se integra:** OpenID Connect con flujo de código (`response_type=code`) y scope `openid run name`.
- **Quién puede integrarse:** entidades públicas, o privadas que tengan un **habilitante normativo expreso**, según la Resolución Exenta 733 del 06-11-2025 (https://www.bcn.cl/leychile/navegar?idNorma=1218250). Según Hacienda, las privadas además firman un convenio y pagan.
- **Cómo se piden credenciales:** las instituciones públicas las solicitan en CeroFilas. La revisión toma unos 6 días hábiles y se entregan 3 pares (sandbox, QA y producción). Para pasar a producción hay que certificar. Fuente: https://wikiguias.digital.gob.cl/Manuales/Integraci%C3%B3n_Clave%C3%9Anica
- **Para la hackatón:** no hay forma de obtener credenciales a tiempo. **En la demo hay que simular ClaveÚnica**, por ejemplo con un IdP OIDC local, y explicar que en producción se reemplaza por la real.

---

## Sección 🔑: piden key, ticket o token

### 20. Compra Ágil v2 (ChileCompra) 🔑, respondió ✅ con el ticket de ejemplo

- **Qué es:** la API nueva de Compra Ágil, en beta desde mayo de 2026 según ChileCompra (https://www.chilecompra.cl/2026/05/nueva-api-de-compra-agil-mejora-el-acceso-y-analisis-de-datos-de-compras-publicas/). Trae compras de menos de 100 UTM, publicadas por más de 1.000 organismos, con plazos cortos.
- **URL base:** `https://api2.mercadopublico.cl/v2/compra-agil`. El ticket va **en el header `ticket`**, no en la URL.

```bash
T='F8537A18-6766-4DEF-9E59-426B4FEE2844'   # ticket de ejemplo publicado en la documentación oficial de la API de Mercado Público
curl -s --max-time 40 -A "$UA" -H "ticket: $T" 'https://api2.mercadopublico.cl/v2/compra-agil?estado=publicada&region=8&tamano_pagina=10'
curl -s --max-time 40 -A "$UA" -H "ticket: $T" 'https://api2.mercadopublico.cl/v2/compra-agil?q=computadores&tamano_pagina=10'
curl -s --max-time 40 -A "$UA" -H "ticket: $T" 'https://api2.mercadopublico.cl/v2/compra-agil/4027-437-COT26'   # detalle
```

Respuesta del listado (1,5 s; con `q` tardó **15,9 s**):

```json
{"success":"OK","payload":{"items":[{"codigo":"4027-437-COT26",
  "nombre":"ADQUISICIÓN DE GALVANOS Y PLACA CONMEMORATIVA – ANIVERSARIO COMUNAL ANTUCO 2026",
  "estado":{"id_estado":2,"codigo":"publicada","glosa":"Publicada"},
  "fechas":{"fecha_publicacion":"2026-12-04 23:47","fecha_cierre":"2026-12-07 08:05", ...},
  "montos":{"moneda":"CLP","monto_disponible":550000},
  "institucion":{"organismo_comprador":"I MUNICIPALIDAD DE ANTUCO","rut":"69.250.900-5","region":8,"nombre_region":"Región del Biobío "},
  "documentos":[{"id":2222831,"nombre":"Imputacion Presupuestaria-553.pdf"}], ...}],
  "paginacion":{"total_paginas":65,"numero_pagina":1,"tamano_pagina":10,"total_resultados":649}}}
```

- **Detalle (3,1 s):** agrega `descripcion`, `productos_solicitados`, `proveedores_cotizando`, `presupuesto`, `id_orden_compra`, `entrega` y `flags`.
- **Auth:**
  - Sin ticket responde `401 {"success":"NOK","errors":[{"mensaje":"El ticket no existe, es inválido o no tiene permisos."}]}`.
  - Sin parámetros responde `400 "Los parámetros de consulta son requeridos"`.
  - El ticket propio es gratis, personal y se pide con ClaveÚnica en `https://www.chilecompra.cl/api/`, según guías de terceros. **La página oficial no cargó desde aquí**: dio timeout a los 30 s en `www.chilecompra.gob.cl/api/`.
- **Rarezas:**
  - `tamano_pagina` tiene un mínimo de 10 según el repositorio comunitario `compra-agil-mcp`. No probé el nombre del parámetro de página.
  - La búsqueda por palabra (`q`) es lenta. Terceros informan 504 a los 30 s, así que conviene filtrar por estado y región, y cachear.
  - Las fechas vienen en dos formatos: local y en ISO con `Z`.
  - El nombre de región trae un espacio al final.
- **Ojo con el ticket de ejemplo:** lo comparten todos los que leen la documentación, así que puede quedar limitado o deshabilitado en cualquier momento. **Para la demo, pidan un ticket propio.**
- **Ya existe un MCP comunitario para Compra Ágil:** https://github.com/ssolis-ti/compra-agil-mcp. Sirve de referencia y para diferenciarse.
- **Idea para un agente:** un agente de voz o WhatsApp para pymes. Por ejemplo: "hay 3 Compras Ágiles nuevas en el Biobío que calzan con tu rubro; la de Antuco cierra el lunes 7 a las 08:05 y el presupuesto es $550.000". Además arma el borrador de la cotización. **Enviarla queda siempre en manos del humano.**

### 21. Mercado Público v1: licitaciones, órdenes de compra y empresas 🔑 (✅ con el ticket de ejemplo)

- **URL base:** `https://api.mercadopublico.cl/servicios/v1/publico/`

```bash
curl -s --max-time 15 -A "$UA" "https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json?estado=activas&ticket=$T"         # 4.828 activas, 778 KB, 1,4 s
curl -s --max-time 15 -A "$UA" "https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json?codigo=1000-27-LP26&ticket=$T"   # detalle
curl -s --max-time 15 -A "$UA" "https://api.mercadopublico.cl/servicios/v1/publico/ordenesdecompra.json?fecha=03122026&ticket=$T"     # 21.190 OC, 2,6 MB
curl -s --max-time 15 -A "$UA" "https://api.mercadopublico.cl/servicios/v1/Publico/Empresas/BuscarProveedor?rutempresaproveedor=70.017.820-k&ticket=$T"
curl -s --max-time 15 -A "$UA" "https://api.mercadopublico.cl/servicios/v1/Publico/Empresas/BuscarComprador?ticket=$T"                 # 899 organismos
```

```json
{"Cantidad":4828,"FechaCreacion":"2026-12-05T03:23:45.83Z","Version":"v1","Listado":[
  {"CodigoExterno":"1000-27-LP26","Nombre":"SERV. DE ASEO INSTALACIONES VIALIDAD PROV. BIOBÍO.","CodigoEstado":5,"FechaCierre":"2026-12-07T15:00:00"}, ...]}
```

- **Qué trae cada consulta:**
  - El **detalle** (`codigo=`) agrega `Descripcion`, `Estado` y `Comprador{NombreOrganismo, RutUnidad, ComunaUnidad...}`, entre otros.
  - `BuscarProveedor` devuelve `{"listaEmpresas":[{"CodigoEmpresa":"17793","NombreEmpresa":"Cámara de Comercio de Santiago A.G. (CCS)"}]}`.
- **Auth:**
  - Con un ticket inválido **responde `HTTP 203`**, no 401: `{"Codigo":203,"Mensaje":"Ticket no válido."}`. Hay que revisar el cuerpo, no solo el código de estado.
  - El ticket propio se pide como en #20.
- **Límites:** hay un límite diario por ticket. La documentación oficial no cargó desde aquí, así que el número no está verificado.
- **Rarezas:**
  - La fecha va en formato `ddmmaaaa`, sin separadores.
  - El listado trae pocos campos: el detalle se pide por `codigo=`, una llamada por licitación.
  - CORS refleja el Origin.
  - El buscador web `buscador.mercadopublico.cl` usa una API interna (`api.buscador.mercadopublico.cl`) con `x-api-key` incrustada en el JavaScript. **No es pública: no usarla.**
- **Idea para un agente:** due diligence de un proveedor. Por ejemplo: "¿esta empresa le ha vendido al Estado? ¿cuántas órdenes de compra tuvo este mes?".

### 22. CMF: API de indicadores (ex-SBIF) 🔑

- **Endpoint:** `https://api.cmfchile.cl/api-sbifv3/recursos_api/{uf|dolar|euro|utm|ipc|tmc|...}[/{año}[/{mes}]]?apikey=KEY&formato=json`

```bash
curl -s --max-time 15 -A "$UA" 'https://api.cmfchile.cl/api-sbifv3/recursos_api/uf?formato=json'
# → 422 {"CodigoHTTP":422,"CodigoError":92,"Mensaje":"API key no ha sido suministrada"}
```

- **Cómo pedir la key:** con el formulario de `https://api.cmfchile.cl/api_cmf/contactanos.jsp` ("Obtener una API Key"). La respuesta llega al correo indicado. **El plazo no está publicado.** La documentación está en `https://api.cmfchile.cl/documentacion/index.html`.
- **Rarezas:**
  - La key de ejemplo que aparece en la documentación da 500 en HTML.
  - Sin key, `/dolar` respondió primero "Empty reply" y luego 500 en HTML, mientras que `/uf` devolvió 422 en JSON. Los errores no son consistentes entre recursos.
  - Llega con `Content-Type: text/json`.
- **Idea para un agente:** usarla como fuente oficial para UF y dólar, con mindicador (#2) como respaldo y avisando cuál fuente usó.

### 23. Banco Central: BDE/SIE 🔑

```bash
curl -s --max-time 15 -A "$UA" 'https://si3.bcentral.cl/SieteRestWS/SieteRestWS.ashx?user=USUARIO&pass=CLAVE&function=GetSeries&timeseries=F073.TCO.PRE.Z.D&firstdate=2026-12-01&lastdate=2026-12-05'
# Con credenciales malas → 200 {"Codigo":-5,"Descripcion":"Invalid username or password","Series":{...},"SeriesInfos":[]}
# Sin user/pass → 302 a /sieterestws/ErrorPage.htm
```

- **Auth:** registro en `https://si3.bcentral.cl/Siete/es/Siete/API`. Según la ayuda oficial (https://si3.bcentral.cl/estadisticas/Principal1/Web_Services/ayuda_soporte.html), "El acceso es inmediato y gratuito". El token dura 1 año y se renueva.
- **Límites:** "hasta 5 series por segundo por cuenta", sin tope diario.
- **Rarezas:**
  - **Llega con `charset=ISO-8859-1`.** Hay que decodificar como latin-1.
  - Las credenciales malas devuelven HTTP 200.
- **Idea para un agente:** series históricas oficiales (dólar, IPC, IMACEC) con una cita precisa.

### 24. CNE: API oficial de combustibles 🔑

```bash
curl -s --max-time 15 -A "$UA" 'https://api.cne.cl/api/v4/estaciones'
# → 200 {"status":"Authorization Token not found"}
```

- **Endpoints según la documentación** (https://apidocs.cne.cl):
  - `api/v4/estaciones`
  - `api/v4/combustible/vehicular/distribuidores`
  - `api/v4/combustible/vehicular/tiposcombustibles`
  - `api/v3/combustible/calefaccion/{puntosdeventa,marcas,tipos,tamanos,callcenters}`
- **Auth:** registro gratuito en `https://api.cne.cl/register`. Luego se hace login (un POST, que no probé) para obtener el token `Authorization: Bearer <token>`. Soporte: `soporteapi@cne.cl`.
- **Rareza:** **los errores de autenticación vuelven con HTTP 200.**
- **Idea para un agente:** la misma de #10, pero con la fuente oficial y estable. También sirve para precios de parafina y gas en invierno.

### 25. Meteochile (DMC): servicios climáticos 🔑

```bash
curl -s --max-time 15 -A "$UA" 'https://climatologia.meteochile.gob.cl/application/servicios/getDatosRecientesEma/330020'
# → 200 {"momento":"2026-12-05 03:24:37","mensaje":"En la consulta tiene que indicar el usuario y un token válido"}
```

- **Auth:**
  - El registro se hace en `https://climatologia.meteochile.gob.cl/application/usuario/registroUsuario`. Según la página "Acerca de", al confirmar la cuenta llegan los datos de conexión.
  - Los parámetros `usuario` y `token` van en la URL.
  - Documentación: `https://climatologia.meteochile.gob.cl/application/documentacion/getDocumento/1` (red de estaciones automáticas, últimas 12 h) y `/getDocumento/2` (una estación).
- **Rarezas:** CORS `*`. El error vuelve con HTTP 200.
- **Idea para un agente:** avisar "va a helar esta noche en tu comuna" a agricultores, o "¿llovió en mi campo?".

### 26. ChileAtiende: API del portal 🔑

```bash
curl -s --max-time 15 -A "$UA" 'https://www.chileatiende.gob.cl/api/fichas'
# → 403 {"codigoRetorno":403,"glosaRetorno":"Unauthorized",...,"respuesta":{"glosa_flujo":"Usted no está autorizado para realizar esta petición"}}
```

- **Recursos:**
  - `GET /api/fichas/{fichaId}`, `/api/fichas` (listar) y fichas por servicio.
  - `/api/servicios` y `/api/sucursales`.
  - Parámetros `access_token`, `type=json|xml` y `callback` (JSONP).
- **Auth:** el `access_token` se pide con un formulario. Según `https://www.chileatiende.gob.cl/desarrolladores`, "será atendida en un plazo no mayor a cinco días hábiles". **No alcanza para la hackatón.**
- **Alternativa sin key:**
  - El Registro Nacional de Trámites (#4) trae la URL de la ficha de ChileAtiende de cada trámite.
  - Las fichas públicas en HTML también responden, por ejemplo `https://www.chileatiende.gob.cl/fichas/57415-...`.
- **Idea para un agente:** responder "¿qué necesito para sacar el certificado X, cuánto cuesta y dónde lo hago?".

---

## Sección ❌: caídas, sin API pública o bloqueadas

| Fuente | Qué pasó en la prueba | Alternativa |
|---|---|---|
| **`apis.digital.gob.cl`** (feriados `/fl/feriados/2026`, DPA `/dpa/regiones`) | **NXDOMAIN**: el dominio ya no existe. Lo confirmé con los DNS 8.8.8.8 y 1.1.1.1 | Feriados: #17. DPA: #5 |
| Senado, `tramitacion.senado.cl/wspublico/tramitacion.php?boletin=8924` | 403 con desafío de Cloudflare ("Just a moment…") | Cámara (#8) y datos.bcn.cl (#7) |
| API de la Ley del Lobby (`leylobby.gob.cl/api/v1/...`, `/api`, `/datos-abiertos`) | 404 | InfoLobby SPARQL (#14) |
| SENAPRED, alertas | La web es una SPA en S3 que consulta un AppSync GraphQL interno con key incrustada. `senapred.cl/feed/` devuelve HTML, no RSS | Ninguna oficial. Sismos: #13 |
| SII | `zeus.sii.cl/cvc/stc/stc.html` (situación tributaria) dio *connection reset* y luego 404. Las consultas de terceros tienen captcha. Las tablas de UF y UTM (`https://www.sii.cl/valores_y_fechas/uf/uf2026.htm`) responden 200, pero son HTML **con BOM** | Indicadores: #2, #22 y #23. Empresas: #4 y #21 |
| Poder Judicial | `pjud.cl` tiene captcha. La Oficina Judicial Virtual pide ClaveÚnica | Ninguna pública |
| Registro de Empresas y Sociedades (web) | La página principal responde 200, pero tiene reCAPTCHA | DataStore de #4 |
| Diario Oficial | Es HTML por fecha: `edicionelectronica/index.php?date=04-12-2026` redirige con 302 a `&edition=44616`, que responde 200. Las publicaciones son PDF. No hay API | Leer el HTML del día |
| EFE (trenes) | No encontré API pública ni GTFS | — |
| SHOA (mareas) | `www.shoa.cl/php/mareas` es solo HTML | — |
| Servel | Solo hay descargas: estadísticas, resultados históricos y padrones | — |
| DEIS / Mineduc | Solo descargas. Por ejemplo, el directorio de establecimientos 2026 de Mineduc está en `.rar` en `https://datosabiertos.mineduc.cl/wp-content/uploads/2026/12/Directorio-EE-oficial-2026.rar` | Para salud: #4 |
| IDE Chile / `geoportal.cl/geoserver` | `GetCapabilities` responde "No workspace specified". No hay catálogo global sin conocer el workspace | ArcGIS del MOP (#5) |
| Docs de ChileCompra (`www.chilecompra.gob.cl/api/`) y `desarrolladores.mercadopublico.cl` | Timeout de 15 a 30 s desde aquí | Las APIs sí responden (#20 y #21) |
| `api.xor.cl/red/bus-stop/...` (no oficial) | Timeout de 15 s dos veces | — |
| CSV de InfoLobby (`dataset-audiencias.csv`) | 500 | SPARQL (#14) |

**Croma**, sponsor de la hackatón, se presenta como API de datos de gobierno para agentes (causas, empresas, sanciones, vehículos, licitaciones y leyes; 20.000 créditos gratis). **No la probé.** Podría cubrir lo que en Chile está tras captcha (Poder Judicial, SII). Hay que revisarla en la landing del evento.

---

## Trampas transversales (lo que rompe una demo)

1. **Errores con HTTP 2xx:**
   - Mercado Público responde **203** con ticket inválido.
   - CNE, Meteochile y Banco Central responden **200** con el error en el cuerpo.
   - Siempre hay que validar el cuerpo, no solo el código.
2. **Content-Type que miente:**
   - MINSAL entrega JSON como `text/html`.
   - El ArcGIS del MOP lo entrega como `text/plain`.
   - La CMF usa `text/json`.
   - Bencina en Línea **comprime con gzip aunque no se pida** (usar `--compressed`).
3. **Encoding:**
   - BOM UTF-8 en INE SDMX, en los CSV del CPLT y de datos.gob.cl, y en el HTML del SII.
   - `ISO-8859-1` en el Banco Central.
   - Entidades HTML en SINCA y Ley Chile.
   - `?` en lugar de `¿` en nombres de campos del DataStore.
   - CSV con `;`, CRLF y filas de título.
4. **Fechas:**
   - El MINSAL usa dos formatos y el turno cruza la medianoche. Las urgencias 24 h vienen con fecha fija 2026-07-01.
   - mindicador entrega UTC (`T03:00Z`).
   - Mercado Público usa `ddmmaaaa`.
   - SINCA marca "UTC-04".
   - La Cámara trae `FechaInicio` 2030.
5. **Frescura:**
   - INE .Stat llega solo a 2024.
   - El Registro de Trámites es de 2023.
   - El 37% de los datasets de datos.gob.cl no se toca desde 2015.
   - **Cada respuesta del agente debería decir la fecha del dato.**
6. **CORS:** Ley Chile solo permite `www.bcn.cl` y Red solo `www.red.cl`. Para esos, el MCP o el backend tienen que hacer de proxy. Los que tienen `*`: datos.gob.cl, MINSAL, mindicador, SINCA, Cámara, INE y Bencina.
7. **Respuestas grandes sin filtros:** getLocales (667 KB), SINCA (1,5 MB), Bencina (1.818 estaciones), órdenes de compra del día (2,6 MB). Hay que cachear y filtrar del lado del servidor antes de pasarle algo al modelo.
8. **Cosas que desaparecen o cambian:**
   - `apis.digital.gob.cl` desapareció.
   - Ley Chile está migrando a API-KEY y ya da 401 intermitentes.
   - El nombre del ZIP del GTFS cambia con cada versión.
   - Las APIs internas (Bencina, Red) pueden cambiar sin aviso.
9. **Bots bloqueados:** Senado (Cloudflare), SII (reset o captcha), Poder Judicial (captcha). **No intentar saltarse los captchas.**
10. **Tickets compartidos:** el ticket de ejemplo de Mercado Público funciona hoy, pero es de todos. Pidan uno propio.

Para repetir la prueba antes de la demo (todo GET):

```bash
UA='Mozilla/5.0 (compatible; catalogo-apis/1.0)'
for u in \
 'https://midas.minsal.cl/farmacia_v2/WS/getLocalesTurnos.php' \
 'https://mindicador.cl/api' \
 'https://datos.gob.cl/api/3/action/status_show' \
 'https://rest-sit.mop.gob.cl/arcgis/rest/services/INTEROP/SERVICIO_DPA/MapServer/layers?f=json' \
 'https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=61438' \
 'https://sinca.mma.gob.cl/index.php/json/listadomapa2k19/' \
 'https://api.boostr.cl/holidays.json' ; do
  curl -s -o /dev/null --compressed --max-time 15 -A "$UA" -w "%{http_code} %{time_total}s $u\n" "$u"; done
```

---

## (a) Gobiernos y organismos que ya son "agent-ready"

Todos los enlaces se abrieron el 05-12-2026 y respondieron HTTP 200.

1. **data.gouv.fr (Francia, DINUM/Etalab): servidor MCP oficial**
   - Es de solo lectura y no pide clave. Sirve para buscar datasets y consultar o descargar recursos.
   - Endpoint: `https://mcp.data.gouv.fr/mcp`. Le mandé un `initialize` y respondió `serverInfo: "data.gouv.fr MCP server" v1.30.0`.
   - Anuncio: https://www.data.gouv.fr/posts/experimentation-autour-dun-serveur-mcp-pour-datagouv
   - Código: https://github.com/datagouv/datagouv-mcp
2. **GovInfo MCP (EE.UU., GPO)**
   - Vista previa pública desde enero de 2026, en `https://api.govinfo.gov/mcp`.
   - Pide el header `x-api-key`; sirve una key de api.data.gov.
   - Herramientas: `searchGovInfo` y `describePackageOrGranule`.
   - Página: https://www.govinfo.gov/features/mcp-public-preview
   - Documentación: https://github.com/usgpo/api/blob/main/docs/mcp.md
3. **U.S. Census Bureau: Data API MCP**
   - Repositorio oficial con licencia CC0. Corre en local con Docker y Postgres y pide `CENSUS_API_KEY`.
   - Herramientas: `list-datasets`, `fetch-aggregate-data`, `resolve-geography-fips` y `fetch-dataset-geography`.
   - https://github.com/uscensusbureau/us-census-bureau-data-api-mcp
4. **MoSPI (India, estadísticas nacionales)**
   - Servidor MCP en beta sobre eSankhyiki: empleo, IPC y cuentas nacionales.
   - `https://mcp.mospi.gov.in` respondió al `initialize` como "MoSPI Data Server" v2.3.0.
   - Guía: https://datainnovation.mospi.gov.in/mospi-mcp
5. **Oficina Central de Estadísticas de Letonia**
   - Servidor MCP público y sin autenticación sobre más de 1.000 tablas PxWeb, en `https://mcp-px.stat.gov.lv/mcp`.
   - Límite: 100 consultas cada 15 minutos.
   - https://mcp.stat.gov.lv/
6. **Banco Mundial, Data360 MCP**
   - Publicado en GitHub, junto con una guía de MCP para estadísticas oficiales. Ellos mismos aclaran que no es orientación oficial del Banco.
   - Código: https://github.com/worldbank/data360-mcp
   - Guía: https://worldbank.github.io/ai4data/docs/mcp/mcp-for-official-statistics/
7. **`llms.txt` reales en sitios de gobierno:**
   - https://data.gov.sg/llms.txt (Singapur): explica cómo usar las API y que la key es opcional y va en `x-api-key`.
   - https://www.nsw.gov.au/llms.txt (Nueva Gales del Sur, Australia).
   - https://designsystem.digital.gov/llms.txt (USWDS, EE.UU.).
   - **En Chile no hay ninguno:** `gob.cl/llms.txt` y `datos.gob.cl/llms.txt` dan 404. Es una oportunidad concreta para la demo.
8. **Evidencia de impacto:** el U.S. Digital Corps (GSA) publicó en mayo de 2026 un piloto con servidores MCP sobre datos federales que mejoró en 95% la precisión al recuperar datos. https://digitalcorps.gsa.gov/blogs/model-context-protocol/

---

## (b) Chile: IA, agentes e interoperabilidad en el Estado

**Transformación digital**

- **Ley 21.180 de Transformación Digital del Estado**
  - Se publicó el 11-11-2019 y rige desde el 09-06-2022.
  - Se implementa en fases por grupos de instituciones: comunicaciones oficiales, notificaciones electrónicas, expediente electrónico, digitalización del papel e interoperabilidad.
  - La **Ley 21.464** (2022) reordenó las fases y fijó como plazo final el **31-12-2027**.
  - Fuentes: https://digital.gob.cl/transformacion-digital/ley-de-transformacion-digital/ y https://www.bcn.cl/leychile/navegar?idNorma=1138479. Ley 21.464: https://www.bcn.cl/leychile/navegar?idNorma=1177223
- **Secretaría de Gobierno Digital**
  - La **Ley 21.658** (2024) la creó dentro del Ministerio de Hacienda, desde el 01-03-2024.
  - Está a cargo de ClaveÚnica, la Red de Interoperabilidad, CeroFilas y las wikiguías.
  - Fuente: https://www.bcn.cl/leychile/navegar?idNorma=1200907

**Interoperabilidad (PISEE / Red de Interoperabilidad)**

- **Norma técnica:** DS 12/2023 de Segpres, modificado por el Decreto 876/2025 de Hacienda.
- **Cómo funciona:** cada institución tiene un nodo y los nodos se conectan con mTLS y TLS 1.3, con un catálogo central de servicios. El portal PISEE es solo para funcionarios y se entra con ClaveÚnica.
- **Lo más relevante para agentes:** el registro de trazabilidad agrega campos para un **token de autorización aprobado por el ciudadano**. Es la base de consentimiento que necesitaría un agente que actúe a nombre de una persona.
- **Fuentes:** https://wikiguias.digital.gob.cl/guias/guia-tecnica-interoperabilidad y https://wikiguias.digital.gob.cl/Manuales/modelo-de-interoperabilidad

**ClaveÚnica**

- Ver #19: OIDC, Resolución Exenta 733 de 2025 y quién puede integrarse.

**Política Nacional de IA**

- **Política original:** Decreto 20, publicado el 03-12-2021. https://www.bcn.cl/leychile/navegar?idNorma=1169399
- **Actualización:** Decreto 12, publicado el 28-01-2025. https://www.bcn.cl/leychile/navegar?idNorma=1210664

**Proyecto de ley de IA**

- Boletines 16821-19 y 15869-19, refundidos.
- La Cámara lo despachó en octubre de 2025.
- En el Senado, la Comisión de Desafíos del Futuro lo aprobó en general en octubre de 2026.
- **No pude confirmar el estado oficial al día de hoy**, porque senado.cl y camara.cl bloquean bots. La fuente es una columna de opinión: https://www.eldinamo.cl/opinion/2026/11/03/ley-de-ia-en-chile-el-riesgo-de-llegar-tarde-a-regular-el-futuro/

**Lineamientos de IA en el Estado**

- Circular de MinCiencia y Gobierno Digital de diciembre de 2023, vigente desde el 01-01-2024.
- Advierte que no se deben ingresar datos personales en herramientas de IA generativa que el servicio no haya contratado.
- https://minciencia.gob.cl/uploads/filer_public/ae/9a/ae9a7ce7-807b-4781-9ac3-9b253bfbe735/of_n711_2023_dis_lin_ia_minciencia.pdf
- No encontré una guía más nueva (2025 o 2026).

**Datos personales**

- **Ley 21.719:** https://www.bcn.cl/leychile/navegar?idNorma=1209272
- **Cambio de fecha:** según Diario Constitucional, la **Ley 21.855** (publicada el 23-11-2026) **postergó su entrada en vigencia al 15-10-2027** y amplió el consejo de la Agencia. https://www.diarioconstitucional.cl/legislativo/publican-ley-que-posterga-la-entrada-en-vigor-de-la-normativa-sobre-proteccion-de-datos-personales
- **No pude confirmar el texto de la 21.855 en BCN.**

**Iniciativas recientes**

- **LatamGPT:** el modelo abierto de CENIA se lanzó el 10-02-2026. https://latamgpt.org/
- **"Aduana Responde":** asistente virtual con IA de Aduanas, del 16-11-2026. https://www.aduana.cl/aduanas-fortalece-sus-canales-de-atencion-con-un-nuevo-asistente-virtual/aduana/2026-11-16/103703.html
- **Taller de agentes de IA** de Gobierno Digital con la U. de Chile, mayo de 2025. https://www.hacienda.cl/noticias-y-eventos/noticias/gobierno-digital-realiza-taller-de-formacion-de-agentes-ia-junto-a-la-u-de-chile
- **"OpenAI for Chile":** memorándum de entendimiento con MinCiencia, noviembre de 2026. https://openai.com/es-419/index/introducing-openai-for-chile/
- **Lo que no encontré:** un servidor MCP oficial, un `llms.txt` o un asistente con IA de ChileAtiende.

---

## (c) Dolores concretos que un agente de voz o un MCP resolvería

| # | Dolor (quién) | Qué haría el agente | APIs verificadas |
|---|---|---|---|
| 1 | Una persona mayor necesita un remedio a las 2 a. m. y no sabe qué farmacia está de turno ni cómo buscarlo en internet | Llamada de voz: "¿en qué comuna está?" → farmacias de turno más cercanas, con dirección, horario y teléfono → manda la ubicación por SMS | #1, #5 |
| 2 | Una madre con su hijo con fiebre de noche no sabe si ir al SAPU, al SAR o a la urgencia del hospital, ni cuál le queda cerca | Encuentra los establecimientos con urgencia en su comuna, indica el tipo y la dirección, y da el número de Salud Responde como respaldo humano | #4 (establecimientos de salud), #5 |
| 3 | Una pyme regional pierde Compras Ágiles porque cierran en 2 o 3 días y nadie revisa Mercado Público a diario | Cada mañana, un resumen por voz o WhatsApp de las Compras Ágiles nuevas de su región y rubro, con monto y cierre, más el borrador de la cotización (el envío lo confirma el humano) | #20, #21, #5 |
| 4 | Un arrendatario o una persona que pagará una multa no sabe cuánto son "12 UF" o "3 UTM" en pesos hoy | Convierte con el valor del día y cita la fuente y la fecha | #2, #22, #23 |
| 5 | Un consumidor no sabe si tiene derecho a devolver un producto o si le pueden cobrar un cargo | Busca la norma, lee el artículo y lo cita con el `idNorma` | #6, #7 |
| 6 | Una persona no sabe qué trámite necesita, qué institución lo hace, si se puede hacer en línea ni si cuesta | Busca en el Registro Nacional de Trámites y entrega los canales, si tiene pago y el enlace a la ficha de ChileAtiende | #4 (Registro de Trámites), #26 cuando haya token |
| 7 | Una pyme va a contratar a un proveedor o subcontratista y no sabe si la empresa existe, cuándo se constituyó ni si le ha vendido al Estado | Due diligence: busca la razón social y el RUT en el Registro de Empresas, consulta Mercado Público y sus órdenes de compra | #4 (RES), #21 |
| 8 | Un transportista o una pyme de reparto paga de más en combustible | Responde "diésel más barato a 5 km" con la fecha de actualización del precio | #10, #24 |
| 9 | Familias del sur con calefacción a leña, o personas con asma, no se enteran de los episodios críticos | Avisa en la mañana: "calidad del aire regular o en alerta en Temuco; evite usar la leña" | #9, #5 |
| 10 | Un vecino o periodista quiere saber con quién se reúne su alcalde o cómo votó su diputado | Consulta las audiencias de lobby, las declaraciones de patrimonio y las votaciones, y lo resume en lenguaje claro | #14, #15, #8, #7 |

**Regla para la demo:** que el agente **haga algo** con el dato, no solo que lo lea. Por ejemplo:
- Mandar la ubicación.
- Armar la cotización.
- Comparar dos fuentes y marcar la diferencia (mindicador contra la CMF).
- Decir la fecha del dato y la fuente oficial en cada respuesta.
