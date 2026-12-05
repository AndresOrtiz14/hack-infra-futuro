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
- [ ] [equipo] confirmar o descartar el pivote D-011 (KYC/KYB y scoring, `docs/problema-scoring.md`); si se confirma, rehacer idea, guion y casos
- [ ] [? · plata] crear `modules/plata`: cobranza por WhatsApp, link de Payku, conciliación, sobres
- [ ] [? · gestion→fidelizacion] cada venta emitida en gestión se manda a `/v1/ventas` (sella sola)
- [ ] [? · fidelizacion] mandar el link de la tarjeta por WhatsApp en vez de correo
- [ ] [? · todos] una sola entrada y una sola ficha de cliente entre gestión y fidelización
- [ ] [? · web] cambiar la marca HiGestio y LoyalGrowth en las pantallas por la del proyecto
- [ ] [equipo] revisar D-008 y D-009 (D-009 deja sin efecto D-005 para la gestión) y decidir D-001 para lo nuevo
- [ ] [Danilo · gestion] dejar el negocio demo emitiendo boletas en modo simulado (Configuración → SII) y cargar a Don Luis con su fiado de $18.000
- [ ] [P1] anotar en `docs/evento.md` la rúbrica, la URL y los modelos de Velum, y el hotspot de respaldo
- [ ] [? · plata] grabar el aviso de pago de Payku en `demo/fixtures/` para `USE_MOCKS=1`

## Hecho
- [x] [Kuro · docs] problema, validación con cifras y notas de la mentoría de Payku en `docs/problema-scoring.md`
- [x] [Danilo · gestion] HiGestio copiado y andando en local: venta en el POS y 36/36 pruebas de emisión de boletas en modo simulado
- [x] [Danilo · fidelizacion] LoyalGrowth copiado y andando en local: una venta suma un sello, repetida no suma, anulada lo devuelve
- [x] [Danilo · docs] diagrama del sistema completo en `docs/arquitectura/` y en el Excalidraw del equipo
- [x] [Danilo · docs] idea, guion del demo, casos y evento al día con el track Fintech y el sistema centralizado
- [x] [Danilo] kit de preparación: skills, referencias, MCP de datos públicos, núcleo de agente con estándar de producción y check del demo automatizado

## Fuera de alcance (no hacer)
- login, multiusuario o panel de admin nuevos: se usan los de la gestión (D-009)
- cualquier cosa que no salga en `docs/demo-guion.md`
