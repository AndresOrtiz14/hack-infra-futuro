# TODO

Una línea por tarea, con dueño y módulo. Se mueve al terminar. Sincronización de 5 minutos cada 2 a 3 horas.
Roles: **P1** producto y pitch · **P2** núcleo del agente · **P3** sistemas reales · **P4** interfaz y demo.

## Esta noche
- [ ] [todos] clonar, crear `CLAUDE.local.md` y abrir Claude Code en el repo (se sincroniza solo)
- [ ] [todos] decidir el stack (D-001) y completar la sección Stack de `CLAUDE.md`
- [ ] [P2] esqueleto de la app desplegado con un "hola mundo"
- [ ] [P3] probar una llamada real a cada API (Croma, Firecrawl, ElevenLabs, LLM) y activar créditos
- [ ] [P4] pantalla base: input, respuesta y panel de trace vacío
- [ ] [P1] 2 o 3 ideas candidatas por track en `docs/idea.md`
- [ ] [todos] revisar y mezclar el PR del kit (rama `kit-preparacion`) antes de las 17:30
- [ ] [P3] `npm install` en `kit/mcp-estado-chile` para activar el MCP `datos-publicos-chile`
- [ ] [P1] en la apertura: ¿se puede traer plantilla (`kit/`)? ¿Flyra tiene track? Anotarlo en `docs/evento.md`

## En curso
- [ ] [Danilo · gestion, fidelizacion] subir los dos módulos reciclados al proyecto `hackaton` de Dokploy

## Pendiente
Idea nueva (D-011). Lo del fiado (`plata`, cobranza, sobres) queda sin efecto.
- [ ] [equipo] asignar dueños de `identidad`, `senales`, `riesgo`, `carteras`, `agente` e interfaz, y decidir D-001 para lo nuevo
- [ ] [? · identidad] probar Croma con un RUT real de empresa (empresas, sanciones CMF, causas) y grabar respuestas en `demo/fixtures/`
- [ ] [? · identidad] armar los datos ficticios del demo: Panadería Los Aromos SpA y su árbol de accionistas, con Inversiones Del Sur (12%) sancionada
- [ ] [? · senales] leer transacciones, anulaciones, suscripciones y clientes de Payku sandbox y sacar las señales; grabar fixtures
- [ ] [? · riesgo] puntaje 0-1.000 con 3 razones y qué hacer para subirlo
- [ ] [? · carteras] 24 pymes ficticias verificadas en "Alimentos · riesgo medio"; panel con rubro, riesgo, rentabilidad promedio y tamaño (mínimo 10); ofertas a la cartera y revelado solo con doble consentimiento
- [ ] [? · agente] partir desde `kit/agente-produccion` con las herramientas de los tres módulos; la decisión de prestar es siempre humana
- [ ] [? · interfaz] pantalla de la pyme (consentimiento, accionistas, señales, alertas, puntaje, trace) y panel del financista (carteras y ofertas, sin RUT ni nombres)
- [ ] [? · docs] rehacer `docs/arquitectura/` para la idea nueva
- [ ] [P1] anotar en `docs/evento.md` la rúbrica, la URL y los modelos de Velum, y el hotspot de respaldo

## Hecho
- [x] [Kuro · docs] guion y casos ajustados a carteras anónimas para el financista (D-012)
- [x] [Kuro · docs] idea, guion y casos rehechos para KYC/KYB y puntaje (D-011 aceptada)
- [x] [Kuro · docs] problema, validación con cifras y notas de la mentoría de Payku en `docs/problema-scoring.md`
- [x] [Danilo · gestion] HiGestio copiado y andando en local: venta en el POS y 36/36 pruebas de emisión de boletas en modo simulado
- [x] [Danilo · fidelizacion] LoyalGrowth copiado y andando en local: una venta suma un sello, repetida no suma, anulada lo devuelve
- [x] [Danilo · docs] diagrama del sistema completo en `docs/arquitectura/` y en el Excalidraw del equipo
- [x] [Danilo · docs] idea, guion del demo, casos y evento al día con el track Fintech y el sistema centralizado
- [x] [Danilo] kit de preparación: skills, referencias, MCP de datos públicos, núcleo de agente con estándar de producción y check del demo automatizado

## Fuera de alcance (no hacer)
- login, multiusuario o panel de admin nuevos: se usan los de la gestión (D-009)
- cualquier cosa que no salga en `docs/demo-guion.md`
