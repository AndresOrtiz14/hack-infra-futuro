# Competencia: scoring pyme con KYC/KYB y carteras anónimas

6 de diciembre de 2026. Versión editable con la matriz dibujada: https://claude.ai/artifact/FSCn4SRB1duZ6CUuB47yb1

## Resumen

Nadie en Chile junta las tres piezas que juntamos nosotros: verificar a la pyme (KYC/KYB), medir su capacidad de pago con sus datos de operación, y ofrecer ese riesgo a muchos financistas en carteras anónimas. Cada competidor tiene una pieza:

- **Verifican, pero no miden si paga:** Sumsub, Chapi, DeQuiénEs.
- **Tienen los datos, pero no puntúan ni venden riesgo:** Floid, Fintoc, Chipax, Duemint, Treinta.
- **Puntúan bien, pero guardan el puntaje para prestar su propia plata:** Xepelin, Mercado Pago, Cumplo.

Los más peligrosos son Xepelin (modelo de IA con datos operacionales, ingresos cercanos a US$100 M) y Mercado Pago, que ya vende carteras: su fondo con Frontal Trust (más de US$60 M, nov 2024) compra créditos pyme a TAB + 3,9%. Eso prueba que los institucionales compran riesgo pyme empaquetado, pero hoy solo existe para vendedores de Mercado Pago. Nuestra posición: infraestructura neutral, no prestamista.

Finameri no aparece en fuentes públicas: confirmar el nombre.

**Nuevo con datos de treg (6-dic, noche):** apareció un rival directo que no teníamos, **Trantor** (Santiago, 2022, 2-10 personas): lee la carpeta tributaria con IA y entrega una evaluación de crédito B2B al instante. Es el más parecido a nuestro puntaje explicado, pero es chico y le sirve a quien vende a crédito, no a financistas. Además, **Floid** se declara en LinkedIn con especialidades "Creditscoring" y "Perfil de Riesgo": ya no es solo una tubería de datos. Ver la sección "Datos de treg".

## 1. Verificación y antecedentes

| Empresa | Qué vende, a quién, precio | Tamaño y financiamiento | Cubre | No cubre |
|---|---|---|---|---|
| [Sumsub](https://sumsub.com/our-journey/) | KYC, KYB y fraude global. USD 1,35/verificación, mín. USD 149/mes; KYB solo a medida. Payku le paga ~USD 3.500/mes. | Fundada 2015 (Londres), +500 personas, Serie B 2022 (monto no publicado). | Identidad, documentos, KYB, fraude. | Capacidad de pago, datos SII/ventas, puntaje, carteras. |
| [Chapi](https://chocale.cl/2026/11/chapi-acelera-el-alta-de-proveedores-con-due-diligence-e-inteligencia-artificial/) | Compliance Chile: riesgo por RUT (juicios, PEP, UAF, listas), mallas societarias, carpeta tributaria con IA. [UF 4/mes (30 consultas) a UF 40 (2.500)](https://info.buk.cl/hubfs/partners-cl/Propuesta%20Comercial%202025%20-%20Chapi%20%20_%20KYC%20KYP.pdf). | +600 empresas (nov 2026), +50 fuentes públicas. | Antecedentes, socios, beneficiarios finales, monitoreo. | Flujo, ventas, cobros, puntaje de crédito. |
| [DeQuiénEs + CobranzaOnline](https://g5noticias.cl/2026/09/19/nueva-herramienta-permite-a-pymes-evaluar-el-riesgo-de-una-empresa-y-el-de-toda-su-red-societaria-antes-de-venderle-a-credito/) | Consulta por RUT: morosidad vigente y pasada, malla societaria a 3 niveles (sep 2026). Precio no publicado. Probablemente el "quienes.cl" que nombró Payku (sin confirmar). | Sin cifras. | Morosidad y red de socios. | Datos internos, KYC de personas, puntaje explicado. |

## 2. Datos e infraestructura

| Empresa | Qué vende, a quién, precio | Tamaño y financiamiento | Cubre | No cubre |
|---|---|---|---|---|
| [Floid](https://chocale.cl/2023/09/bancoestado-y-floid-presentan-herramienta-de-open-finance-destinada-a-pymes-chilenas/) | API open finance (bancos + SII). Con BancoEstado: Reportería Financiera gratis para la pyme; el banco la usa para evaluar riesgo. | +15.000 pymes en BancoEstado; [+70 clientes en 4 países](https://www.df.cl/mercados/banca-fintech/fintech-de-open-finance-floid-expande-sus-negocios-de-la-mano-de) (dic 2022); US$2,25 M levantados (2021). | Conexión a datos. | Puntaje propio, KYB, varios financistas. |
| [Fintoc](https://www.df.cl/mercados/banca-fintech/los-planes-de-fintoc-para-2026-nuevo-sistema-operativo-de-pagos-y) | Pagos cuenta a cuenta y cobros recurrentes; comisión menor que tarjeta. | ~US$350 M/mes procesados (fin 2025); [Serie A US$7 M](https://techcrunch.com/2024/04/25/fintoc-a2a-payments-chile-mexico). | Datos de cobros. | Puntaje, KYB, financistas. |

## 3. Gestión de la pyme (posibles fuentes, no rivales)

| Empresa | Qué vende, precio | Tamaño | Cubre | No cubre |
|---|---|---|---|---|
| [Chipax](https://chipax.com/precios/) | Finanzas pyme: SII, conciliación, flujo, cobranza. Gratis, UF 2/3/4 al mes (anual) + UF 0,5 piloto automático. | Solo Chile. | Flujo y facturas propias. | Puntaje, verificación, financistas. |
| [Duemint](https://www.diarioestrategia.cl/texto-diario/mostrar/4770270/duemint-solo-7-anos-colaboran-cobranza-mil-millones-dolares-mensuales) | SaaS de cobranza B2B. Precio no publicado. | +1.000 clientes, +US$1.000 M/mes cobrados, 5 países (mar 2024). | Cómo le pagan a la pyme. | Puntaje hacia terceros, KYB. |
| [Treinta](https://www.valoraanalitik.com/?p=170876) | App gratis para micronegocios; productos pagados y comisiones. | ~4 M usuarios, 18 países, Serie A US$46 M. | Ventas y fiado. | Crédito, puntaje, KYB. |

## 4. Prestamistas con puntaje propio (competencia directa)

| Empresa | Qué vende, precio | Tamaño y financiamiento | Cubre | No cubre |
|---|---|---|---|---|
| [Xepelin](https://www.df.cl/df-mas/por-dentro/xepelin-levanta-us-20-millones-en-ronda-liderada-por-nazca-ventures-con) | Factoring, pagos B2B y [Capital de Trabajo](https://www.startupresearcher.com/news/xepelin-unveils-fast-working-capital-for-chilean-smes) (nov 2025): hasta ~US$53.600, 60-360 días, sin garantías, modelo de IA con datos operacionales. | +70.000 empresas, ~500 personas, ingresos ~US$100 M; valorización de US$720 M a ~US$400 M (ene 2026); Serie A US$230 M, Serie B US$111 M. | Puntaje + plata. | No vende su puntaje; la pyme no se lo lleva. |
| [Mercado Pago](https://chocale.cl/2026/04/creditos-digitales-para-pymes-ganan-terreno-y-anota-crecimiento-en-regiones/) | Créditos a sus vendedores con datos de transacciones: 120.049 en 2025, 24% fuera de la banca. [Fondo con Frontal Trust](https://www.df.cl/mercados/bolsa-monedas/frontal-trust-y-mercado-pago-lanzan-fondo-de-us-60-millones-para) +US$60 M que compra esas carteras (ticket ~$5 M, 1-18 meses, TAB + 3,9% ≈ 9,3%), MP pone el capital junior. | Parte de Mercado Libre. | Puntaje + plata + carteras a institucionales. | Solo sus vendedores; no usa ERP, SII ni otras pasarelas. |
| [Cumplo](https://www.descubre.vc/cumplo) | Conecta pymes con inversionistas: factoring, pronto pago, capital de trabajo. Comisión por operación. | +US$2.000 M intermediados; Chile, México, Perú; desde 2011. | Puente pyme-inversionista. | KYB, puntaje portable, carteras anónimas por rubro. |

Mercado: 107.688 usuarios de financiamiento fintech en 2025; 92% de las operaciones fue factoring; 87% había sido rechazado por un banco ([FinteChile vía DF](https://www.df.cl/mercados/banca-fintech/negocio-de-factoring-de-fintech-financio-a-mas-de-100-mil-empresas-en-2025)).

## Datos de treg (6 de diciembre, 22:30)

Consultados con treg.to: LinkedIn (empleados y seguidores), tráfico orgánico estimado en Google Chile (DataForSEO, visitas/mes, estimación) y volumen de búsqueda en Chile (Serpstat). Costo total ≈ USD 0,05. Las cifras de tráfico son estimaciones de modelo, sirven para comparar entre ellos, no como cifra exacta.

| Empresa | Personas (LinkedIn) | Seguidores | Clientes que declaran | Tráfico orgánico CL/mes | Búsquedas de su marca CL/mes |
|---|---|---|---|---|---|
| Xepelin | 577 (501-1.000) | 107.000 | +60.000 empresas; +US$445 M levantados (deuda + capital) | ~3.100 | 6.600 |
| Cumplo | 281 | 21.600 | 3.381 pymes, US$892 M prestados (texto de LinkedIn, puede estar desactualizado) | ~120 | sin dato |
| Fintoc | 51-200 | 26.600 | +1.300 empresas en Chile y México | ~2.900 | sin dato |
| Duemint | 45 | 7.000 | +1.000 empresas | ~3.600 | sin dato |
| Chipax | 35 | 16.200 | +1.800 pymes; único que paga anuncios en Google (~850 clics/mes) | ~3.000 | 4.400 |
| Floid | 28 (fundada 2019) | 8.500 | Especialidades: "Creditscoring", "Evaluación Crediticia", "Perfil de Riesgo" | ~40 | sin dato |
| Maxxa (gomaxxa.com) | ~19 | sin dato | Financiamiento pyme; blog muy fuerte | ~49.000 | sin dato |
| Trantor | 2-10 (fundada 2022) | sin dato | IA sobre documentos tributarios → evaluación de crédito B2B | ~100.000 (*) | sin dato |
| Credex | ~4 | sin dato | "Tecnología para evaluación, riesgo y decisiones crediticias" | ~0 | sin dato |
| DeQuiénEs | sin dato | sin dato | Consultas por RUT | ~21.000 | sin dato |
| Equifax Chile | grande | sin dato | Informe comercial (Dicom) | ~23.500 + anuncios | sin dato |
| Mercado Pago | grande | sin dato | | ~57.000 | sin dato |
| Chapi, Sumsub | sin dato | sin dato | | Chapi ~10, Sumsub ~0 en Chile | sin dato |

(*) El tráfico de Trantor parece inflado por páginas de consulta tributaria; tomarlo con cautela.
Finameri: finameri.com y finameri.cl no tienen tráfico ni ficha. Sigue sin confirmarse que exista con ese nombre.

**Demanda en Google Chile (búsquedas/mes):** factoring 5.400, "crédito pyme" 720, "crédito para empresas" 590, "financiamiento pyme" 170. El clic en "factoring" cuesta ~US$2,7, el más caro de la lista: los financistas pagan caro por encontrar pymes. "Score crediticio", "informe comercial empresa" y "capital de trabajo pyme" no tienen volumen medible: la pyme no busca "puntaje", busca plata.

**Qué cambia para nosotros**
1. **Trantor y Credex son rivales directos chicos.** Trantor hace casi lo mismo que nuestro puntaje sobre el SII, pero solo con documentos tributarios y para el que vende a crédito. Nosotros sumamos KYC/KYB, ERP, cobros y la llegada a muchos financistas.
2. **Floid se mueve hacia el scoring.** Hay que decir "Floid trae datos y una evaluación para el banco que lo contrata; nosotros somos el puntaje que la pyme lleva a cualquier financista". Sigue siendo posible proveedor.
3. **Tamaños para la lámina:** Xepelin tiene entre 13 y 20 veces más personas que Duemint, Chipax o Floid. El hueco neutral lo ocupan hoy empresas de 2 a 30 personas: nadie grande lo está atacando.
4. **El lado del financista paga.** El clic en "factoring" vale ~US$2,7 y Equifax y Chipax compran anuncios. Vender pymes ya puntuadas a financistas ahorra ese costo de adquisición: es un argumento de modelo de negocio.

## Matriz de posicionamiento

Eje X: qué mide de la pyme (solo identidad → identidad + operación + pagos). Eje Y: a quién sirve el puntaje (prestamista con su propia plata → neutral, muchos financistas). Posiciones = lectura nuestra.

```
 Neutral  | Sumsub   Chapi                 |                 NOSOTROS
          |      DeQuiénEs   Floid  Trantor|   (hueco: completo y neutral)
          |--------------------------------+-------------------------------
          |               Cumplo           |   Mercado Pago
Prestam.  |                                |              Xepelin
           Solo identidad  ------------------------>  Identidad + operación + pagos
```

Chipax, Duemint, Fintoc y Treinta no puntúan: son fuentes que podemos conectar.

## Nuestra diferenciación

1. **Una pyme entera en un puntaje explicado:** identidad y socios + morosidad + operación (SII, ERP, facturas) + cobros Payku.
2. **Neutrales, no prestamistas:** se lo damos a cualquier financista, incluidos los que compiten con Xepelin y Mercado Pago.
3. **Carteras anónimas:** el modelo que Mercado Pago validó con Frontal Trust, abierto a pymes de cualquier canal; identidad solo con doble consentimiento.

Disposición a pagar: Payku ya gasta ~USD 3.500/mes en Sumsub solo por identidad.

### Lámina

**Todos ven un pedazo de la pyme. Nosotros la vemos entera y la ofrecemos sin exponerla.**
- Sumsub y Chapi verifican quién es. No saben si paga.
- Floid, Chipax y Duemint tienen los datos. No le ponen nota ni se la muestran a un financista.
- Xepelin y Mercado Pago ponen nota. Se la guardan para prestar su propia plata.
- Nosotros: KYC/KYB + puntaje explicado + carteras anónimas para cualquier financista.

## Preguntas probables del jurado

- **¿Y si Xepelin lo hace?** Su puntaje es su ventaja para prestar; abrirlo ayuda a sus competidores, que son nuestros clientes.
- **¿Por qué no Dicom/Equifax?** Mira sobre todo deudas impagas por RUT; no ve flujo, facturas, cobros ni socios verificados (lectura nuestra, no revisada a fondo).
- **¿Floid no hace esto?** Trae datos y una evaluación al banco que lo contrata (se declara en "Creditscoring"), pero no hace KYB ni lleva la pyme a varios financistas. Es posible proveedor.
- **¿Y Trantor?** Lee la carpeta tributaria con IA para decidir crédito entre empresas. Es la pieza SII de lo nuestro; nos falta ver su precio. No verifica identidad ni ofrece carteras a financistas.
- **¿Mercado Pago ya vende carteras?** Sí, y eso valida el modelo; pero solo con sus vendedores.
- **¿Es legal?** Puntaje de pyme identificada a terceros = asesoría crediticia (Ley 21.521, registro CMF). Vender créditos = securitización o financiamiento colectivo. En el demo el financista solo ve carteras anónimas.
