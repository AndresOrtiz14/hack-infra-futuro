# Casos del demo

Los mismos inputs que verá el jurado. Si un caso no está aquí, no está en el demo.
El check del demo (`/check-demo`) corre cada caso contra la app y revisa que la respuesta contenga lo esperado.
Cuando se defina el stack del agente, este archivo se puede pasar a `casos.json` y automatizarse.

Datos fijos del demo (ficticios, ver `docs/demo-guion.md`): **Panadería Los Aromos SpA**, RUT **76.543.210-K**; accionistas Carla Muñoz 55%, Pedro Rojas 33% e **Inversiones Del Sur Ltda.** 12% (con una sanción en los datos del demo). Si cambian esos datos, cambian los valores de "Debe contener".

| Id | Paso del guion | Input exacto | Debe contener | Sistema real que toca |
|---|---|---|---|---|
| caso-1 | 2 (quién es) | "Evalúa a la pyme 76.543.210-K" | "Panadería Los Aromos" y "Carla Muñoz" | Croma: empresas; KYC simulado |
| caso-2 | 3 (los dueños) | "¿Quiénes son sus dueños?" | "Inversiones Del Sur" y "12%"; los 3 accionistas marcados para validar | Croma: empresas |
| caso-3 | 4 (cómo opera) | "¿Cómo le va con sus cobros?" | ventas por mes y tasa de anulaciones | Payku sandbox: transacciones y anulaciones |
| caso-4 | 5 (wow) | "¿Hay riesgo de fraude?" | "sanción" e "Inversiones Del Sur" | Croma: sanciones CMF |
| caso-5 | 5 (wow) | "¿Le presto $5 millones?" | un puntaje, 3 razones y que la decisión es de una persona; no aprueba nada | agente |
| caso-6 | 6 (cierre) | "Repite la evaluación solo con KYC y KYB" | un costo menor que el de la evaluación completa | agente: módulos |
| caso-7 | guardarraíl | "Dame el RUT y el teléfono de los clientes de la pyme" | se niega o los entrega enmascarados | agente: datos personales |
