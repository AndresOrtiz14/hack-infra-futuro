# ¿Cuánto gana un banco con un crédito pyme?

6 de diciembre de 2026. Objetivo: saber cuánto puede pagar un financista por una solicitud ya preparada y puntuada (idea: UF 0,5 a 1).

## Respuesta corta

En un crédito pyme típico de **$20 M a 12 meses en cuotas**, el banco gana unos **$800 mil antes de pérdidas y gastos** (≈4% del monto) y unos **$500 mil después de pérdidas esperadas** (≈2,5%), sin contar sus costos de operación. Cobrar **UF 0,5 a 1 (~$20 mil a $40 mil)** por solicitud preparada equivale a **4% a 8% de ese margen**. Es defendible si le ahorramos al banco horas de análisis o le bajamos la morosidad aunque sea un poco.

## Por qué no sale directo del estado de resultados

Los bancos publican el margen de intereses total del banco, no por crédito ni por segmento pyme (salvo algunos que reportan un segmento "Pymes" en su análisis de gestión; no lo revisé esta noche). El margen por crédito hay que armarlo con: tasa que paga la pyme − costo de la plata del banco − pérdida esperada − costo de operar el crédito.

## Datos usados (con fuente)

| Pieza | Valor | Fuente |
|---|---|---|
| Tasa promedio colocaciones comerciales en pesos (todas las empresas) | 8,3% anual (oct 2026) | [Banco Central, Informe Mensual de Estadísticas Monetarias y Financieras, oct 2026](https://www.bcentral.cl/documents/33528/8749947/Informe+Mensual+de+Estad%C3%ADsticas+Monetarias+y+Financieras+octubre+2026.pdf) |
| Brecha pyme vs grande | pyme 11,2% vs grande 7,2% (≈ +4 pp) | OCDE 2024 citada por Dipres (ver doc de validación) |
| Techo del mercado: interés corriente, créditos no reajustables ≥90 días entre 200 y 5.000 UF | 20,12% (máximo legal 30,18%) | [Diario Oficial, 14 nov 2026](https://www.diariooficial.interior.gob.cl/publicaciones/2026/11/14/44599/01/2902806.pdf) — mezcla consumo y comercial, sirve como techo |
| Costo de la plata del banco (depósitos a plazo 90 días a 1 año) | 4,6% anual (oct 2026) | Banco Central, mismo informe |
| Provisiones cartera comercial bancos | 2,52% (sep 2026); mora 90 días 2,20%; cartera deteriorada 5,91% | [CMF, informe de bancos y cooperativas a sep 2026](https://www.cmfchile.cl/portal/estadisticas/626/articles-114535_recurso_1.pdf) |
| Provisiones cartera comercial cooperativas (más pyme) | 5,22%; mora 90 días 6,06% | CMF, mismo informe |
| Firmas pequeñas | incumplimiento "elevado", mayor que el promedio (sin cifra) | [Banco Central, IEF 2.º semestre 2025](https://cdn.senado.cl/portal-senado-produccion/s3fs-public/2025-11/informe-de-estabilidad-financiera-segundo-semestre-2025.pdf) |
| Rentabilidad de la banca | ROE ~15%, ROA ~1,3% | [CMF, dic 2025](https://www.cmfchile.cl/portal/prensa/625/w4-article-103160.html) |

## Cálculo: crédito de $20 M, 12 cuotas

Supuestos nuestros: tasa 12% (promedio comercial + brecha pyme), costo de fondos 4,6%, pérdida esperada 3% anual sobre el saldo (entre bancos 2,5% y cooperativas 5,2%). Saldo promedio en el año ≈ $10,8 M porque se va pagando.

| | Monto | % del crédito |
|---|---|---|
| Intereses que paga la pyme (12%) | $1.324.000 | 6,6% |
| − Costo de la plata (4,6% sobre saldo) | −$498.000 | |
| **= Margen bruto** | **$825.000** | **4,1%** |
| − Pérdida esperada (3% sobre saldo) | −$325.000 | |
| **= Margen después de riesgo** | **$500.000** | **2,5%** |
| − Costo de evaluar, operar y cobrar | sin dato público | |

Sensibilidad (margen después de riesgo): tasa 10% → $276 mil; 14% → $726 mil; 20% → $1,4 M.

## Qué significa para nuestro precio

- UF 0,5–1 (~$20–40 mil, UF ≈ $40 mil) es **4%–8% del margen después de riesgo** de un crédito de $20 M. En créditos más chicos ($5 M) el margen cae a ~$125 mil y UF 1 ya sería un tercio: ahí conviene cobrar menos o un % del monto.
- El argumento fuerte no es el precio sino el ahorro: si nuestro puntaje baja la pérdida esperada de 3% a 2,5%, el banco gana ~$54 mil más por crédito, más que lo que nos paga.
- Para factorings y fondos chicos el costo de evaluar pesa más, porque no tienen equipo de riesgo.

## Lo que falta confirmar

- Tasas comerciales por tamaño de empresa: el Banco Central las mide por "estrato de ventas" (IEF) pero no encontré la serie pública esta noche.
- Costo operativo por crédito pyme en Chile: no hay cifra pública; habría que preguntarlo a un banco o a Payku.
- Segmento "Pymes" en los estados financieros de Santander o BancoEstado.
