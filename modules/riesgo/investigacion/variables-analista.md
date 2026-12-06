# Variables, ratios y parámetros de un analista de crédito e inversión para pymes

Autor: investigación para Marco (`modules/riesgo`). Fecha: 06-12-2026. Estado: **solo lectura y propuesta**. No cambia código ni otros archivos.

Para qué sirve: comparar lo que mira un analista real (banca, deuda privada, factoring, venture debt y comités de crédito) con lo que ya calcula nuestro modelo (`VARIABLES.md`, `MODELO.md`). Así sabemos qué decir en el pitch ("medimos lo mismo que un comité de crédito") y qué nos falta.

**Cómo leer los umbrales.** Son **rangos típicos de mercado** para pymes y sirven como punto de partida. Cada banco y cada fondo fija los suyos según su apetito de riesgo y el rubro. En el modelo deben calibrarse en `scorecards.json`, no tomarse como norma. Solo los parámetros de la CMF (§3) son norma, y los citamos textuales.

**Qué está verificado.** Las tablas de la CMF (§3) se extrajeron del PDF vigente del Compendio de Normas Contables para Bancos el 06-12-2026. Lo marcado **(por verificar)** no se pudo confirmar contra la fuente primaria en esta sesión.

---

## 1. Marcos clásicos

| Marco | Para quién se usa | Qué mira | Cómo nos sirve | Fuente |
|---|---|---|---|---|
| **Las 5 C del crédito** | Cualquier crédito a empresas o personas; es el esquema de casi todo comité | **Carácter**: historia de pago, reputación, socios. **Capacidad**: flujo para pagar la cuota (DSCR, deuda/EBITDA). **Capital**: patrimonio y lo que arriesgan los dueños. **Colateral**: garantías reales y personales. **Condiciones**: monto, plazo, destino, rubro y ciclo económico | Calza casi uno a uno con nuestras cinco áreas (ver §6.1) y sirve como lenguaje para el jurado | [CFI: 5 Cs of Credit](https://corporatefinanceinstitute.com/resources/commercial-lending/5-cs-of-credit/) |
| **CAMELS** | Supervisión de **bancos**, no de pymes | Capital, calidad de Activos, gestión (Management), utilidades (Earnings), Liquidez y Sensibilidad al riesgo de mercado | **No aplica** a una pyme. Sirve solo como idea: varias dimensiones con nota 1 a 5 y una nota compuesta, igual que nuestro puntaje por área | [CAMELS rating system](https://en.wikipedia.org/wiki/CAMELS_rating_system) |
| **Moody's RiskCalc (empresas privadas)** | Bancos que no tienen historia propia de impagos | Modelo estadístico de PD a 1 y 5 años con unas 10 razones de los estados financieros, agrupadas en: tamaño (activos o ventas), apalancamiento, liquidez, rentabilidad, actividad (rotación) y crecimiento. Hay versión por país y una que mezcla el ciclo del sector | Valida que nuestros grupos de variables son los estándar; la mayor diferencia es que RiskCalc parte del **balance** y nosotros del **flujo** | Falkenstein, Boral y Carty (2000), *RiskCalc for Private Companies: Moody's Default Model* (por verificar el enlace; está en SSRN) |
| **S&P Global: modelos para pymes y privadas** | Bancos y fondos | *PD Model Fundamentals – Private Companies*: razones financieras + riesgo del país y del sector. *Credit Assessment Scorecards*: notas de analista sobre riesgo de negocio (industria, posición competitiva) y riesgo financiero (flujo, apalancamiento), con ajustes por gobierno corporativo y liquidez | Mismo esquema que nuestro scorecard aditivo con juicio experto | S&P Global Market Intelligence, documentación de *Credit Analytics* (por verificar el enlace) |
| **Altman Z'' (privadas y no manufactureras)** | Empresas sin cotización en bolsa | Z'' = 6,56·X1 + 3,26·X2 + 6,72·X3 + 1,05·X4, con X1 = capital de trabajo / activos, X2 = utilidades retenidas / activos, X3 = EBIT / activos, X4 = patrimonio contable / pasivos. Zonas: **< 1,1 riesgo**, 1,1 a 2,6 gris, **> 2,6 segura**. Para mercados emergentes se suma una constante de 3,25 y se mapea a ratings | Se puede calcular si mapeamos el **balance del F22** (ver §6.3). Útil como segunda opinión "clásica" en el informe | [Altman Z-score](https://en.wikipedia.org/wiki/Altman_Z-score); [Altman en sus palabras (CFA Institute)](https://rpc.cfainstitute.org/blogs/enterprising-investor/2016/the-altman-z-score-in-edward-altmans-own-words) |
| **Basilea IRB (pymes)** | Bancos que usan modelos internos | PD, LGD, EAD y vencimiento por exposición. Las pymes con ventas menores a 50 M€ tienen un ajuste de tamaño que baja el capital exigido. Exposiciones minoristas a pymes de hasta 1 M€ se tratan como cartera grupal | Explica por qué el banco piensa en **PD × LGD × EAD** y por qué a la pyme chica se la evalúa por cartera (grupal) y no caso a caso | [BCBS, Basel Framework CRE31](https://www.bis.org/basel_framework/chapter/CRE/31.htm) |
| **EBA, guías de originación y seguimiento (EBA/GL/2020/06)** | Bancos europeos; es el estándar más concreto de qué pedir a una pyme | Anexo con las métricas para originar crédito a empresas: flujo, DSCR, deuda/EBITDA, liquidez, capital de trabajo, concentración, propósito del crédito, plan de negocios, más **indicadores de alerta temprana** para el seguimiento | La mejor lista "oficial" para defender qué medimos y qué falta | [EBA Guidelines on loan origination and monitoring](https://www.eba.europa.eu/regulation-and-policy/credit-risk/guidelines-on-loan-origination-and-monitoring) |

**Cómo lo hace cada tipo de financista con pymes:**
- **Banca (Chile):** las pymes chicas van a **cartera grupal** con el método estándar de la CMF (§3). Pesan la morosidad, la deuda en el sistema (informe de deuda de la CMF), los protestos (Boletín Comercial), las garantías y el F22/F29.
- **Factoring:** importa más el **pagador** (el cliente que debe la factura) que el cedente. Miran la concentración por deudor, la tasa de reclamos y notas de crédito, la dilución, la recurrencia del pagador y si la factura ya fue cedida antes.
- **Fondos de deuda privada y venture debt:** EBITDA ajustado, deuda/EBITDA, DSCR y covenants. En venture debt, donde la empresa todavía no tiene EBITDA, miran los **meses de caja (runway)**, el crecimiento de ingresos recurrentes, la calidad del inversionista que la respalda y el *burn*.

---

## 2. Ratios con fórmula y umbral típico

Notas comunes:
- **EBITDA** = utilidad operacional + depreciación y amortización. En una pyme chilena sin balance auditado se aproxima con: ventas − costo − gastos de operación pagados (sin intereses ni impuestos).
- "Deuda financiera" = deuda con bancos, financieras, leasing y factoring con responsabilidad. No incluye proveedores.
- Los umbrales son para pymes de comercio y servicios. En construcción, agro o retail cambian bastante.

### 2.1 Liquidez

| Variable | Fórmula | Umbral típico | Fuente |
|---|---|---|---|
| Razón corriente | activo corriente / pasivo corriente | **> 1,2** sano; 1,0 a 1,2 ajustado; **< 1,0** alerta | [CFI: current ratio](https://corporatefinanceinstitute.com/resources/accounting/current-ratio-formula/) |
| Prueba ácida | (activo corriente − inventario) / pasivo corriente | **> 1,0** sano; < 0,7 alerta | [CFI: quick ratio](https://corporatefinanceinstitute.com/resources/accounting/quick-ratio-definition/) |
| Capital de trabajo neto | activo corriente − pasivo corriente (operativo: CxC + inventario − CxP) | positivo; medirlo también en días de venta | EBA/GL/2020/06, anexo 3 |
| Días de caja | caja / (egresos operativos del año / 365) | **> 30 días** razonable; **> 90** holgado; < 15 alerta | [EBA/GL/2020/06](https://www.eba.europa.eu/regulation-and-policy/credit-risk/guidelines-on-loan-origination-and-monitoring) |
| Meses de caja (*runway*, venture debt) | caja / quema neta mensual | **> 12 meses** al originar; < 6 meses alerta | práctica de venture debt (por verificar una fuente pública) |

### 2.2 Endeudamiento

| Variable | Fórmula | Umbral típico | Fuente |
|---|---|---|---|
| Deuda / EBITDA | deuda financiera / EBITDA de 12 meses | **< 3x** cómodo para pyme; 3 a 4x medio; **> 4–5x** alto (en *leveraged lending* de EE. UU. > 6x es el límite de alerta del supervisor) | [Interagency Guidance on Leveraged Lending (2013)](https://www.federalregister.gov/documents/2013/03/22/2013-06567/interagency-guidance-on-leveraged-lending) |
| Deuda neta / EBITDA | (deuda financiera − caja) / EBITDA | igual que la anterior, algo menor | ídem |
| Deuda / patrimonio (leverage) | pasivo total / patrimonio | **< 2x** sano; 2 a 3x medio; **> 3x** alto; patrimonio negativo es causal de rechazo en casi todo banco | [CFI: debt-to-equity](https://corporatefinanceinstitute.com/resources/accounting/debt-to-equity-ratio-formula/) |
| Deuda financiera / ventas | deuda financiera / ventas de 12 meses | **< 30 %** en comercio; tolerancia mayor en rubros con activo fijo | práctica bancaria (por verificar) |
| Pasivo / activo | pasivo total / activo total | < 0,6 sano; > 0,8 alto | [CFI: debt ratio](https://corporatefinanceinstitute.com/resources/accounting/debt-ratio/) |

### 2.3 Cobertura

| Variable | Fórmula | Umbral típico | Fuente |
|---|---|---|---|
| DSCR | flujo disponible para la deuda (EBITDA − impuestos − capex de mantención) / servicio de la deuda (capital + intereses) de 12 meses | **≥ 1,25** es el mínimo más común; 1,2 a 1,35 según banco; **< 1,0** no alcanza a pagar | [Debt service coverage ratio](https://en.wikipedia.org/wiki/Debt_service_coverage_ratio); [SBA SOP 50 10](https://www.sba.gov/document/sop-50-10-lender-development-company-loan-programs) |
| ICR (cobertura de intereses) | EBIT (o EBITDA) / gastos financieros | **> 3x** sano; 1,5 a 3x medio; **< 1,5x** alerta (la EBA la usa para detectar "empresas zombi" bajo 1) | [CFI: interest coverage ratio](https://corporatefinanceinstitute.com/resources/commercial-lending/interest-coverage-ratio/) |
| Cobertura de la cuota (proyectada) | flujo neto mensual promedio / cuota del crédito pedido (incluye las cuotas que ya paga) | **≥ 1,2 a 1,3** | EBA/GL/2020/06; es nuestro `cobertura_cuota` |
| Carga de cuota sobre ventas | cuota mensual total / ventas mensuales | **< 10 a 15 %** en comercio (por verificar) | práctica de microcrédito y banca pyme |

### 2.4 Rentabilidad

| Variable | Fórmula | Umbral típico | Fuente |
|---|---|---|---|
| Margen bruto | (ventas − costo de ventas) / ventas | depende del rubro: comercio 20 a 35 %, alimentos elaborados 40 a 60 %, servicios > 50 %. **Lo que importa es la tendencia y la comparación con el rubro** | [Damodaran: márgenes por industria](https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/margin.html) |
| Margen EBITDA | EBITDA / ventas | > 10 % razonable en pyme; < 5 % frágil; negativo es alerta | ídem |
| Margen neto | utilidad neta / ventas | positivo y estable | ídem |
| ROA | utilidad neta / activo total promedio | > 5 % razonable | [CFI: ROA](https://corporatefinanceinstitute.com/resources/accounting/return-on-assets-roa-formula/) |
| ROE | utilidad neta / patrimonio promedio | > 10–15 %; un ROE muy alto con patrimonio chico suele indicar sobreendeudamiento | [CFI: ROE](https://corporatefinanceinstitute.com/resources/accounting/what-is-return-on-equity-roe/) |

### 2.5 Eficiencia (capital de trabajo)

| Variable | Fórmula | Umbral típico | Fuente |
|---|---|---|---|
| DSO (días de cobro) | cuentas por cobrar / ventas × 365 | según rubro; en Chile el plazo legal de pago de facturas es **30 días** (Ley 21.131); > 60 días alerta | [Ley 21.131 (BCN)](https://www.bcn.cl/leychile/navegar?idNorma=1129298) (por verificar el idNorma) |
| DPO (días de pago) | cuentas por pagar / costo de ventas × 365 | ≤ 30 días por la Ley 21.131; un DPO que **sube** mes a mes indica falta de caja | ídem |
| DIO (días de inventario) | inventario / costo de ventas × 365 | según rubro: panadería y perecibles < 7 días; ferretería 60 a 120 | [CFI: DIO](https://corporatefinanceinstitute.com/resources/accounting/days-inventory-outstanding/) |
| Ciclo de conversión de caja (CCC) | DSO + DIO − DPO | cuanto más corto mejor; **subiendo** es alerta (la empresa financia a sus clientes) | [Cash conversion cycle](https://en.wikipedia.org/wiki/Cash_conversion_cycle) |
| Rotación de activos | ventas / activo total | según rubro | RiskCalc lo trata como "actividad" |

### 2.6 Crecimiento y volatilidad de ventas

| Variable | Fórmula | Umbral típico | Fuente |
|---|---|---|---|
| Crecimiento anual | ventas 12 m / ventas de los 12 m anteriores − 1 | positivo; caída > 15–20 % es alerta temprana | EBA/GL/2020/06 (alertas tempranas) |
| Crecimiento del último trimestre | ventas del trimestre / mismo trimestre del año anterior − 1 | elimina estacionalidad | práctica |
| Volatilidad (CV) | desviación estándar / media de las ventas mensuales, mejor sin estacionalidad | **< 20 %** estable; 20 a 40 % medio; **> 40 %** volátil | RiskCalc y S&P incluyen la volatilidad como factor (por verificar umbral) |
| Meses con caída fuerte | meses con ventas < 50 % de la mediana | 0 ideal | práctica |
| Ingreso recurrente | ingresos por contratos o suscripciones / ingresos | más alto es mejor; clave en venture debt | práctica de venture debt |

### 2.7 Concentración de clientes y proveedores

| Variable | Fórmula | Umbral típico | Fuente |
|---|---|---|---|
| Cliente principal | ventas al mayor cliente / ventas | **> 20–25 %** pide explicación; **> 40–50 %** es riesgo alto salvo pagador de primera línea | práctica de factoring y deuda privada (por verificar) |
| Top 5 clientes | ventas a los 5 mayores / ventas | > 60 % concentrado | ídem |
| HHI de clientes | Σ (participación)² en fracción (0 a 1) | **< 0,15** diversificado; 0,15 a 0,25 moderado; **> 0,25** concentrado (escala de la autoridad de competencia de EE. UU.: 1.500 y 2.500 puntos) | [Herfindahl–Hirschman index](https://en.wikipedia.org/wiki/Herfindahl%E2%80%93Hirschman_index) |
| Proveedor principal | compras al mayor proveedor / compras | > 40–50 % riesgo de abastecimiento | práctica |
| Concentración del pagador (factoring) | facturas cedidas de un mismo deudor / cartera del cedente | límites internos por pagador; los reclamos y notas de crédito del pagador pesan mucho | práctica de factoring |

---

## 3. Pérdida esperada: PD, LGD, EAD y EL

### 3.1 Definiciones

| Parámetro | Qué es | Fórmula o regla | Fuente |
|---|---|---|---|
| **PD** (CMF: PI) | Probabilidad de que el deudor caiga en incumplimiento en 12 meses | sale de un modelo o de una tabla estándar | [BCBS CRE31](https://www.bis.org/basel_framework/chapter/CRE/31.htm) |
| **LGD** (CMF: PDI) | Fracción de la exposición que se pierde si hay incumplimiento, después de recuperar garantías y cobranza | 1 − tasa de recuperación | ídem |
| **EAD** | Exposición al momento del incumplimiento | saldo + FCC × monto no girado de líneas y contingentes | ídem; CMF cap. B-3 |
| **EL** (CMF: PE) | Pérdida esperada | **EL = PD × LGD × EAD**; la CMF lo usa como factor de provisión (PE = PI × PDI) | CMF cap. B-1 |
| **Incumplimiento** (CMF) | Cuándo un deudor pasa a cartera en incumplimiento | (i) atraso **≥ 90 días** en capital o intereses de algún crédito; (ii) se le dio un crédito para dejar al día otro con más de 60 días de atraso; (iii) reestructuración forzosa o condonación parcial | CMF cap. B-1, §3.2 |

### 3.2 CMF, Compendio de Normas Contables para Bancos, cap. B-1

Fuente: [Compendio de Normas Contables para Bancos (PDF vigente)](https://www.cmfchile.cl/portal/normativa/624/articles-29177_doc_pdf.pdf). Tablas extraídas del texto del PDF el 06-12-2026.

**Método estándar, cartera comercial grupal**, literal c) "Colocaciones comerciales genéricas y factoraje" (cap. B-1, §3.1.2, hoja 14; Circular N° 2.281 del 01-12-2020). La PI depende de la mora al cierre del mes y de **PTVG** = obligaciones del deudor con el banco / valor de las garantías reales que las amparan. Las facturas cedidas en factoraje **no** cuentan como garantía para el PTVG.

| Días de mora al cierre del mes | Con garantía, PTVG ≤ 100 % | Con garantía, PTVG > 100 % | **Sin garantía** |
|---|---|---|---|
| 0 | 1,86 % | 2,68 % | **4,91 %** |
| 1 a 29 | 11,60 % | 13,45 % | 22,93 % |
| 30 a 59 | 25,33 % | 26,92 % | 45,30 % |
| 60 a 89 | 41,31 % | 41,31 % | 61,63 % |
| En incumplimiento | 100 % | 100 % | 100 % |

- **Esto confirma el ancla de `MODELO.md`:** 4,91 % es la PI de una colocación comercial genérica **al día y sin garantía**.
- **La PDI de este literal no se pudo extraer**: en el PDF la tabla está como imagen (hoja 14). Hay que leerla a mano en el PDF antes de usar una LGD en el informe. **(por verificar)**
- Con la PI de la tabla, una pyme con **1 a 29 días de mora** sube de 4,91 % a 22,93 %. Es un buen dato para el pitch: un atraso chico multiplica la PD por casi 5.

Los otros dos métodos estándar comerciales del mismo §3.1.2 (como referencia):

| Leasing comercial, PI por mora | Inmobiliario | No inmobiliario |
|---|---|---|
| 0 días | 0,79 % | 1,61 % |
| 1 a 29 | 7,94 % | 12,02 % |
| 30 a 59 | 28,76 % | 40,88 % |
| 60 a 89 | 58,76 % | 69,38 % |

| Leasing comercial, PDI por PVB (saldo / valor del bien) | Inmobiliario | No inmobiliario |
|---|---|---|
| PVB ≤ 40 % | 0,05 % | 18,2 % |
| 40 a 50 % | 0,05 % | 57,00 % |
| 50 a 80 % | 5,10 % | 68,40 % |
| 80 a 90 % | 23,20 % | 75,10 % |
| > 90 % | 36,20 % | 78,90 % |

**Cartera individual** (deudores grandes o relevantes que el banco analiza caso a caso; cap. B-1, §2.1; Circular N° 2.243 del 20-12-2019):

| Cartera | Categoría | PI | PDI | PE |
|---|---|---|---|---|
| Normal | A1 | 0,04 % | 90,0 % | 0,036 % |
| | A2 | 0,10 % | 82,5 % | 0,0825 % |
| | A3 | 0,25 % | 87,5 % | 0,219 % |
| | A4 | 2,00 % | 87,5 % | 1,75 % |
| | A5 | 4,75 % | 90,0 % | 4,275 % |
| | A6 | 10,00 % | 90,0 % | 9,00 % |
| Subestándar | B1 | 15,00 % | 92,5 % | 13,875 % |
| | B2 | 22,00 % | 92,5 % | 20,35 % |
| | B3 | 33,00 % | 97,5 % | 32,175 % |
| | B4 | 45,00 % | 97,5 % | 43,875 % |

| Cartera en incumplimiento | Pérdida esperada estimada | Provisión |
|---|---|---|
| C1 | hasta 3 % | 2 % |
| C2 | más de 3 % hasta 20 % | 10 % |
| C3 | más de 20 % hasta 30 % | 25 % |
| C4 | más de 30 % hasta 50 % | 40 % |
| C5 | más de 50 % hasta 80 % | 65 % |
| C6 | más de 80 % | 90 % |

Lectura útil para nosotros: la PI de **4,91 % sin garantía** cae entre **A4 (2 %) y A5 (4,75 %)** de la escala individual. Nuestro "tramo medio" equivale, en lenguaje de banco, a una pyme en cartera normal pero sin holgura.

### 3.3 Cap. B-2 y B-3 (si aplican)

| Capítulo | Qué trae | Lo que importa para una pyme | Fuente |
|---|---|---|---|
| **B-2** Créditos deteriorados y castigos | Cuándo se castiga un crédito. Por mora: consumo a 6 meses; **otras operaciones sin garantía real a 24 meses**; **comerciales con garantía real a 36 meses**. También se castiga una acreencia sin título ejecutivo a los 90 días | Plazo de recuperación esperado; no cambia la PD | Compendio, cap. B-2 §1 |
| **B-3** Créditos contingentes | Factor de conversión (FCC) para la EAD: líneas de libre disposición de cancelación inmediata **10 %**; otras líneas de libre disposición **40 %**; cartas de crédito de mercancías 20 %; avales y fianzas 100 %; otros compromisos 100 %. Si el deudor está en incumplimiento, siempre 100 % | Si la pyme tiene una línea de crédito sin usar, el banco suma el 40 % de lo no girado a su exposición | Compendio, cap. B-3 §3 |

---

## 4. Variables cualitativas, alertas tempranas y fraude

### 4.1 Cualitativas

| Variable | Cómo se mide | Umbral o lectura típica | Fuente |
|---|---|---|---|
| Antigüedad del negocio | meses desde el inicio de actividades | **< 24 meses** riesgo alto (muchos bancos piden 1 a 2 años mínimo); > 5 años mejor | EBA/GL/2020/06; práctica bancaria |
| Experiencia de los socios | años en el rubro, empresas anteriores, quiebras | experiencia en el mismo rubro baja el riesgo | 5 C: carácter |
| Gobierno corporativo | estatutos vigentes, socios identificados, beneficiario final, separación entre caja de la empresa y de los dueños, contabilidad ordenada | en pymes basta con: socios y representantes al día, beneficiario final identificado y contabilidad que calza con el SII | [GAFI: beneficiario final](https://www.fatf-gafi.org/en/topics/beneficial-ownership.html) |
| Industria | código de actividad, ciclo, mora del sector | mora sectorial de la CMF y del Banco Central como referencia | [Banco Central: colocaciones](https://www.bcentral.cl/documents/33528/8794731/Ficha+metodol%C3%B3gica+colocaciones.pdf/cfb7060d-fa85-7f7b-67f3-2b2a9b98146e?t=1794856393118) |
| Garantías | tipo (hipoteca, prenda, aval, FOGAPE, CORFO), valor y PTVG | con garantía real y PTVG ≤ 100 % la PI estándar baja de 4,91 % a 1,86 % | CMF cap. B-1 |
| Uso de fondos | capital de trabajo, inversión, refinanciar deuda | **refinanciar deuda vencida** o "pagar otra deuda" es alerta; inversión con retorno medible es lo mejor | EBA/GL/2020/06 (propósito del crédito) |
| Monto pedido frente al tamaño | monto / ventas anuales | > 30–50 % de las ventas pide justificación (por verificar) | práctica |
| Historial en el sistema | deuda y mora en bancos (informe de deuda de la CMF), protestos y morosidades (Boletín Comercial) | cualquier mora > 30 días en 12 meses pesa mucho; la CMF la usa en consumo | CMF cap. B-1 §3.1.3; [Ley 21.680, Registro de Deuda Consolidada](https://www.bcn.cl/leychile/) (por verificar el enlace exacto) |

### 4.2 Alertas tempranas (seguimiento del crédito)

| Alerta | Regla típica | Fuente |
|---|---|---|
| Caída de ventas | caída > 15–20 % anual o tres meses seguidos a la baja | EBA/GL/2020/06, §8 |
| Atrasos a proveedores | DPO subiendo o facturas > 30 días sin pagar | Ley 21.131; práctica |
| Deuda tributaria | deuda con la TGR o convenio con cuotas vencidas; F29 sin presentar | práctica bancaria chilena |
| Uso alto de líneas | línea de crédito usada > 90 % por varios meses | EBA/GL/2020/06 |
| Factoring creciente | más facturas cedidas cada mes (adelanta caja) | práctica de factoring |
| Cambios de socios o representantes | cambio de control o salida del socio principal | GAFI; práctica |
| Juicios laborales o de cobranza | demandas de trabajadores o proveedores | práctica; Croma/PJUD |
| Cheques protestados | cualquier protesto reciente | Boletín Comercial |
| Retraso en entregar información | estados o declaraciones fuera de plazo | EBA/GL/2020/06 |

### 4.3 Fraude

| Señal | Qué mira | Fuente |
|---|---|---|
| Facturas cruzadas | compras y ventas con las mismas contrapartes en montos parecidos (inflar ventas) | práctica de factoring; indicador `cruce_compra_ventas` de Fapro |
| Ventas declaradas frente a cobradas | lo cobrado por medios electrónicos supera a lo declarado (subdeclaración) o lo declarado no tiene cobros (ventas ficticias) | [ACFE, Report to the Nations](https://www.acfe.com/fraud-resources/report-to-the-nations) (fraude en estados financieros) |
| Doble cesión de facturas | la misma factura cedida a dos factorings | Registro de cesiones del SII |
| Notas de crédito altas después del período | ventas que se anulan después de cerrar el mes | práctica de auditoría |
| Empresa nueva con ventas altas de golpe | antigüedad baja y ventas muy por sobre su tramo | práctica |
| Identidad | representante no vigente, socios fantasmas, beneficiario final oculto, personas en listas de sanciones o PEP | GAFI; KYC/KYB |
| Documentos editados | estados financieros o cartolas que no calzan con el SII o el banco | práctica |

---

## 5. Evaluación de una instancia de inversión

| Método | Fórmula | Regla de decisión | ¿Aplica a una pyme que pide crédito? | Fuente |
|---|---|---|---|---|
| **VAN** | Σ flujoₜ / (1 + r)ᵗ − inversión | invertir si VAN > 0 | **Sí, para evaluar el proyecto** que financia el crédito (por ejemplo, un horno nuevo). No para la PD. Útil en el informe a la pyme: "el horno se paga solo" | [Damodaran, Investment Analysis](https://pages.stern.nyu.edu/~adamodar/) |
| **TIR** | r tal que VAN = 0 | invertir si TIR > costo del capital (o > tasa del crédito) | **Sí, en forma simple:** la TIR del proyecto debe superar la tasa del crédito; si no, el crédito destruye valor | ídem |
| **Payback** | años hasta recuperar la inversión con los flujos | más corto que el plazo del crédito | **Sí, y es el más útil para el banco:** el proyecto debe recuperarse **antes** de que termine el crédito | ídem |
| **WACC** | E/(D+E)·kₑ + D/(D+E)·k_d·(1 − t) | tasa para descontar flujos de la empresa | **Poco:** en una pyme sin acciones transadas el costo del patrimonio es una suposición; se usa la tasa del crédito o la que exige el dueño | ídem |
| **Tasa de descuento** | tasa libre de riesgo + premio por riesgo (país, tamaño, iliquidez) | — | Solo si se valora la empresa; para un crédito basta con la tasa del crédito | ídem |
| **Múltiplos** (EV/EBITDA, EV/ventas) | valor empresa / EBITDA del sector | comparar con transacciones | **No para el crédito.** Sí en venture debt o deuda privada como **valor de respaldo** (préstamo / valor de la empresa, *loan-to-value*) | [Damodaran: múltiplos por industria](https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/vebitda.html) |
| **Flujo de caja proyectado y escenarios** | flujos de 12 a 36 meses con un caso base y uno estresado (ventas −20 %, tasa +2 pp) | DSCR ≥ 1,2 también en el escenario estresado | **Sí:** es lo que pide un comité serio | EBA/GL/2020/06 (análisis de sensibilidad) |

Resumen: para una pyme que pide crédito, el banco no busca rentabilidad del capital sino **repago**. Sirven el **flujo proyectado, el DSCR (también estresado), el payback frente al plazo y la TIR del proyecto frente a la tasa**. El WACC y los múltiplos son de valoración y quedan para venture debt o deuda privada.

---

## 6. Comparación con nuestro inventario (`VARIABLES.md` y `MODELO.md`)

### 6.1 Las 5 C frente a nuestras áreas

| 5 C | Nuestra área (D-013) | Cobertura |
|---|---|---|
| Capacidad | A1 Flujo de caja + A2 Capacidad de pago | **Alta** en flujo; falta la deuda financiera |
| Carácter | A5 Identidad y socios + A4 Gestión | **Alta** (KYC, socios, sanciones, sentencias, TGR); falta el historial de mora en el sistema |
| Capital | — | **Baja:** no tenemos patrimonio ni balance |
| Colateral | A2 (`garantia_inmuebles`) | **Baja:** solo inmuebles, sin PTVG |
| Condiciones | A2 Uso de fondos + A3 Industria | **Media:** monto, plazo y destino vía entrevista; falta la referencia por rubro |

### 6.2 Ratios estándar: qué cubrimos, qué falta y qué se puede calcular

Leyenda de la columna "Estado": **cubierta** (ya está en `VARIABLES.md`), **parcial** (hay un proxy), **falta**.

| Ratio estándar | Estado | Nuestra variable | ¿Se puede calcular con ERP, Payku, Fapro/SII o Croma? |
|---|---|---|---|
| Días de caja | **cubierta** | `meses_de_caja` | sí (ERP `cuenta`, `movimiento`) |
| Razón corriente y prueba ácida | falta | — | **con F22** (balance de la carpeta tributaria de Fapro, casillas por mapear) o con el balance del ERP si el adaptador lo trae |
| Capital de trabajo operativo | parcial | `cxc_vencidas`, `cxp_pendiente` | sí: CxC del ERP + CxP de FA `list_docs_purchases` − pagos del ERP (sin inventario) |
| Deuda / EBITDA | falta | — | EBITDA **sí** como proxy (ventas − compras − gastos pagados: FA + ERP); deuda financiera **no**: hace falta el informe de deuda de la CMF o el Registro de Deuda Consolidada (`VARIABLES.md` §6) |
| Deuda / patrimonio | falta | — | **con F22** (patrimonio) + informe de deuda |
| DSCR | **parcial** | `cobertura_cuota` (flujo neto / cuota nueva) | sí, mejor si se suman las **cuotas que ya paga**: se pueden detectar en ERP `movimiento` (cargos recurrentes a bancos) o en el informe de deuda |
| ICR | falta | — | parcial: gastos financieros desde ERP `movimiento` si hay categoría de gasto (campo `categoria_gasto` propuesto) |
| Margen bruto | **cubierta** | `margen_bruto` | sí |
| Margen EBITDA | falta | — | sí como proxy con FA (ventas y compras) + ERP (gastos); depende de `categoria_gasto` |
| ROA, ROE | falta | — | solo **con F22**; poco valor para el demo |
| DSO | **cubierta** | `dso` | sí |
| DPO | parcial | `dias_atraso_prov`, `pct_atraso_30d` (miden atraso, no días de pago) | sí: CxP / compras × 365 con FA (facturas recibidas) + ERP (pagos) |
| DIO | falta | — | **no** con el modelo común actual (no hay inventario); en panadería es casi 0 y se puede omitir |
| Ciclo de conversión de caja | falta | — | parcial: DSO + DPO sin DIO |
| Crecimiento anual | parcial | `ventas_tendencia` | sí: con 24 meses de FA (`consolidated_summaries_month_closed`) se puede calcular el año contra año |
| Volatilidad de ventas | **cubierta** | `ventas_volatilidad` | sí |
| Concentración de clientes (top 1, HHI) | **cubierta** | `concentracion_cliente_top1`, `hhi_clientes` | sí |
| Top 5 clientes | falta | — | sí, con FA `main_customers` (solo agregado) |
| Concentración de proveedores | **cubierta** | `concentracion_prov_top1` | sí |
| Ingreso recurrente | parcial (pitch) | `ingreso_recurrente` | requiere token privado de Payku; se deja fuera |

### 6.3 Pérdida esperada y cualitativas

| Concepto estándar | Estado | Nuestra variable o parte | Comentario |
|---|---|---|---|
| PD | **cubierta** | PD logística anclada en 4,91 % | **Ancla confirmada** contra la tabla del cap. B-1 (genéricas, 0 días, sin garantía). Se podría ajustar la PD con garantía (1,86 % o 2,68 %) si la pyme ofrece una garantía real |
| LGD | falta | — | La PDI estándar de la CMF para genéricas está como imagen en la hoja 14 del cap. B-1: **leerla a mano** antes de mostrar una LGD. Con eso se puede mostrar **EL = PD × LGD × monto pedido** en el informe |
| EAD | parcial | `monto_solicitado` | Si la pyme pide una línea, sumar FCC (40 % de lo no girado, cap. B-3) |
| Mora en el sistema financiero | falta | — | La variable de más peso para la CMF; necesita informe de deuda de la CMF subido por la pyme o el Registro de Deuda Consolidada |
| Protestos y morosidad comercial | falta | — | Boletín Comercial; en pitch |
| Antigüedad | **cubierta** | `antiguedad_meses` | — |
| Experiencia de los socios | falta | — | Se puede preguntar en la **entrevista de voz** (A4); no hay fuente verificada |
| Gobierno corporativo | **cubierta** | `socios[]`, `representante_vigente`, `estatutos_vigentes`, `pct_capital_validado` | Falta beneficiario final explícito (se obtiene de `participacion_efectiva`) |
| Garantías | parcial | `garantia_inmuebles` | Falta convertirla en PTVG = monto pedido / garantía para usar la tabla de la CMF |
| Uso de fondos | **cubierta** | `destino_fondos`, T11 | Agregar una regla: destino "pagar otra deuda" sube la severidad |
| Alertas: TGR, F29, factoring, proveedores, caída de ventas, concentración | **cubiertas** | T3 a T9, `deuda_tgr`, `f29_al_dia` | Calzan con las alertas tempranas de la EBA |
| Fraude: ventas cobradas vs. declaradas, cruce compra-venta, deuda oculta | **cubiertas** | T1, T3, `x_cruce_compra_venta` | Es nuestra ventaja: un banco normal no cruza Payku con el SII |
| Fraude: doble cesión de facturas | parcial | `facturas_propias_cedidas` | Se podría detectar con FA `cesiones[]` si una factura aparece con dos cesionarios |
| Altman Z'' | falta | — | Solo **con F22** (capital de trabajo, utilidades retenidas, EBIT, patrimonio y pasivo). Útil como segunda opinión en el informe, no como insumo del puntaje |
| VAN, TIR y payback del proyecto | falta | — | Se podrían calcular si la entrevista pide el flujo esperado del proyecto; fuera del guion del demo |

### 6.4 Propuesta priorizada (para que Marco decida)

Ordenadas por valor para el demo y facilidad con lo que ya tenemos:

1. **Mostrar la tabla de la CMF en el informe** (sin código nuevo de fuentes): "tu PD estándar es 4,91 %; con 1 día de mora sube a 22,93 %; con una garantía real que cubra el crédito baja a 1,86 %". Es accionable para la pyme y creíble para el jurado.
2. **DPO y crecimiento año contra año**: salen de Fapro y el ERP que ya leemos.
3. **Margen EBITDA proxy y Deuda/EBITDA con la deuda declarada en la entrevista**: la deuda financiera queda como `declarado` hasta tener el informe de la CMF.
4. **DSCR completo**: sumar las cuotas que ya paga (cargos recurrentes en el ERP o lo que declare la entrevista) a la cuota nueva.
5. **PTVG** a partir de `garantia_inmuebles` y el monto pedido, para elegir la columna de la tabla de la CMF.
6. **Leer a mano la PDI de la hoja 14 del cap. B-1** y mostrar EL = PD × LGD × monto.
7. Después del demo: mapear el **F22** (balance) para liquidez, leverage, ROA/ROE y Altman Z''; e integrar el informe de deuda de la CMF.

---

## Fuentes

- CMF, [Compendio de Normas Contables para Bancos (PDF)](https://www.cmfchile.cl/portal/normativa/624/articles-29177_doc_pdf.pdf): cap. B-1 §2.1, §3.1.2 y §3.2; cap. B-2 §1; cap. B-3 §3. Extraído el 06-12-2026.
- CMF, [actualización del Compendio, cartera comercial grupal](https://www.cmfchile.cl/portal/prensa/625/w4-article-49592.html).
- Banco Central de Chile, [Clasificación de la cartera y riesgo de crédito](https://www.bcentral.cl/c/document_library/get_file?uuid=b1203662-e957-2bb1-8344-3a6df4e0d738&groupId=33528).
- BCBS, [Basel Framework, CRE31](https://www.bis.org/basel_framework/chapter/CRE/31.htm).
- EBA, [Guidelines on loan origination and monitoring (EBA/GL/2020/06)](https://www.eba.europa.eu/regulation-and-policy/credit-risk/guidelines-on-loan-origination-and-monitoring).
- [Altman Z-score](https://en.wikipedia.org/wiki/Altman_Z-score) y [Altman en sus palabras (CFA Institute)](https://rpc.cfainstitute.org/blogs/enterprising-investor/2016/the-altman-z-score-in-edward-altmans-own-words).
- Falkenstein, Boral y Carty (2000), *RiskCalc for Private Companies: Moody's Default Model* (por verificar el enlace).
- Damodaran, [datos por industria](https://pages.stern.nyu.edu/~adamodar/).
- Corporate Finance Institute, definiciones de ratios (enlaces en cada tabla).
- ACFE, [Report to the Nations](https://www.acfe.com/fraud-resources/report-to-the-nations).
- GAFI, [beneficiario final](https://www.fatf-gafi.org/en/topics/beneficial-ownership.html).

Pendientes de verificar: la PDI de genéricas (imagen en la hoja 14 del cap. B-1), los enlaces de RiskCalc y S&P, el idNorma de la Ley 21.131 y el enlace de la Ley 21.680, y los umbrales marcados como práctica sin fuente pública.
