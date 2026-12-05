# La idea

> **Ojo (sáb 20:15):** tras la mentoría con Payku hay una propuesta de pivote a KYC/KYB y scoring de pymes para financistas (D-011, por confirmar). Ver `docs/problema-scoring.md`. Hasta que el equipo confirme, lo de abajo sigue vigente.

Elegida el sábado 5 entre las 17:30 y las 18:40 (D-008). No se reabre salvo lo que diga "Si algo cambia" en el plan.

## Cómo se llegó
- Las notas del equipo ("Infrafuturo": un sistema parecido a HiGestio, con contabilidad, simplicidad por WhatsApp, fidelización y fiado con recordatorios) se contrastaron en el Excalidraw del equipo (tablero v2) y Fable 5.2 corrigió los datos.
- El track es Fintech y Dinero (D-007), así que el héroe del demo es **la plata**: cobrar el fiado y saber cuánto es del dueño.
- La gestión y la fidelización no se escriben: se reciclan enteras de HiGestio y LoyalGrowth con permiso de su dueño (D-009). Lo que se programa en 19 h es la capa de la plata y lo que une las partes.

## Elegida
- **En una frase** (que el jurado entienda sin contexto): un solo sistema para el almacén que vende con boleta, cobra el fiado por WhatsApp con un link y le dice al dueño cuánta plata es suya, sin abrir una planilla.
- **Para quién**: almacenes, minimarkets y negocios de barrio en Chile que fían.
- **Qué le duele hoy y cuánto**: el fiado vive en un cuaderno; el dueño no sabe cuánto le deben ni cuánto de la caja es suyo, y cobrar es incómodo. Los sistemas de gestión cobran 1,5 a 3 UF al mes (Defontana, Nubox) y ninguno cobra el fiado.
- **Qué hace el agente**:
  - Cobra el fiado por WhatsApp dentro de la ley: lunes a sábado de 8 a 20 h, sin feriados, máximo 2 mensajes por semana con 2 días entre ellos, y deja registro por 2 años.
  - Concilia solo el pago que avisa Payku: la deuda baja y sale el comprobante.
  - Reparte cada ingreso en sobres por porcentaje (pagos, retiro, reserva, inversión) y avisa si uno no alcanza.
  - Responde al dueño "¿cómo va el negocio?" solo con cifras de la base: cuánto hay, cuánto es suyo, quién debe y quién se está yendo.
  - Lo que mueve plata espera la aprobación del dueño.
- **Con qué sistema real se conecta**:
  - Payku en sandbox: link de pago y aviso de pago.
  - La gestión real (HiGestio), con boleta en modo simulado del SII.
  - WhatsApp con número de prueba.
  - Claude con los tokens de Velum.
- **Track(s) y premios a los que apunta**: Fintech y Dinero.
- **El momento "wow"**: un jurado paga el fiado desde su celular y, sin que nadie toque nada, la deuda queda en cero, la caja sube y los sobres se reparten en pantalla. Después el dueño pregunta por WhatsApp cómo va el negocio y la respuesta trae esas mismas cifras.

## Piezas (módulos) y dueños
Diagrama completo: `docs/arquitectura/sistema-v4.excalidraw` (también en el Excalidraw del equipo).

| Módulo | Qué hace | Dueño | Depende de |
|---|---|---|---|
| `gestion` | Ventas, boleta y factura (SII simulado), caja, fiado con tope, stock, compras, reportes. HiGestio reciclado | Danilo | — |
| `fidelizacion` | Tarjeta de sellos, costumbres de cada cliente, ofertas y panel del dueño. LoyalGrowth reciclado | Danilo | `gestion` (le manda las ventas; falta conectarlo) |
| `plata` (por crear) | Cobranza por WhatsApp, link y aviso de Payku, conciliación, sobres por % | por asignar | `gestion` (API y eventos) |
| `agente` (por crear, desde `kit/agente-produccion`) | El agente del dueño por WhatsApp, con guardarraíles y bitácora visible | por asignar | `gestion`, `fidelizacion`, `plata` |
| interfaz del demo | Pantalla del demo: deuda, caja, sobres y el trace del agente | por asignar | todos |

Lo que une las partes (trabajo nuevo):
- una sola ficha por cliente: RUT, teléfono, fiado y tarjeta de sellos;
- una sola entrada;
- una venta que emite la boleta, carga el sello y entra a la caja;
- un registro de mensajes por cliente, donde cobros y ofertas se cuentan juntos;
- un solo agente.

## Fuera de alcance
- Escribir de nuevo lo que ya hace la gestión o la fidelización (D-009). El login es el de la gestión.
- Bancos reales: Finanzas Abiertas (CMF) parte en julio de 2027. Fintoc tiene modo de prueba, pero va al pitch.
- Pagos automáticos a proveedores: el sistema los propone y el dueño aprueba. Va al pitch.
- Envío real al SII: en la demo va simulado.
- Wallets de Apple y Google: la tarjeta de sellos va por link.
- WhatsApp Business real: se usa un número de prueba.
- Otros países: solo se cuenta en el pitch, como "otro país = otro adaptador fiscal".

## Datos para el pitch (corregidos por Fable 5.2)
- Precio: plan único de $30 a 50 mil al mes, contra 1,5 a 3 UF (~$60 a 145 mil) de Defontana o Nubox.
- Costos por uso:
  - boleta electrónica con LibreDTE: ~$15 + IVA por documento;
  - WhatsApp: cobra por mensaje desde octubre de 2026 (~USD 0,02);
  - Payku cobra comisión por pago.
- Ley de datos: la 21.719 quedó aplazada al 15-10-2027 por la 21.855; hoy rige la 19.628. Teléfono y deuda son datos personales: no se le cuentan a nadie más que al deudor.
- "Paynex" de las notas es Payku. Corfo y los bancos son canales por explorar, no alianzas.
- Riesgo de la mesa: que parezca "HiGestio con otro nombre". Por eso se declara lo reciclado en el README y se muestra en vivo lo nuevo, que es la plata.
