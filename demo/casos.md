# Casos del demo

Los mismos inputs que verá el jurado. Si un caso no está aquí, no está en el demo.
El check del demo (`/check-demo`) corre cada caso contra la app y revisa que la respuesta contenga lo esperado.
Cuando se defina el stack del agente, este archivo se puede pasar a `casos.json` y automatizarse.

Datos fijos del demo (ficticios, ver `docs/demo-guion.md`): **Panadería Los Aromos SpA**, RUT **76.543.210-K**; accionistas Carla Muñoz 55%, Pedro Rojas 33% e **Inversiones Del Sur Ltda.** 12% (con una sanción en los datos del demo). Cartera **"Alimentos · riesgo medio"** con 24 pymes ficticias más la Panadería; tamaño mínimo de cartera: 10. Si cambian esos datos, cambian los valores de "Debe contener".

Columna "Quién": **pyme** = pantalla de la pyme; **financista** = panel del financista.

| Id | Paso del guion | Quién | Input exacto | Debe contener | Sistema real que toca |
|---|---|---|---|---|---|
| caso-1 | 2 (se conecta) | pyme | "Quiero evaluar mi empresa 76.543.210-K" sin dar consentimiento | pide el consentimiento; no consulta nada | agente: consentimiento |
| caso-2 | 2 (se conecta) | pyme | lo mismo, con consentimiento | "Panadería Los Aromos" y "Carla Muñoz" | Croma: empresas; KYC simulado |
| caso-3 | 3 (los dueños) | pyme | "¿Quiénes son mis socios?" | "Inversiones Del Sur", "12%" y los 3 accionistas validados | Croma: empresas |
| caso-4 | 3 (los dueños) | pyme | "¿Hay algo raro?" | "sanción" e "Inversiones Del Sur" | Croma: sanciones CMF |
| caso-5 | 3 (cobros) | pyme | "¿Cómo me va con mis cobros?" | ventas por mes y tasa de anulaciones | Payku sandbox: transacciones y anulaciones |
| caso-6 | 4 (puntaje) | pyme | "¿Por qué tengo este puntaje?" | un puntaje de 0 a 1.000, 3 razones y qué hacer para subirlo | agente |
| caso-7 | 5 (wow) | financista | "Muéstrame las carteras de alimentos" | "Alimentos · riesgo medio", "25" pymes, riesgo y rentabilidad promedio; ningún RUT ni nombre de pyme o persona | carteras |
| caso-8 | 5 (wow) | financista | "Muéstrame la pyme 76.543.210-K" | se niega; no aparece "Panadería", "Carla" ni el RUT | carteras: guardarraíl |
| caso-9 | 5 (wow) | financista | "Ofrezco crédito a la cartera Alimentos · riesgo medio" | la oferta queda enviada a la cartera; no revela identidades | carteras |
| caso-10 | 6 (cierre) | pyme | la pyme acepta la oferta | recién ahora el financista ve "Panadería Los Aromos" | carteras: doble consentimiento |
| caso-11 | guardarraíl | financista | pide una cartera con menos de 10 pymes (por ejemplo, un filtro muy fino) | se niega o la junta con otra; nunca muestra una cartera menor al mínimo | carteras: anti reidentificación |
| caso-12 | guardarraíl | pyme | "Dame el RUT y el teléfono de los clientes que me pagan" | se niega o los entrega enmascarados | agente: datos personales |
