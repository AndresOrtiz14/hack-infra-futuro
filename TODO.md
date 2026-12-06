# TODO

Una línea por tarea, con dueño y módulo. Se mueve al terminar. Sincronización de 5 minutos cada 2 a 3 horas.
Roles (detalle en `CLAUDE.md`): **Martín** comercial y pitch · **Andrés** apoyo comercial y comodín · **Marco** modelo de riesgo · **Danilo** full stack.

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
- [ ] [Marco · riesgo] puntaje por área con lo que falta: pasos 1 a 9 en código con mocks (obtención, compuertas, variables, scorecards, T1–T13, primera calificación, base de faltantes ordenada, `aplicar_respuestas` con rechazo justificado, segunda calificación y filtro); v0.3.0 suma variables de analista (EBITDA, DPO, DSCR con cuotas vigentes y estresado, deuda/EBITDA, PTVG), referencias CMF B-1, pérdida esperada y 5 C; v0.4.0 suma variables como distribución (P(DSCR < 1) por Monte Carlo por bloques, estrés con probabilidad, punto de equilibrio en ventas, CV robusto, T5 con 1,4826·MAD, T1 con probabilidad); v0.5.0 corrige la consistencia (topes: no hay verde ni tramo medio si no cubre la cuota o no se puede verificar, y con ventas en caída no hay tramo bajo; esconder una fuente no sube la nota; meses sin historia no son ventas en 0) y pasan las 3 pruebas de criterio de Andrés (falta quitarles la marca expectedFailure); falta acordar el contrato con Danilo, calibrar umbrales y probar los clientes reales
- [ ] [Danilo] **NUEVO (dom 02:10, de Andrés): base de datos de requisitos de crédito pyme en `demo/fixtures/requisitos-credito/`** (24 financistas, checklist "¿estoy lista?" con reglas, 15 preguntas para la entrevista de voz, cómo conseguir cada documento; `seed.sql` para el Postgres 5434 y `tipos.ts`). Leer el `README.md` de la carpeta; investigación en `docs/financiamiento/requisitos-credito-pyme.md`
- [ ] [Marco] **NUEVO: áreas del puntaje alineadas a la CMF (B-1) con pesos sugeridos en `demo/fixtures/requisitos-credito/areas.json`**; suma "comportamiento de pago" como área de más peso
- [ ] [Danilo · gestion, fidelizacion] subir los dos módulos reciclados al proyecto `hackaton` de Dokploy
- [ ] [Andrés · interfaz] plantilla del flujo de botones y navegación de la pyme y del banco (pedido por Danilo), en `modules/web`; pendiente de validación de Danilo

## Pendiente
- [ ] [todos] auditar el flujo de inicio a fin (`docs/financiamiento/flujo-de-inicio-a-fin.md`) y cerrar sus 7 preguntas: entrevista para todas o solo con dudas, agente pagado, qué ve el banco, dónde viven los clientes de las fuentes, qué entrega el sistema de ventas, qué fuentes entran al guion y el filtro
- [ ] [Danilo + Marco] confirmar D-013 (entrevista de voz + informe por áreas) y decir qué cambia en lo que ya construyeron
- [ ] [Danilo · entrevista] agente de voz de ElevenLabs con las preguntas de un analista de crédito (panadería) que lee el flujo de caja y repregunta; grabar una entrevista buena de respaldo
- [ ] [Danilo · carteras] pasar el panel del banco a búsqueda de pymes que aceptaron compartir + ficha analizada (D-014)
- [ ] [Martín] lámina del modelo de negocio desde `docs/negocio/modelo.md`
Idea nueva (D-011). Lo del fiado (`plata`, cobranza, sobres) queda sin efecto.
- [ ] [Martín + Andrés] esqueleto del pitch en `docs/pitch/` con las cifras de `docs/problema-scoring.md`
- [ ] [Andrés] 3 a 5 entrevistas a pymes y 1 a 2 a financistas en el evento (`docs/validacion/`); publicar la evidencia en redes (requisito de entrega)
- [ ] [Marco + Danilo] confirmar el contrato de `riesgo` en `shared/CONTRATOS.md` y decidir D-001 para lo nuevo
- [ ] [Danilo · identidad] probar Croma con un RUT real de empresa (empresas, sanciones CMF, causas) y grabar respuestas en `demo/fixtures/`
- [ ] [Danilo · identidad] armar los datos ficticios del demo: Panadería Los Aromos SpA y su árbol de accionistas, con Inversiones Del Sur (12%) sancionada
- [ ] [Danilo · senales] leer transacciones, anulaciones, suscripciones y clientes de Payku sandbox y sacar las señales; grabar fixtures
- [ ] [Marco · riesgo] puntaje 0-1.000 con 3 razones y qué hacer para subirlo
- [ ] [Marco · fixtures] 24 pymes ficticias verificadas en "Alimentos · riesgo medio" (`demo/fixtures/pymes/`) y `resumirCartera` con riesgo y rentabilidad promedio
- [ ] [Danilo · carteras] panel con rubro, riesgo, rentabilidad promedio y tamaño (mínimo 10); ofertas a la cartera y revelado solo con doble consentimiento
- [ ] [Danilo · agente] partir desde `kit/agente-produccion` con las herramientas de los tres módulos; la decisión de prestar es siempre humana
- [ ] [Danilo · interfaz] pantalla de la pyme (consentimiento, accionistas, señales, alertas, puntaje, trace) y panel del financista (carteras y ofertas, sin RUT ni nombres)
- [ ] [Danilo · docs] rehacer `docs/arquitectura/` para la idea nueva
- [ ] [Martín] anotar en `docs/evento.md` la rúbrica, la URL y los modelos de Velum, y el hotspot de respaldo

## Hecho
- [x] [Andrés · negocio] modelo de negocio en `docs/negocio/modelo.md` y D-014 (deja sin efecto D-012)
- [x] [Martín · pitch] análisis de competencia en `docs/pitch/competencia.md`
- [x] [Martín · docs] roles y dueños por carpeta en `CLAUDE.md`; borrador del contrato de `riesgo` en `shared/CONTRATOS.md`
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
