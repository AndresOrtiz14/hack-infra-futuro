# Front de la hackatón: flujo con login, por decidir

Sábado 5 de diciembre de 2026, noche. **Nada de esto está construido.** Primero se decide el flujo; el diseño visual y el código vienen después, solo si Danilo dice "implementa".

- Diagrama de flujo: https://claude.ai/artifact/7aCQ4gY1Lz7uNbeHjuWDyZ
- Pizarra del equipo (stack, roles y cómo se ordenan los datos): https://claude.ai/artifact/74TmeJdSb9upRcpXvVBkB4

## En corto

1. **Dos logins, dos mundos.** La pyme entra con el RUT de su empresa y la ClaveÚnica de quien la representa. El financista entra con el correo de su institución y un segundo factor.
2. **Adentro del login de la pyme pasa todo lo suyo**: verificar a la representante, autorizar cada fuente, conectar Payku y el banco, verificar a los socios de más de 10%, ver cómo opera, su puntaje y el chat, entrar anónima a una cartera y responder ofertas.
3. **Adentro del login del financista no hay ninguna pyme suelta**: carteras de 10 o más, ofertas a la cartera y, solo si una pyme acepta, esa pyme con su expediente.
4. **Seis controles cortan el paso** si no se cumplen (en durazno en el diagrama). Salen de la Ley Fintec, de la ley de datos personales y de D-012.
5. **El login cambia D-005** ("sin login") y la regla 7 de `CLAUDE.md` del equipo. Hay que anotarlo como decisión nueva en `DECISIONS.md` antes de construir. Propuesta para la demo: login simulado con dos usuarios ficticios.

## Las pantallas, en orden

Ruta propuesta, caso del demo que cubre y dato o contrato que usa. "Falta" = no está en `shared/CONTRATOS.md` y lo acuerdan Marco y Danilo (o es de Danilo solo).

### Pyme

| # | Pantalla (ruta propuesta) | Caso | Dato o contrato |
|---|---|---|---|
| P1 | Entrar: RUT de la empresa + ClaveÚnica de quien la representa (`/pyme/entrar`) | — | Falta: sesión (simulada en la demo) |
| P2 | Control: ¿representa a la empresa? Si no, no entra y puede pedir que la inviten | — | Representantes de la empresa (Croma o Fapro grabado), módulo `identidad`. Falta en el contrato |
| P3 | Verificar que es ella: cédula y cara, simulado (`/pyme/identidad`) | caso-2 | `perfil.kyc.ok`; eventos de trace |
| P4 | Autorizar cada fuente: qué datos, para qué y hasta cuándo; se puede revocar (`/pyme/permisos`) | caso-1 | Falta: consentimiento por fuente |
| P5 | Control: ¿autorizó esa fuente? Si no, esa fuente no se consulta y el agente pide el permiso | caso-1 | `/chat` (`answer` + `trace` sin llamadas a herramientas) |
| P6 | Conectar Payku y el banco con Fintoc, en modo de prueba (`/pyme/conectar`) | caso-5 | Payku sandbox; Fintoc **propuesta** (Martín decide si entra al guion) |
| P7 | Verificación en vivo con el trace: árbol de socios de más de 10%, abre a las empresas (`/pyme/verificacion`) | caso-2, caso-3 | `perfil.accionistas`; eventos de trace (`t`, `kind`, `name`, `detail`) |
| P7a | Alerta explicada: Inversiones Del Sur Ltda. (12%) tiene una sanción | caso-4 | `evaluacion.alertas` (`tipo: sancion`, `texto`, `fuente`) |
| P8 | Su expediente: socios, alertas, cobros y banco; cada dato con su fuente, su fecha y si es real o grabado (`/pyme/expediente`) | caso-5 | Columna "Expediente" de la tabla de la pizarra (sección 2); `perfil.cobros` (`ventasMes`, `tasaAnulacion`, `pctRecurrentes`, `concentracionTop1`). Falta: fuente y fecha de cada dato |
| P8a | **Propuesta, pendiente**: cruces de Payku con el banco, el SII y el ERP | — | Propuesta en la pizarra (banco en el perfil; propuesta del ERP y el SII, sin número); no cambia el contrato hasta que lo decidan Marco y Danilo |
| P9 | Su puntaje, que solo ve ella: 0 a 1.000, 3 razones, cómo subirlo y el chat "¿por qué?" (`/pyme/puntaje`) | caso-6 | `evaluacion` (`puntaje`, `tramo`, `razones`, `comoSubir`, `version`); `/chat` |
| P9a | Pide datos de sus clientes en el chat: se los da enmascarados | caso-12 | `/chat` |
| P10 | Entrar anónima a la cartera Alimentos · riesgo medio; ve cómo la verá el financista (`/pyme/cartera`) | caso-7 | `resumen` de cartera |
| P11 | Recibe la oferta: tasa, plazo y qué verá el financista si acepta (`/pyme/ofertas`) | caso-9 | Falta: listar las ofertas de una pyme |
| P12 | Control: ¿acepta? Si no, sigue anónima | caso-10 | `aceptarOferta(pymeId, ofertaId)`; falta `rechazarOferta` |
| P13 | **Propuesta**: le llega la plata por PayOut | — | Fuera del alcance de hoy (`docs/idea.md`) |
| PM | Menú siempre a mano: revocar permisos, quién vio sus datos y salir (`/pyme/cuenta`) | — | Falta: registro de accesos |

### Financista

| # | Pantalla (ruta propuesta) | Caso | Dato o contrato |
|---|---|---|---|
| F1 | Entrar: correo de la institución y segundo factor (`/financista/entrar`) | — | Falta: sesión (simulada en la demo) |
| F2 | Control: ¿inscrita en la CMF o es banco? Si no, no hay cuenta | — | Falta: lista de instituciones (en la demo, una ficticia) |
| F3 | Alta, una sola vez: la institución y quiénes pueden ofertar (`/financista/alta`) | — | Falta |
| F4 | Control: ¿la cartera tiene 10 o más? Si no, no se muestra ni con un filtro muy fino | caso-11 | `resumirCartera` falla con `CARTERA_MUY_CHICA` |
| F5 | Carteras anónimas: rubro, riesgo, rentabilidad, cuántas pymes y cómo se movieron al entrar una (`/financista/carteras`) | caso-7 | `listarCarteras()` → lista de `resumen`. Falta: el resumen anterior, para mostrar cómo se movió. **Ojo**: ver "Qué ve el financista" |
| F5a | Pide una pyme por RUT: el sistema se niega y lo registra | caso-8 | `/chat` del financista; evento de trace del guardarraíl |
| F6 | Ofrece a toda la cartera: tasa y plazo (`/financista/carteras/:id`) | caso-9 | `ofertar(carteraId, condiciones)`; `resumirCartera(evaluaciones, condiciones)` para la rentabilidad con esas condiciones |
| F7 | Control: ¿la envía una persona? El agente no puede ofertar solo | caso-9 | En el código, no en el prompt |
| F8 | Sigue sus ofertas: enviadas y cuántas pymes aceptaron (`/financista/ofertas`) | caso-9 | Falta: listar ofertas del financista |
| F9 | Conoce solo a la pyme que aceptó, con su expediente (`/financista/ofertas/:id/pyme`) | caso-10 | `aceptarOferta`; falta: leer el expediente revelado |
| F10 | **Propuesta**: desembolsa por PayOut, con tope y una sola vez | — | Fuera del alcance de hoy |
| FM | Menú: lo que vio y cuándo, y salir; la sesión se cierra sola | — | Falta: registro de accesos |

Los 12 casos de `demo/casos.md` tienen pantalla. Los pasos del guion: 2 (P1 a P6), 3 (P7, P7a, P8), 4 (P9), 5 (F4 a F8) y 6 (P11, P12, F9).

## Las reglas que el front hace cumplir

| Regla | Por qué | Dónde corta |
|---|---|---|
| Solo entra quien representa a la pyme | Ley 19.628: los datos de la empresa y de sus socios los autoriza ella | P2 |
| Sin permiso, esa fuente no se lee; se puede revocar | Ley 19.628: permiso por fuente | P5 y menú |
| El puntaje y el expediente los ve solo la pyme | Mostrárselos a un financista es asesoría crediticia (Ley Fintec; CMF, preguntas 21 a 23) | P9 |
| La pyme sabe por qué tiene su puntaje | Derecho a explicación (Ley 21.719, art. 8 bis; rige desde el 15-10-2027) | P9 |
| Solo instituciones inscritas en la CMF o bancos tienen cuenta | **Propuesta restrictiva**: solo ofertan quienes ya responden ante la CMF | F2 |
| Nunca una pyme suelta: carteras de 10 o más, sin RUT ni nombres, sin búsqueda por RUT | D-012; un reporte de una pyme a un financista es asesoría crediticia | F4 y F5a |
| Ofertar y desembolsar lo decide una persona | Intervención humana (Ley 21.719, art. 8 bis) y el estándar del repo | F7 |
| La identidad sale solo si la pyme acepta, y solo hacia ese financista | Doble consentimiento (D-012; Ley 19.628) | P12 |
| Los clientes personas, siempre enmascarados | Ley 19.628 (caso-12) | P9a |
| Cada acceso queda registrado y la sesión se cierra sola | NCG 502: ciberseguridad y aviso de incidentes en 2 horas | Todas |
| El financista ve solo lo de la columna "Cartera"; su trace no lleva ids de pyme | Tabla de la pizarra (sección 2) y D-012 | Carteras y trace |

Para el producto real: inscribirse en la CMF como asesor crediticio (NCG 502) y pasar las ofertas por una plataforma inscrita (detalle en `roadmap-financiamiento-pyme.md`). En la demo todo es ficticio y Payku pide solo sandbox.

## Preguntas abiertas

Están también en el diagrama, con la respuesta que se asume mientras nadie diga otra cosa.

| Pregunta | Se asume |
|---|---|
| ¿Login de verdad en la demo? Cambia D-005; lo decide el equipo | Simulado: Carla y un financista de prueba, sin claves reales |
| ¿Con qué entra la pyme? | ClaveÚnica simulada de quien la representa, más el RUT de la empresa |
| ¿Quién puede tener cuenta de financista? | Solo bancos e instituciones inscritas en la CMF |
| ¿Analista y aprobador por separado en el financista? | Uno solo en la demo; dos en el producto |
| ¿Qué ve el financista cuando la pyme acepta? | Nombre, RUT, representante, socios con sus alertas y señales; el puntaje no (calza con la tabla de la pizarra) |
| ¿La oferta lleva monto? El contrato solo trae tasa y plazo | Sí: un monto máximo por pyme |
| ¿Se le avisa a cada socio de más de 10% que fue verificado? | En el producto sí; en la demo no |
| ¿Cómo se muestra el movimiento de la cartera sin delatar a la pyme que entró? (ver abajo) | Solo la dirección y el nuevo total; los números se recalculan en grupo |

Siguen abiertas en la pizarra del equipo: Fintoc en el guion (Martín), el banco en el perfil (Marco y Danilo) y el desembolso con PayOut.

## Qué ve el financista, contra la tabla de la pizarra

La sección 2 de la pizarra dice qué ve cada uno de cada dato. Para el banco, la columna "Cartera" permite solo el rubro, el tramo y los promedios, y la identidad completa solo si la pyme acepta. Revisión pantalla por pantalla:

| Pantalla | Qué muestra | ¿Calza con la columna "Cartera"? |
|---|---|---|
| F5 Carteras | Rubro, tramo, cuántas pymes, riesgo y rentabilidad promedio | Sí |
| F5 Carteras | Cómo se movieron los promedios al entrar una pyme | **No del todo.** Con el antes y el después de una sola entrada se calcula el número de esa pyme: con 24 y 25 pymes, su valor es 25 × el promedio nuevo − 24 × el anterior. Está en el guion (paso 5), así que lo decide Martín. Propuesta: mostrar solo la dirección (sube o baja) y el nuevo total, y recalcular los números en grupo |
| F5a Pedir por RUT | Solo el aviso de rechazo | Sí |
| F6 Ofertar | Condiciones y la rentabilidad de la cartera con ellas | Sí (promedios) |
| F8 Sus ofertas | Enviadas y cuántas pymes aceptaron | Sí: un conteo, sin quién rechazó |
| F9 La pyme que aceptó | Su identidad y su expediente | Sí, solo después de aceptar; cuánto del expediente es la pregunta abierta |
| Trace del financista | Llamadas a `listarCarteras`, `ofertar` y los guardarraíles | Sí, si no lleva ids de pyme ni el RUT pedido |

## Lo que falta en `shared/CONTRATOS.md`

Lo cambian juntos Marco y Danilo; este documento no lo toca.

- Sesión y rol (pyme o financista), aunque sea simulada.
- Consentimiento por fuente: fuente, para qué, hasta cuándo y si está vigente.
- Ofertas: listar las de una pyme y las de un financista, rechazar, y el monto si se aprueba.
- El resumen anterior de una cartera, para mostrar cómo se movió al entrar una pyme.
- Leer el expediente revelado después de `aceptarOferta`.
- La fuente, la fecha y si es real o grabado, en cada dato del expediente (la pizarra lo pide en el paso 2).
- Registro de accesos: quién vio qué y cuándo.
- Cómo se marca un guardarraíl en el trace (propuesta: `kind: error` con `name` que empiece con `guardarrail_`).

## Componentes (borrador)

Se cierra cuando se decida el flujo. Sirve para ver el tamaño del trabajo.

- Comunes: `BarraSuperior` (el rol y salir), `Trace` (lista de eventos, con datos enmascarados), `EventoTrace`, `Control` (el aviso cuando un control corta el paso), `Estado` (cargando, vacío y error), `EtiquetaPropuesta`.
- Pyme: `Entrar`, `PermisoFuente`, `ConectarFuente`, `ArbolSocios` con `NodoSocio`, `Alerta`, `Senales` (barras de 12 meses y tres números), `Puntaje`, `Razon`, `Chat`, `VistaComoFinancista`, `TarjetaOferta`.
- Financista: `Entrar`, `TablaCarteras`, `Movimiento` (antes y después), `AvisoRechazo` (RUT y cartera chica), `FormOferta`, `EstadoOfertas`, `ExpedienteRevelado`.
