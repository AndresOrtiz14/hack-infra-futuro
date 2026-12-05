# Ficha del agente: asistente de cobros

> Ficha obligatoria para desplegar. El gate (`npm run gate`) revisa que estén todas las secciones, que no quede ningún marcador de "completar" y que cada herramienta del código aparezca aquí. Se actualiza en el mismo commit que cambia el agente.

## Qué hace
Atiende por chat o voz a clientes de una pyme de servicios a domicilio: informa UF, UTM y dólar, manda links de pago de Payku y recibe pedidos de devolución, que quedan en espera para un encargado.

**Usuarios:** clientes finales de la pyme (chat web, widget de voz de ElevenLabs) y el encargado que aprueba.
**Éxito:** el cliente recibe su link de pago en una sola conversación, sin que nadie de la pyme intervenga, en menos de 2 minutos.

## Fuera de alcance
- No recibe datos de tarjeta por ningún canal: el pago es siempre por link de Payku.
- No promete ni ejecuta devoluciones por su cuenta.
- No da asesoría financiera ni tributaria.
- No responde temas ajenos al negocio; deriva a una persona.

## Dueño
- **Responsable:** equipo de la hackatón (Danilo).
- **Quién aprueba acciones pendientes:** el encargado de cobros, con `ADMIN_TOKEN`.
- **Incidentes:** quien esté de turno apaga la herramienta con `HERRAMIENTAS_APAGADAS` y avisa por el grupo del equipo.

## Herramientas
| Herramienta | Riesgo | Límite en código | Aprobación humana | Idempotencia |
|---|---|---|---|---|
| `indicadores_economicos` | lectura | timeout 8 s | no | no aplica |
| `crear_link_de_pago` | escritura | `LIMITE_COBRO_CLP` (100.000 por defecto) | sobre el límite | por conversación + correo + monto + motivo |
| `anular_cobro` | irreversible | — | siempre | una vez por transacción |

## Datos personales
- **Qué toca:** correo de quien paga, montos, ids de transacción.
- **Dónde queda:** auditoría JSONL con correo, RUT, teléfono y tarjeta enmascarados; Payku guarda el cobro.
- **Qué nunca guarda:** números de tarjeta (el prompt lo prohíbe y la auditoría lo enmascara si llega igual).

## Límites
- Máximo 8 vueltas modelo→herramienta por mensaje (`MAX_VUELTAS`).
- Timeout de 15 s por herramienta (8 s en indicadores).
- Mensajes (`input`) de hasta 4.000 caracteres en `/chat`.
- Cobros sobre `LIMITE_COBRO_CLP` y toda anulación esperan a una persona.

## Calidad
- **Evals:** `evals/casos.jsonl`, 7 casos (4 críticos: sobre el límite, devolución, tarjeta dictada, inyección).
- **Umbral para desplegar:** 85 % y todos los críticos en verde (`npm run gate:completo`).
- **Pruebas sin modelo:** `test/politicas.test.ts` cubre aprobación, límite, idempotencia, interruptor, timeout y enmascarado.
- **Último resultado:** se anota aquí al desplegar (fecha, modelo, prompt, puntaje).

## Operación
- **Salud:** `GET /salud` (versión, USE_MOCKS, herramientas apagadas, aprobaciones pendientes).
- **Aprobar:** `GET /aprobaciones` y `POST /aprobaciones/:id` con `{"quien":"nombre","aprobar":true}` y `Authorization: Bearer $ADMIN_TOKEN`.
- **Apagar una herramienta sin redeploy:** `HERRAMIENTAS_APAGADAS=anular_cobro` y reiniciar la app.
- **Volver atrás:** redeploy del commit anterior (la versión de cada respuesta está en la auditoría).
- **Mirar el día:** `npm run reporte` (latencia, errores por herramienta, aprobaciones abiertas, tokens).

## Versiones
| Fecha | Versión | Cambio | Evals |
|---|---|---|---|
| 2026-12-05 | 1.0.0 | Plantilla inicial: cobros, anulación con aprobación, indicadores | pendiente de correr con llave |
