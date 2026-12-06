# Modelo de negocio

Decidido por el equipo el domingo 6 de diciembre de madrugada (D-014). Reemplaza la idea de carteras anónimas (D-012). Lo legal se da por resuelto: operamos con registro en la CMF, y el seguimiento semanal va en los términos y condiciones del contrato.

## En una frase
Gratis, la pyme junta su información y sabe si está lista para pedir crédito. Si paga, la preparamos y le decimos en qué banco tiene más chance. Los bancos pagan por encontrar pymes que ya buscan crédito y vienen analizadas.

**No vendemos datos de pymes: vendemos acceso a los datos que la pyme decidió compartir.** Decirlo en el pitch antes de que lo pregunten.

## Quién paga qué
| Cliente | Gratis | Pagado |
|---|---|---|
| **Pyme** | Centraliza su información (cobros en Payku, SII, banco, ERP) y recibe un resumen: ¿está lista para salir a buscar financiamiento? Si no, qué le falta | **Preparación**: los bancos donde tiene más probabilidad de aprobación, un informe de lo que le falta pulir y una entrevista de práctica por voz, como la del analista de crédito (ElevenLabs) |
| **Banco o financista** | — | **Acceso a la base** (estilo Apollo o Lusha) para buscar pymes que aceptaron compartir sus datos, ya analizadas: rubro, tamaño, flujo de caja, puntaje por áreas y cuánto necesitan. Incluye **seguimiento semanal** con los datos actualizados de las pymes que sigue |

## Por qué funciona
- **Resuelve el huevo y la gallina.** Lo gratis junta pymes antes de que haya bancos; los primeros bancos encuentran una base ya armada.
- **Hay ingresos desde el día 1.** La pyme que necesita crédito ahora paga la preparación, sin esperar a los bancos.
- **El banco paga por algo mejor que una lista fría.** Como en Apollo, paga por encontrar clientes, pero aquí son pymes que buscan crédito ahora, con el flujo de caja verificado contra cobros reales. El ejecutivo se ahorra la vuelta de "crédito devuelve un correo con preguntas" que describió el gerente de riesgo de Itaú.
- **Lo que no se copia.** Cada pyme que se prepara y reporta si le aprobaron el crédito mejora la recomendación de "dónde tienes más chance". Un competidor nuevo parte sin ese historial.

## Precios (hipótesis para validar)
- **Pyme** (confirmado por Martín, 6-dic 09:18): **$10 mil por preparación + 1 % del crédito adjudicado**, con tope: informe de puntaje por áreas, práctica de entrevista por voz (ElevenLabs) y 3 meses de actualización semanal. Ojo: la proyección de ingresos de más abajo todavía usa ~$50 mil por pyme; está por recalcular.
- **Banco**: **UF 0,5 por ficha de pyme que el banco abre** + **0,5 % del crédito otorgado, con tope de UF 5 por crédito**. La suscripción mensual por ejecutivo (como Apollo) se puede ofrecer como paquete de fichas al mes. Piloto: los primeros 3 meses solo se cobra el 0,5 % por crédito otorgado, sin cobro por ficha, para que el banco no arriesgue nada. Propuesto por Martín el 6-dic; detalle abajo.
- Referencias del mercado: Nav (EE. UU.) cobra US$40–75 al mes a pymes; verificar una empresa cuesta US$2–5 en Middesk. Detalle en la investigación de Andrés.

## Cobro a bancos: cuánto ahorra y cuánto paga (estimación)
Las cifras son estimaciones nuestras con fuentes públicas; detalle y links en [rentabilidad-credito-pyme.md](rentabilidad-credito-pyme.md). Caso tipo: crédito pyme de $20 millones a 12 meses, que le deja al banco ~$485 mil después de costo de fondos y pérdida esperada.

**Cuánto le ahorramos al banco por cada crédito que otorga: ~$117 mil (rango $40–320 mil).**

| De dónde sale el ahorro | Promedio | Rango | Supuesto |
|---|---|---|---|
| Horas del ejecutivo en la carpeta aprobada | $28 mil | $9–114 mil | Ahorramos la mitad de 2 a 8 horas por solicitud (Bain) |
| Carpetas que hoy se caen | $56 mil | $19–150 mil | Si ~50 % se cae (testimonio del gerente de riesgo de Itaú), cada crédito arrastra una evaluación perdida |
| Menor pérdida por puntaje y seguimiento semanal | $33 mil | $11–55 mil | Pérdida esperada baja 0,3 puntos (cada 0,1 punto = $11 mil) |
| **Total** | **~$117 mil** | **$40–320 mil** | Casi un 25 % más de ganancia por crédito |

Un banco que otorga 1.000 créditos pyme al año ahorraría ~$117 millones (el 1.000 es un ejemplo).

**Por qué 0,5 % y no 1 %.** Quien refiere una pyme cobra hoy 1 % del crédito (Kredito en Chile; 1–2 % en Brasil, 2 % iwoca en Reino Unido). El 1 % se llevaría el 41 % de lo que gana el banco con el crédito; el 0,5 %, el 21 %. Frase para el pitch: "la mitad de lo que pagan hoy, y solo si cursan".

**Cuentas para el banco** (crédito de $20 millones, 1 de cada 2 fichas abiertas termina en crédito):

| | Monto |
|---|---|
| Paga por fichas (UF 0,5 × 2) | −$40 mil |
| Paga por crédito otorgado (0,5 %) | −$100 mil |
| Ahorro en evaluación y riesgo | +$117 mil |
| Ganancia del crédito nuevo | +$485 mil |
| **Le queda al banco** | **~$460 mil** (con 1 % serían ~$360 mil) |

El ahorro paga casi todo el cobro; el cliente nuevo es ganancia neta. El tope de UF 5 evita que el 0,5 % se dispare en créditos grandes. Ley Fintec (NCG 502): hay que mostrarle a la pyme quién nos paga y cuánto.

## Cobro a pymes: cuánto pagan y cuánto se ahorran (estimación)
Supuesto: paga el 20 % de las pymes que usan lo gratis (centralización de datos), a ~$50 mil por preparación. Referencias: Nav cobra US$40–75 al mes en EE. UU.; un informe Equifax de empresa cuesta $27.990.

**Cada pyme que paga se ahorra ~$250 mil (rango $190–350 mil), unas cinco veces el precio.**

| Qué se ahorra | Monto | De dónde sale |
|---|---|---|
| Horas del dueño en papeleo | $60–120 mil | ~25 h de papeleo por crédito (Fed, citada por [HBS](https://www.library.hbs.edu/working-knowledge/why-small-business-lending-is-not-recovering)); ahorramos la mitad a $5–10 mil la hora |
| Contador para armar estados financieros para el banco | $50–150 mil | No viene en la mensualidad del contador ([cuantomecuesta](https://cuantomecuesta.com/cl/contador/)); se estimó como trámite puntual |
| Revisar su propio informe comercial | ~$28 mil | Precio de lista Equifax |
| Mejor tasa por llegar preparada (0,5 punto menos) | ~$55 mil al año | Crédito de $20 millones |

Lo más grande no está sumado: conseguir el crédito. Una de cada 4–5 microempresas que pide crédito es rechazada (ELE; BID 2026). La mejora de tasa y las horas ahorradas son supuestos para validar con pymes.

## Tamaño de mercado e ingresos proyectados (estimación)
| Nivel | Empresas | Fuente |
|---|---|---|
| Mipymes con ventas | ~1,2 millones | SII 2024 |
| Empresas con deuda bancaria | 1.236.896 | CMF, ago-2025 |
| **Piden crédito cada año** | **~200 mil** (17 %) | ELE-7, Min. Economía (2022) |
| Solicitudes al año (piden en 1,5–2 lugares) | 300–400 mil | Estimación nuestra |
| Créditos con garantía FOGAPE | ~200 mil al año | Dipres (153.754 entre ene y sep 2025) |
| Ya usan financiamiento fintech | 107.688 | FinteChile 2025 |

**Nuestro perfil: ~150 mil pymes**, las micro y pequeñas que piden crédito, donde se concentran el rechazo y las carpetas desordenadas.

**Supuestos por pyme captada al año:** 2 financistas abren su ficha (UF 1, ~$40 mil); la mitad consigue un crédito de ~$20 millones (0,5 % = $100 mil, $50 mil promedio por pyme) → **~$90 mil de bancos por pyme**. Más el 20 % que paga ~$50 mil → **~$10 mil de pymes por pyme**.

| | Pymes (% del mercado) | Financistas clientes | Bancos | Pymes | **Total al año** |
|---|---|---|---|---|---|
| Año 1 | 2.000 (1 %) | 3–5 | ~$180 millones | ~$20 millones | **~$200 millones** (~US$210 mil) |
| Año 2 | 6.000 (3 %) | 5–8 | ~$540 millones | ~$60 millones | **~$600 millones** (~US$630 mil) |
| Año 3 | 10.000 (5 %) | 8–10 | ~$900 millones | ~$100 millones | **~$1.000 millones** (~US$1,05 millones) |

- Con el piloto (3 meses sin cobro por ficha) el año 1 queda en ~$180 millones.
- Caso conservador: si al principio solo entran factorings o fintech (montos más chicos), el año 1 baja a ~$110 millones.
- Año 2 interpolado. Si se usa el 31,6 % del BID en vez del 17 %, el mercado casi se duplica. Ticket de $20 millones ≈ promedio FOGAPE (~550 UF); en micro ~400 UF.
- Con 1.000 créditos al año por banco, ningún financista cambia su escala: solo FOGAPE cursa ~200 mil al año.

**Frase para el pitch:** "Con el 5 % de las pymes que piden crédito cada año, llegamos a US$1 millón de ingresos al año. El 90 % lo pagan los bancos."

## Cómo partir con la recomendación de bancos
Al principio no sabemos qué banco aprueba a quién. Se parte con las condiciones públicas de cada banco (montos, antigüedad mínima, rubros, requisitos) y se aprende de lo que cada pyme reporta después. Regla: la recomendación a la pyme no depende de qué banco nos paga, y se dice.

## Competidores para nombrar
- **CapitalYa.cl** (Equifax y Alprestamo, 2026): conecta pymes con factorings usando datos de Equifax. Nosotros preparamos a la pyme con sus cobros reales y una entrevista, y le decimos qué mejorar.
- **Flow + R2** (dic 2026): crédito para los comercios de Flow con el modelo de R2. Es un solo prestamista; nosotros abrimos la pyme a todos los bancos.
- **Xepelin, Mercado Pago**: prestan con su propio capital. Nosotros no prestamos: preparamos y conectamos.
- **Apollo, Lusha**: bases de contactos frías. La nuestra es de pymes que quieren crédito ahora y ya vienen analizadas.

## En la demo
- Pyme: el resumen gratis ("te falta X"), el módulo pagado con la entrevista de práctica por voz y el informe de qué pulir.
- Banco: la búsqueda en la base con una pyme que aceptó compartir, y su ficha analizada.
