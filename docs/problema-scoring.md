# Nueva problemática: conocer a la pyme para financiarla (KYC/KYB + scoring)

Sábado 5 de diciembre, después de la mentoría con Payku (~20:00). **Aceptado por el equipo a las 20:20 (D-011).** Ajuste 20:45 (D-012): el financista solo ve carteras anónimas; KYC/KYB y el puntaje son del lado de la pyme. La idea, el guion y los casos ya están al día; el "Alcance propuesto" de abajo es el borrador anterior.

Validación completa con links: https://claude.ai/artifact/EXC2A7JaCmZvgdYiYjiH5S

## En una frase
Antes de financiar a una pyme, quien presta necesita saber quién es, cómo opera y si hay riesgo de fraude. Hoy esa información está repartida en muchos proveedores caros y con trabas. Proponemos centralizarla en módulos, con los cobros reales de Payku como señal principal.

## Lo que dijo Payku en la mentoría (notas de Kuro)
- Lo que necesitan es el **comportamiento de pago** y responder en orden:
  1. ¿Quién soy? **KYC** (la persona) y **KYB** (la empresa).
  2. ¿Cómo está operando mi empresa?
  3. **Scoring de fraude**: ¿hay posibilidad de pérdida o estafa?
  4. Recién después, si quiero, ir más profundo y conocer más del negocio. Todo apunta a mostrarle información relevante **a quien financia**.
- Hicieron énfasis en que KYC y KYB son lo más importante.
- **Se debe validar a todo accionista con más de 10%** de la empresa.
- **Hacerlo muy modular**: si no, sale muy caro y no se puede ofrecer. Se paga solo por el nivel de profundidad que se necesita.
- Proveedores que usan o conocen hoy:
  - **quienes.cl**: información simplificada.
  - **Chapi**: información comercial y transaccional.
  - **Sumsub**: verificación facial 3D. Payku dice que le paga **~USD 3.500 al mes** por datos de scoring de los negocios con que trabaja, y que conocer más cuesta más.
- El problema que ven: mucho ruido y trabas, y nada que centralice toda la información. Llegar a nivel profundo está muy regulado; se podría resolver con carteras.
- **Idea que les gustó mucho**: vender el scoring promedio de **carteras de negocios anónimos** que nosotros hayamos calificado, al estilo de los bonos hipotecarios. Eso quita la limitación de compartir datos de una empresa puntual.

## Entrevista con el gerente de riesgo de Itaú (sáb ~23:30)
Antes fue gerente en Scotiabank. Resumen de Kuro (Martín):
- "Vamos 2-3 años tarde con la idea original. El cliente final debieran ser las pymes."
- Alrededor del 50% de las pymes que piden crédito se rechaza por no tener la información ordenada.
- Flujo de hoy: ejecutivo junta lo básico → crédito devuelve un correo con preguntas → la pyme se demora en juntar más información.
- Lo básico es el flujo de caja (uso de fondos, cómo va a pagar); después, la industria y el negocio en particular; al final, conocer al gerente general.
- "Quizás haya un nicho en estandarización de entrevistas con IA para ahorrar tiempo y plata en viajes."
- Esto dio origen a D-013 (`docs/idea.md`).

## Por qué el problema es real (cifras con fuente)
| Dato | Cifra | Fuente |
|---|---|---|
| Rechazo de crédito entre quienes lo pidieron (2022) | Mipymes 15% vs grandes 3% (5 veces) | ELE-7, Min. Economía, dic 2024, p. 11-12 |
| Mipymes sin ninguna deuda con banco o institución financiera | 77,6% | Dipres, evaluación Crédito Mipyme Corfo, 2026 |
| Mipymes que financian su capital de trabajo con plata propia | 95,2% | Dipres 2026 |
| Parte de los préstamos comerciales que va a pymes | Chile 19,3% vs mediana OCDE 48,5% | CMF, vía Diario Financiero, ago 2025 |
| Tasa pyme vs grande (2024) | 11,2% vs 7,2% | OCDE 2024, citada por Dipres |
| Microemprendedores que necesitan crédito y no lo piden | 53,7% | EME-8 2025, citada por Dipres |

Causa de fondo según Dipres: los bancos "carecen de información transparente y asumen altos costos de transacción fijos", y los intermediarios no bancarios no han cambiado sus modelos de scoring. **El problema no es que falte plata, es que falta información confiable y barata sobre la pyme.**

Disposición a pagar: Payku ya paga ~USD 3.500 al mes a un solo proveedor (dicho en la mentoría, sin verificar).

## Competencia
Análisis completo por competidor (modelo de negocio, precios, matriz y lámina): `docs/pitch/competencia.md`.

| Quién | Qué hace | Lo que no hace |
|---|---|---|
| quienes.cl | Información simplificada de personas y empresas | No mide cómo opera el negocio |
| Chapi | Información comercial y transaccional | (por revisar) |
| Sumsub | KYC/KYB y verificación facial 3D | Caro; no conoce los cobros de la pyme en Chile |
| Equifax y burós | Morosidad (información negativa) | No mira ventas ni cobros reales |
| Xepelin | Presta hasta $50 millones con datos operacionales | El score no sale de Xepelin |
| BancoEstado + Floid | Reportería con datos del SII | Solo sirve para BancoEstado |
| Mercado Pago | 120.049 créditos a vendedores en 2025 con datos de pago | Solo a quienes venden con Mercado Pago |

Nuestra diferencia: un solo lugar, por módulos (se paga solo lo que se usa), que suma identidad, empresa, accionistas y los cobros reales de Payku, y entrega un score explicado.

## Alcance propuesto para la demo (por confirmar con el equipo)
Módulos en el orden que pidió Payku, cada uno se puede encender por separado:
1. **KYC**: identidad del representante (verificación simulada).
2. **KYB**: datos de la empresa y sus accionistas; marcar a todo el que tenga más de 10% y validarlo también.
3. **Cómo opera**: señales de los cobros en Payku (ventas por mes, anulaciones, clientes recurrentes, concentración de clientes).
4. **Fraude**: alertas simples y explicadas.
5. **Score** con sus 3 razones principales, listo para el financista.

Fuera de la demo (roadmap y pitch): profundizar más allá del score; el mercado de carteras anónimas; open finance (parte en julio de 2027).

Señales de Payku que sirven (endpoints en `docs/referencias/payku-docs-oficial-es.md`): transacciones, movimientos, saldo, conciliaciones, anulaciones, suscripciones y clientes.

Datos de empresas y accionistas: Croma (perk del evento) tiene empresas, CMF, causas y SII de Chile; por probar.

## Riesgos regulatorios
| Riesgo | Qué dice la norma | Qué hacemos |
|---|---|---|
| Vender el score a bancos o fondos | Ley Fintec 21.521: "asesoría crediticia" requiere registro en la CMF | Pitch: "nos inscribimos como asesor crediticio" |
| Carteras anónimas para inversionistas | Puede entrar en securitización u oferta pública, reguladas por la CMF (sin verificar en detalle) | Roadmap, fuera de la demo |
| Datos de la empresa y sus clientes | Rige la Ley 19.628; la 21.719 se aplazó al 15-10-2027 | Consentimiento explícito; la pyme decide con quién comparte |
| Verificación facial | Dato biométrico, sensible | En la demo va simulada |
