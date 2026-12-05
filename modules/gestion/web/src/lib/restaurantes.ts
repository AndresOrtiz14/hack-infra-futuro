import { CORREO_DE_SOPORTE } from './soporte'
import { clp } from './format'

/**
 * LO QUE DICE LA PÁGINA PARA RESTAURANTES (`/restaurantes`), en un solo lugar.
 *
 * Nació el 19-10-2026 para mostrar el sistema de restaurant desde higestio.com.
 * Danilo eligió en el lienzo de mockups la R4.1 ("la comanda primero"): todo
 * lo que trae impreso como una comanda larga, y después el día de un local de
 * las 12:00 a las 23:30, cada momento con su pantalla.
 *
 * De las apps de delivery se nombra solo Uber Eats, por pedido de Danilo
 * (19-10-2026): es con la que se está tramitando la conexión.
 *
 * Le habla al dueño de un local, de tú, como la vitrina.
 *
 * TODO lo que se afirma acá tiene que ser cierto hoy en el sistema de
 * restaurant. Por eso no se promete la boleta electrónica (en el restaurant
 * sigue simulada hasta certificarla) ni se nombran las máquinas de tarjetas
 * (a medio probar). Un test lo vigila.
 */

/**
 * A dónde lleva "Crear mi restaurant": el sistema de restaurant, que vive
 * aparte de HiGestio. El registro está en su pantalla de entrada.
 */
export const ENLACE_DEL_RESTAURANT = 'https://restaurant.higestio.com'

/**
 * El precio al mes por local, IVA incluido (como los planes de HiGestio), o
 * `null` mientras no esté decidido: entonces la página no inventa uno y ofrece
 * escribir para armarlo.
 *
 * $49.990 lo decidió Danilo el 19-10-2026: bajo la barrera de los $50.000, con
 * todo adentro y sin comisión sobre la venta. Toteat, con recetas, sale unos
 * $83.000 con IVA más el 0,5% de lo vendido; Fudo con mesas y pantalla de
 * cocina, unos $66.500 más IVA.
 */
export const PRECIO_DEL_RESTAURANT: number | null = 49_990

export const ENLACE_PARA_ESCRIBIR = `mailto:${CORREO_DE_SOPORTE}?subject=${encodeURIComponent('HiGestio para mi restaurant')}`

export const TITULAR_DE_RESTAURANTES = 'Tu restaurant, de la primera mesa al cierre de caja.'

export const BAJADA_DE_RESTAURANTES =
  'Tomas el pedido en la tablet o el celular, la comanda sale impresa en la cocina y en la barra, cobras dividiendo la cuenta como la pidan y cierras la caja cuadrada. Y si se cae internet, sigue andando.'

export interface MomentoDelDia {
  hora: string
  titulo: string
  texto: string
  /** Lo que se muestra al lado: una pantalla, el celular o la comanda impresa. */
  visual:
    | { tipo: 'pantalla'; src: string; ancho: number; alto: number; alt: string }
    | { tipo: 'celular'; src: string; ancho: number; alto: number; alt: string }
    | { tipo: 'comanda' }
}

export const EL_DIA: readonly MomentoDelDia[] = [
  {
    hora: '12:00',
    titulo: 'Abres la caja',
    texto: 'Con el fondo del día. Sin la caja abierta no se abre ninguna mesa: nada queda fuera del turno.',
    visual: { tipo: 'pantalla', src: '/vitrina/restaurant-caja.webp', ancho: 1280, alto: 715, alt: 'La caja del turno con cada movimiento' },
  },
  {
    hora: '12:40',
    titulo: 'Llega la primera mesa',
    texto: 'El plano de tu local, con sus sectores. Cada mesa dice quién la atiende, cuánto lleva y hace cuánto llegó.',
    visual: { tipo: 'pantalla', src: '/vitrina/restaurant-salon.webp', ancho: 1200, alto: 735, alt: 'El plano del local con cada mesa, quién la atiende y cuánto lleva' },
  },
  {
    hora: '12:45',
    titulo: 'Tomas el pedido',
    texto: 'La carta con lo más pedido arriba, un buscador y las opciones en botones grandes. En la tablet o en el celular del garzón.',
    visual: { tipo: 'pantalla', src: '/vitrina/restaurant-pedido.webp', ancho: 1280, alto: 800, alt: 'La carta para tomar el pedido de la mesa' },
  },
  {
    hora: '12:46',
    titulo: 'Sale a la cocina',
    texto: 'La comanda sale en la térmica de la cocina o de la barra según el plato: sin precios, con el número grande y solo lo nuevo. El stock baja cuando sale el papel.',
    visual: { tipo: 'comanda' },
  },
  {
    hora: '14:10',
    titulo: 'Cobras',
    texto: 'Propina con un toque. Todo junto, en partes iguales, por monto o por plato, con varios medios de pago y el vuelto.',
    visual: { tipo: 'celular', src: '/vitrina/restaurant-cobro-celular.webp', ancho: 720, alto: 1130, alt: 'El pedido y el cobro en el celular del garzón' },
  },
  {
    hora: '23:30',
    titulo: 'Cierras el día',
    texto: 'El arqueo por forma de pago contra lo que contaste, la propina de cada garzón y cada anulación con su motivo.',
    visual: { tipo: 'pantalla', src: '/vitrina/restaurant-cierre.webp', ancho: 1200, alto: 735, alt: 'El cierre del día con la propina por garzón' },
  },
]

/** La comanda de ejemplo del momento "Sale a la cocina". */
export const COMANDA_DE_EJEMPLO = {
  destino: 'COCINA',
  numero: '47',
  mesa: 'Salón 7 · Ana · 12:46',
  platos: [
    { cantidad: '2', plato: 'Pastel de choclo' },
    { cantidad: '1', plato: 'Cazuela de vacuno' },
    { cantidad: '1', plato: 'Lomo a lo pobre' },
    { cantidad: '', plato: 'sin cebolla' },
  ],
  pie: 'solo lo nuevo, sin precios',
} as const

/** Todo lo que trae, por parte del local: la comanda larga. */
export const LO_QUE_TRAE: ReadonlyArray<{ parte: string; cosas: readonly string[] }> = [
  { parte: 'El salón', cosas: ['El plano del local por sectores', 'Mover la cuenta o juntar mesas', 'Para llevar y barra en la misma pantalla'] },
  { parte: 'El pedido', cosas: ['En la tablet, el celular o el computador', 'La comanda impresa por destino: cocina o barra', 'Anular con motivo y clave de supervisor'] },
  {
    parte: 'El cobro',
    cosas: ['Precuenta con la propina sugerida', 'Dividir en partes iguales, por monto o por plato', 'Varios medios de pago y el vuelto', 'Cortesías y consumo del personal, con motivo'],
  },
  { parte: 'Uber Eats', cosas: ['Los pedidos de Uber Eats en la misma caja', 'Con su precio de app', 'Lo que te debe, en Por recibir'] },
  { parte: 'La cocina por detrás', cosas: ['Recetas con costo y margen', 'El stock baja cuando sale el papel', 'Compras con costo promedio'] },
  { parte: 'El cierre', cosas: ['Arqueo por forma de pago', 'La propina de cada garzón', 'El resumen del dueño y el Excel con gráficos'] },
]

export const PREGUNTAS_DE_RESTAURANTES: ReadonlyArray<{ pregunta: string; respuesta: string }> = [
  {
    pregunta: '¿Tengo que comprar equipos?',
    respuesta:
      'Usas el computador, la tablet y los celulares que ya tienes. Para la comanda en papel, una impresora térmica en la cocina conectada al computador del local.',
  },
  {
    pregunta: '¿Qué pasa si se cae internet?',
    respuesta: 'Sigues atendiendo: mesas, pedidos, comandas y cobros. Al volver, todo se sube solo y en orden, sin imprimir dos veces.',
  },
  {
    pregunta: '¿Sirve con Uber Eats?',
    respuesta: 'Sí. Los pedidos de Uber Eats entran en la misma caja, con su precio de app, y lo que te debe queda en Por recibir.',
  },
  {
    pregunta: '¿Cómo aprende mi equipo?',
    respuesta: 'Cada pantalla tiene Aprende a usarlo: te muestra el paso a paso con videos cortos, en la tablet, el celular y el computador.',
  },
  { pregunta: '¿Mis datos son míos?', respuesta: 'Sí. Bajas tus ventas a Excel cuando quieras, sin pedirle permiso a nadie.' },
  ...(PRECIO_DEL_RESTAURANT !== null
    ? [
        {
          pregunta: '¿Cuánto cuesta?',
          respuesta: `${clp(PRECIO_DEL_RESTAURANT)} al mes por local, IVA incluido, con todo adentro. Sin comisión sobre lo que vendes ni cobro por mesa o por garzón.`,
        },
      ]
    : []),
  {
    pregunta: '¿Cuánto me demoro en partir?',
    respuesta: 'Lo armas en una tarde: el plano del local, la carta y quién atiende. Al otro día ya tomas pedidos.',
  },
]

export const CIERRE_DE_RESTAURANTES = {
  titulo: 'Abre tu primera mesa hoy.',
  bajada: 'Lo armas en una tarde: el plano, la carta y quién atiende. Mañana ya tomas pedidos.',
} as const

/** Con lo que funciona: lo que el local ya tiene (la "M5" del lienzo, 03-11-2026). */
export const EQUIPOS_DEL_RESTAURANT: { nombre: string; que: string }[] = [
  { nombre: 'Tablet y celulares', que: 'Los que ya tienen tú y tus garzones.' },
  { nombre: 'Computador del local', que: 'En la caja, con el navegador.' },
  { nombre: 'Impresora térmica', que: 'En la cocina o en la barra, para la comanda.' },
  { nombre: 'Sin internet, sigue', que: 'Mesas, pedidos y cobros. Al volver, se sube solo.' },
]

/**
 * QUIÉNES SOMOS, en la página del restaurant (Danilo la sumó al tablero el
 * 03-11-2026). No es la frase de la portada: esa habla de boletas y del SII, y
 * el restaurant todavía no las emite.
 */
export const QUIENES_SOMOS_DEL_RESTAURANT = [
  'Somos del Biobío. Hacemos Higestio para el negocio de barrio, y este sistema para el restaurant.',
  'Lo hace el mismo equipo, para que un local atienda, cobre y cierre la caja sin pagar varios sistemas.',
]

/** Todo lo que la página dice, para que las pruebas lo revisen de una vez. */
export function textosDeRestaurantes(): string[] {
  return [
    TITULAR_DE_RESTAURANTES,
    BAJADA_DE_RESTAURANTES,
    ...EL_DIA.flatMap((m) => [m.titulo, m.texto, m.visual.tipo === 'comanda' ? '' : m.visual.alt]),
    ...COMANDA_DE_EJEMPLO.platos.map((p) => p.plato),
    COMANDA_DE_EJEMPLO.pie,
    ...LO_QUE_TRAE.flatMap((b) => [b.parte, ...b.cosas]),
    ...PREGUNTAS_DE_RESTAURANTES.flatMap((p) => [p.pregunta, p.respuesta]),
    CIERRE_DE_RESTAURANTES.titulo,
    CIERRE_DE_RESTAURANTES.bajada,
    ...EQUIPOS_DEL_RESTAURANT.flatMap((e) => [e.nombre, e.que]),
    ...QUIENES_SOMOS_DEL_RESTAURANT,
  ].filter(Boolean)
}
