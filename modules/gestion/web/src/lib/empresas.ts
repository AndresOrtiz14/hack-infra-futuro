import { PROVEEDOR } from './textos-legales'
import { CORREO_DE_SOPORTE } from './soporte'

/**
 * LO QUE DICE LA PÁGINA PARA EMPRESAS (`/empresas`), en un solo lugar.
 *
 * Nació el 16-10-2026 para el registro de proveedores tecnológicos de EFE, que
 * pide el enlace a un brochure, y sirve para cualquier área de compras que
 * quiera saber quién es Gestio SpA. Danilo eligió la forma "P3 · en grilla
 * pareja" en el lienzo de mockups, y después pidió sacar el equipo y la
 * tecnología.
 *
 * Va en tercera persona ("Gestio SpA desarrolla"): es para una empresa, no
 * para el dueño de un local, y así no hay que elegir entre tú y usted.
 *
 * TODO lo que se afirma acá tiene que ser cierto hoy. Por eso no se nombra la
 * factura: la boleta está certificada ante el SII y la factura todavía no se
 * puede emitir. Un test lo vigila.
 */

/** El representante legal, que es también quien atiende a las empresas. */
export const RESPONSABLE_DE_EMPRESAS = 'Danilo Palavecino'

/** El correo para pedir una reunión, con el asunto ya puesto. */
export const ENLACE_PARA_REUNION = `mailto:${CORREO_DE_SOPORTE}?subject=${encodeURIComponent(
  'Reunión con Gestio SpA',
)}`

export const TITULAR_DE_EMPRESAS = 'Software, integración tributaria y sistemas de gestión para organizaciones.'

export const BAJADA_DE_EMPRESAS =
  'Gestio SpA diseña, desarrolla y opera soluciones de software con conexión directa al Servicio de Impuestos Internos. Somos el equipo detrás de HiGestio, un sistema de gestión en producción para empresas chilenas.'

/** La franja bajo el titular: cuatro cosas que se pueden comprobar. */
export const HITOS_DE_EMPRESAS = [
  { titulo: 'Boleta electrónica', detalle: 'certificada ante el SII' },
  { titulo: 'Integración tributaria', detalle: 'con código propio' },
  { titulo: 'Prospecta+ 2026', detalle: 'IncubaUdeC' },
  { titulo: 'Equipo', detalle: 'Región del Biobío' },
] as const

export const LA_EMPRESA = [
  'Gestio SpA nace en 2026 en la Región del Biobío con un objetivo concreto: que la gestión de una empresa y su relación con el SII ocurran en un solo sistema, sin planillas ni papeles al lado.',
  'Construimos HiGestio desde cero, incluida la conexión directa con el SII, y hoy lo operamos para empresas que emiten sus documentos con él todos los días. Esa misma base técnica la ponemos al servicio de proyectos a medida.',
] as const

/** La ficha que pide un registro de proveedores, impresa como boleta. */
export const FICHA_DE_LA_EMPRESA = [
  { dato: 'Giro', valor: 'Consultoría informática' },
  { dato: 'Actividades SII', valor: '620200 · 620900' },
  { dato: 'Inicio de actividades', valor: 'julio de 2026' },
  { dato: 'Domicilio', valor: PROVEEDOR.domicilio },
  { dato: 'Representante legal', valor: RESPONSABLE_DE_EMPRESAS },
] as const

export interface ServicioDeEmpresas {
  titulo: string
  bajada: string
  incluye: readonly string[]
}

export const SERVICIOS_DE_EMPRESAS: readonly ServicioDeEmpresas[] = [
  {
    titulo: 'Sistemas de gestión (ERP)',
    bajada:
      'Un sistema que reúne la operación diaria y el control administrativo, configurado según cómo trabaja cada organización.',
    incluye: [
      'Ventas y punto de venta',
      'Inventario por local con alertas de reposición',
      'Caja con apertura, arqueo y cierre por turno',
      'Compras y cuentas por pagar',
      'Cuentas por cobrar a clientes',
      'Reportes de margen y libros para contabilidad',
      'Usuarios, roles y autorización con clave de supervisor',
      'Varias empresas y varios locales',
    ],
  },
  {
    titulo: 'Emisión electrónica e integración con el SII',
    bajada: 'La emisión tributaria resuelta con código propio, sin intermediarios ni cobro por documento.',
    incluye: [
      'Documentos tributarios en el formato oficial del SII',
      'Firma electrónica (XMLDSig) y timbre electrónico',
      'Administración de folios con solicitud automática',
      'Envío al SII y consulta de estado',
      'Reporte de consumo de folios',
      'Integración con sistemas de venta existentes',
    ],
  },
  {
    titulo: 'Desarrollo de software a medida',
    bajada:
      'Aplicaciones web e integraciones construidas con las mismas prácticas con que operamos nuestro propio producto.',
    incluye: [
      'Aplicaciones web para computador, tablet y celular',
      'APIs REST documentadas (OpenAPI)',
      'Integración con pagos en línea y correo transaccional',
      'Migración de datos desde sistemas anteriores',
      'Automatización de procesos administrativos',
      'Pruebas automáticas e integración continua',
    ],
  },
  {
    titulo: 'Experiencia de usuario',
    bajada: 'Interfaces pensadas para el personal que las usa todo el día, no solo para quien las compra.',
    incluye: [
      'Diseño de interfaces para personal operativo',
      'Pruebas con usuarios de distintas edades',
      'Analítica de uso para detectar dónde se traban',
      'Tutoriales integrados y videos de capacitación',
    ],
  },
]

/** Controles que corren hoy en producción. Ninguno es una promesa. */
export const SEGURIDAD_DE_EMPRESAS = [
  { dato: 'Contraseñas', valor: 'cifradas (bcrypt)' },
  { dato: 'Sesiones', valor: 'token firmado con vencimiento' },
  { dato: 'Accesos repetidos', valor: 'límite de intentos' },
  { dato: 'Datos por empresa', valor: 'aislados' },
  { dato: 'Respaldo', valor: 'diario, cifrado y separado' },
  { dato: 'Auditoría de seguridad', valor: 'octubre de 2026' },
  { dato: 'Cambios en zonas sensibles', valor: 'revisión obligatoria' },
  { dato: 'Pruebas de carga', valor: '100 solicitudes por segundo' },
] as const

export interface CasoDeEmpresas {
  titulo: string
  desafio: string
  solucion: string
  resultados: readonly { dato: string; valor: string }[]
}

export const CASOS_DE_EMPRESAS: readonly CasoDeEmpresas[] = [
  {
    titulo: 'Comercio minorista, Región del Biobío',
    desafio: 'Emitía sus boletas una por una en el sistema gratuito del SII, sin control de caja ni de inventario.',
    solucion: 'HiGestio con emisión directa al SII desde la venta, caja por turno y stock.',
    resultados: [
      { dato: 'Boletas electrónicas', valor: 'cerca de 50 al día' },
      { dato: 'En operación desde', valor: 'septiembre de 2026' },
    ],
  },
  {
    titulo: 'Botillería, migración de datos',
    desafio:
      'Su catálogo estaba en un sistema anterior (Eleventa, base Firebird) con productos repetidos y datos incompletos.',
    solucion: 'Limpieza por capas con scripts reutilizables y carga directa al nuevo sistema.',
    resultados: [
      { dato: 'Digitación manual', valor: 'ninguna' },
      { dato: 'Scripts', valor: 'reutilizables' },
    ],
  },
  {
    titulo: 'Certificación ante el SII',
    desafio: 'Emitir boleta electrónica sin depender de un proveedor externo ni pagar por documento.',
    solucion: 'Generador propio de documentos, firma electrónica y envío directo al SII.',
    resultados: [
      { dato: 'Set de pruebas', valor: '5 de 5 aceptadas, sin reparos' },
      { dato: 'Habilitación', valor: 'en dos días' },
    ],
  },
]

export const PASOS_DE_TRABAJO = [
  { titulo: 'Diagnóstico', detalle: 'Reunión y levantamiento de los procesos actuales. Sin costo.' },
  { titulo: 'Propuesta', detalle: 'Alcance, plazos, entregables y precio por escrito.' },
  { titulo: 'Desarrollo por etapas', detalle: 'Entregas cortas, cada una funcionando y revisada en conjunto.' },
  { titulo: 'Puesta en marcha', detalle: 'Migración de datos, capacitación y acompañamiento en los primeros días.' },
  {
    titulo: 'Operación y soporte',
    detalle: 'Soporte directo con el equipo que construyó el sistema, y mejoras continuas.',
  },
] as const

export const PREGUNTAS_DE_EMPRESAS = [
  {
    pregunta: '¿Firman acuerdos de confidencialidad?',
    respuesta: 'Sí. Lo firmamos antes de revisar cualquier información de la organización.',
  },
  {
    pregunta: '¿Quién es dueño de los datos?',
    respuesta: 'La organización. Los puede descargar en cualquier momento, sin bloqueos ni cobros por salir.',
  },
  {
    pregunta: '¿Dónde quedan alojados?',
    respuesta: 'En la nube, con un respaldo diario cifrado guardado en una ubicación separada.',
  },
  {
    pregunta: '¿Se integra con los sistemas que ya usamos?',
    respuesta: 'Sí, por API o migrando los datos. Lo definimos en el diagnóstico.',
  },
  {
    pregunta: '¿Qué pasa si se termina el contrato?',
    respuesta: 'Los datos se entregan completos, en formatos estándar, para seguir con quien la organización elija.',
  },
  {
    pregunta: '¿Cómo es el soporte?',
    respuesta: 'Directo con el equipo de desarrollo, por correo y teléfono, sin mesas de ayuda intermedias.',
  },
] as const

export const CIERRE_DE_EMPRESAS = {
  titulo: 'Conversemos sobre el proyecto.',
  bajada:
    'Un sistema nuevo, una integración con el SII o una revisión de lo que ya existe. La primera reunión no tiene costo.',
} as const

/** Todo el texto de la página, para revisarlo de una vez en los tests. */
export function textosDeEmpresas(): string[] {
  return [
    TITULAR_DE_EMPRESAS,
    BAJADA_DE_EMPRESAS,
    ...HITOS_DE_EMPRESAS.flatMap((h) => [h.titulo, h.detalle]),
    ...LA_EMPRESA,
    ...FICHA_DE_LA_EMPRESA.flatMap((f) => [f.dato, f.valor]),
    ...SERVICIOS_DE_EMPRESAS.flatMap((s) => [s.titulo, s.bajada, ...s.incluye]),
    ...SEGURIDAD_DE_EMPRESAS.flatMap((s) => [s.dato, s.valor]),
    ...CASOS_DE_EMPRESAS.flatMap((c) => [c.titulo, c.desafio, c.solucion, ...c.resultados.flatMap((r) => [r.dato, r.valor])]),
    ...PASOS_DE_TRABAJO.flatMap((p) => [p.titulo, p.detalle]),
    ...PREGUNTAS_DE_EMPRESAS.flatMap((p) => [p.pregunta, p.respuesta]),
    CIERRE_DE_EMPRESAS.titulo,
    CIERRE_DE_EMPRESAS.bajada,
  ]
}
