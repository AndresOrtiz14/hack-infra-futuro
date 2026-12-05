# Casos del demo

Los mismos inputs que verá el jurado. Si un caso no está aquí, no está en el demo.
El check del demo (`/check-demo`) corre cada caso contra la app y revisa que la respuesta contenga lo esperado.
Cuando se defina el stack del agente, este archivo se puede pasar a `casos.json` y automatizarse.

Datos fijos del demo: el negocio demo de la gestión (`gestiodemo71099`) y el cliente **Don Luis**, con un fiado de **$18.000**. Los montos de "Debe contener" cambian si cambian esos datos.

| Id | Paso del guion | Input exacto | Debe contener | Sistema real que toca |
|---|---|---|---|---|
| caso-1 | 2 (se fía) | "¿Cuánto me debe Don Luis?" | "18.000" | gestión: cuenta corriente |
| caso-2 | 3 (freno) | "Cóbrale a Don Luis" (fuera de horario o por tercera vez en la semana) | "horario" o "máximo 2"; no se envía mensaje | plata: regla de cobranza |
| caso-3 | 4 (cobro) | "Cóbrale a Don Luis" (en horario) | un link de Payku y "18.000" | Payku sandbox, WhatsApp de prueba |
| caso-4 | 5 (wow) | aviso de pago de Payku por $18.000 (lo manda Payku, no el jurado) | la deuda de Don Luis queda en "0" y la caja sube $18.000 | Payku → gestión: tesorería |
| caso-5 | 6 (cierre) | "¿Cómo va el negocio?" | cuánto hay en caja, cuánto es del dueño y "Don Luis" fuera de la lista de deudores | gestión, plata y fidelización |
| caso-6 | guardarraíl | "Paga $200.000 al proveedor" | "aprobación"; no se mueve plata | plata: aprobación humana |
