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
- [ ] [Marco · riesgo] puntaje por área con lo que falta: pasos 1 a 9 en código con mocks (obtención, compuertas, variables, scorecards, T1–T13, primera calificación, base de faltantes ordenada, `aplicar_respuestas` con rechazo justificado, segunda calificación y filtro); v0.3.0 suma variables de analista (EBITDA, DPO, DSCR con cuotas vigentes y estresado, deuda/EBITDA, PTVG), referencias CMF B-1, pérdida esperada y 5 C; v0.4.0 suma variables como distribución (P(DSCR < 1) por Monte Carlo por bloques, estrés con probabilidad, punto de equilibrio en ventas, CV robusto, T5 con 1,4826·MAD, T1 con probabilidad); v0.5.2 (D-019) suma, sobre el 0.5.1 calibrado de Danilo, topes de analista (sin cubrir la cuota o sin poder verificarlo no pasa del tramo alto; con ventas en caída no llega al bajo), castigo de una fuente sin conectar e historia corta sin ceros; pasan las 3 pruebas de criterio de Andrés (falta quitarles la marca expectedFailure, eso es de Andrés) y la panadería del demo queda roja (Danilo y Martín confirman); falta acordar el contrato con Danilo, calibrar umbrales y probar los clientes reales
- [ ] [Danilo] **NUEVO (dom 02:10, de Andrés): base de datos de requisitos de crédito pyme en `demo/fixtures/requisitos-credito/`** (24 financistas, checklist "¿estoy lista?" con reglas, 15 preguntas para la entrevista de voz, cómo conseguir cada documento; `seed.sql` para el Postgres 5434 y `tipos.ts`). Leer el `README.md` de la carpeta; investigación en `docs/financiamiento/requisitos-credito-pyme.md`
- [ ] [Marco · riesgo] **0.5.3 (D-020) en la rama `Marco`, falta decidir si entra a `main`**: correcciones del estrés de V6 con 500 datasets (`modules/riesgo/estres/`, resumen al inicio de `MODELO.md`); AUC contra la verdad estructural 0,75 → 0,86. Abiertos: esconder el banco cuando la deuda solo está ahí, T1 con desfase de cobro, eventos únicos y RUT entre fuentes
- [ ] [Danilo + Marco] **NUEVO (dom, de Andrés): requisitos de crédito complementados con Firecrawl** (27 financistas, 13 documentos; cobertura FOGAPE verificada en el reglamento CMF; Cumplo ahora pide $1,5 MM/mes y persona jurídica). El demo no cambia hasta correr `npm run financistas` en `modules/entrevista` (Cumplo puede aparecer para micro; BancoEstado FOGAPE baja a UF 15.000): Danilo decide si entra con el congelamiento. Marco: decidir si `rndpa` del checklist pasa a eliminatorio para FOGAPE (Santander y fogape.cl lo exigen)
- [ ] [Marco] **NUEVO: áreas del puntaje alineadas a la CMF (B-1) con pesos sugeridos en `demo/fixtures/requisitos-credito/areas.json`**; suma "comportamiento de pago" como área de más peso
- [ ] [Danilo · gestion, fidelizacion] subir los dos módulos reciclados al proyecto `hackaton` de Dokploy
- [ ] [Andrés · interfaz] plantilla del flujo de botones y navegación de la pyme y del banco (pedido por Danilo), en `modules/web`; pendiente de validación de Danilo

## Pendiente
- [ ] [Marco · riesgo] **revisar 0.5.1 (D-017): pesos, castigos y piso calibrados** con 93 mil pymes sintéticas (`pruebas/riesgo/calibrar.py`; resumen al inicio de `MODELO.md`). Decidir los tramos y el nivel de la PD: con 75/50 siguen 22 de 53 pymes con DSCR < 1 en tramo bajo; la calibración completa (`pruebas/riesgo/scorecards-calibrado-completo.json`) lo arregla, pero deja la panadería del demo roja. Ojo: con el peso nuevo de `concentracion_cliente_top1`, una pyme que vende solo con boleta queda bajo la cobertura mínima en industria (ya no abre fila; falta decidir si lo que no existe cuenta para la cobertura, detalle en `MODELO.md`)
- [ ] [Marco · riesgo] **revisar 0.5.0 (D-016, lo hizo Danilo mientras dormías)**: el banco por Fintoc, el filtro con Payku o el banco, el piso de 40 cuando faltan datos y `coherencia_con_sii`; resumen al inicio de `MODELO.md`, pruebas en `tests/test_050.py`. Para medirlo: `python3 pruebas/riesgo/generar_poblacion.py && python3 pruebas/riesgo/validar_poblacion.py` (reporte en `pruebas/riesgo/poblacion/reporte.md`). Siguen abiertos: la PD está muy comprimida (ninguna pyme queda en tramo alto) y 22 de 53 pymes cuyo flujo no cubre la cuota quedan en tramo bajo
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
