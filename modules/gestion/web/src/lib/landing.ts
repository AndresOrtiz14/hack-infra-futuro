/**
 * LO QUE DICE LA VITRINA.
 *
 * Vive separado de la pantalla por dos razones. La primera es que esto se
 * corrige seguido: los precios cambian, los rubros crecen, y no hay que entrar
 * a tocar el diseño para arreglar una frase. La segunda es que así se puede
 * comprobar que lo que promete la vitrina existe de verdad adentro del sistema.
 *
 * REGLA DE ESCRITURA: cada línea nombra algo que el comerciante hace en su
 * mostrador, no una función del programa. "Fiado del barrio, con tope" y no
 * "gestión de cuentas corrientes". El que entra acá no está buscando software:
 * está buscando dejar de anotar en un cuaderno.
 */

export interface RubroDeLaVitrina {
  codigo: string
  /** Como lo diría él si le preguntan a qué se dedica. */
  nombre: string
  /** El dolor concreto de ese rubro, en una línea. */
  dolor: string
  /** Lo que ese negocio recibe encendido desde el primer día. */
  trae: string[]
  /** Su página propia (24-11-2026). La distribuidora no tiene todavía: espera la guía de la Res. 154. */
  pagina?: string
}

/**
 * Los rubros, con lo que trae cada uno.
 *
 * No es un catálogo de módulos con otro nombre: es lo que ese negocio hace un
 * martes cualquiera. Un verdulero no busca "control de mermas", busca no perder
 * plata con la lechuga que se le echó a perder.
 *
 * SOLO SE NOMBRA LO QUE EL COMERCIANTE PUEDE USAR HOY. Una línea de acá es una
 * promesa que alguien viene a cobrar el primer día, y la que no se puede cumplir
 * sale más cara que la que nunca se hizo. Por eso la botillería no habla del
 * recordatorio de pedir el carnet, que no existe ni acá ni en el servidor.
 *
 * LOS CUATRO RUBROS (24-10-2026, decisión del dueño): la verdulería se juntó con
 * el almacén y la bodega con la distribuidora, y el horario de venta del
 * alcohol salió del sistema, así que la botillería ya no lo promete. Sí promete
 * el casco del retornable: con el módulo Envases, la ficha del producto lo pide
 * y el mostrador lo cobra en su línea. Los combos se arman en Promociones y el
 * mostrador los rebaja solo cuando el carrito los junta.
 *
 * Y NO ESTÁ EL RESTAURANT. No es un olvido: es un producto aparte, con su
 * página en /restaurantes, y su código salió de este sistema. Ofrecerlo acá
 * era mandar a un restaurant a registrarse a un sistema que no lo atiende.
 */
export const RUBROS_DE_LA_VITRINA: RubroDeLaVitrina[] = [
  {
    codigo: 'almacen',
    pagina: '/software-para-minimarket',
    nombre: 'Almacén, minimarket o verdulería',
    dolor: 'Vendes de todo, fías a los del barrio y lo fresco se te echa a perder.',
    trae: [
      'Pasas el lector y el producto entra solo',
      'Venta por kilo, con la balanza conectada',
      'Fiado con tope, para que nadie se pase',
      'Cambias el precio de muchos productos de una',
      'Lo que se perdió, anotado como merma',
    ],
  },
  {
    codigo: 'botilleria',
    pagina: '/sistema-para-botilleria',
    nombre: 'Botillería',
    dolor: 'Vendes por unidad y por caja, y el casco va y vuelve.',
    trae: [
      'La caja y la unidad del mismo producto',
      'Vendes la caja entera y el stock baja botella por botella',
      'El casco del retornable, cobrado en su línea',
      'Precio por cantidad: el que lleva más paga menos',
      'Combos: seis cervezas más hielo por un precio',
    ],
  },
  {
    codigo: 'panaderia',
    pagina: '/sistema-para-panaderia',
    nombre: 'Panadería',
    dolor: 'Horneas cuatro veces al día y repartes a los almacenes del barrio.',
    trae: [
      'Las horneadas del día, una por una',
      'Cuánta harina te consumió cada horneada',
      'Encargos con abono, como la torta del sábado',
      'El reparto a los almacenes, y lo que te devuelven',
      'Cuánto te cuesta cada producto y cuánto te deja',
    ],
  },
  {
    codigo: 'distribuidora',
    nombre: 'Mayorista o distribuidora',
    dolor: 'Sale el camión con mercadería y vuelve con plata, cajones y devoluciones.',
    trae: [
      'Pedidos y rutas de reparto del día',
      'El repartidor cobra en la puerta',
      'Rendición del camión cuando vuelve',
      'Precio por cantidad, con el escalón mayorista',
      'Cajones y sifones que salen y vuelven',
    ],
  },
]

export interface PlanDeLaVitrina {
  codigo: string
  nombre: string
  /** En pesos chilenos, con IVA. Se muestra formateado. */
  precio: number
  /**
   * Pagado por año, en pesos con IVA: diez meses por doce (11-10-2026). Es el
   * mismo número que cobra el sistema (`PRECIOS_ANUALES_POR_PLAN` del backend).
   */
  precioAnual: number
  incluye: string[]
  limites: string
  /** Los mismos números de `limites`. Una prueba los mantiene iguales. */
  usuarios: number
  locales: number
}

/**
 * EL PLAN QUE SE OFRECE: UNO SOLO, CON TODO (decisión del dueño, 08-11-2026).
 *
 * Su código sigue siendo `inicio` porque es el que ya existe en el backend y en
 * la pasarela; el nombre que ve la persona es HiGestio. Trae 1 local y 2
 * personas, y lo demás se suma con `ADICIONALES_DEL_PLAN`.
 *
 * El plan Pro se eliminó el 16-09-2026 y Pyme el 08-11-2026. Si vuelve alguna
 * de las promesas de Pro (locales sin límite, dominio y marca propios, soporte
 * que contesta primero), vuelve con un plan que la cumpla.
 *
 * Sigue siendo una lista porque de acá lee el JSON-LD de la portada, y cada
 * línea de `incluye` sale en los términos y condiciones (`planEnPalabras`):
 * cambiarlas va con su versión nueva (`version-de-los-terminos.ts`).
 */
export const PLANES_DE_LA_VITRINA: PlanDeLaVitrina[] = [
  {
    codigo: 'inicio',
    nombre: 'HiGestio',
    precio: 39990,
    precioAnual: 399900,
    incluye: [
      'Vender, cobrar e imprimir el ticket',
      'Boleta y factura electrónica al SII',
      'Notas de crédito y débito, y guías de despacho',
      'Productos, clientes y stock, con merma y cambio de precios',
      'Caja y cierre del día',
      'Fiado, con lo que debe cada cliente',
      'Compras, proveedores y gastos',
      'Los libros para el contador',
      'Subimos tu lista de productos desde Excel',
      'Reportes, con el tablero de cómo va el negocio',
      'Promociones, encargos con abono, recargas y envases',
      'Vencimientos, producción del día y recetas',
      'Pedidos y reparto',
      'La bitácora: quién hizo qué y cuándo',
      'Stock y caja separados por local, con traspasos entre locales',
    ],
    limites: '1 local y 2 personas',
    usuarios: 2,
    locales: 1,
  },
]

/** El plan único, para lo que necesita sus precios y lo que trae. */
export const EL_PLAN: PlanDeLaVitrina = PLANES_DE_LA_VITRINA[0]

/**
 * LO QUE SE SUMA AL PLAN. Se paga por mes, también con el plan anual. Son los
 * mismos montos que cobra el sistema (`PRECIOS_ADICIONALES` del backend): se
 * cambian los dos el mismo día, y una prueba clava estos.
 */
export const ADICIONALES_DEL_PLAN: ReadonlyArray<{ que: string; precio: number }> = [
  { que: 'Sucursal con 2 personas', precio: 19990 },
  { que: 'Persona adicional', precio: 2000 },
  { que: 'Pack de 3 personas', precio: 5000 },
]

/**
 * LA TABLA "TODO ESTO, POR EL MISMO PRECIO" (el diseño elegido el 09-11-2026).
 *
 * Seis grupos, con los textos exactos del diseño. Cada línea es algo que el
 * sistema ya hace: una promesa nueva acá tiene que existir adentro primero.
 */
export const LA_TABLA_DEL_PLAN: ReadonlyArray<{ titulo: string; cosas: readonly string[] }> = [
  { titulo: 'Vender y cobrar', cosas: ['Caja del día', 'Vinculación a máquinas POS', 'Vende sin internet', 'Promociones', 'Encargos con abono'] },
  { titulo: 'Boleta y SII', cosas: ['Boleta y factura', 'Notas de crédito', 'Guía de despacho', 'Corregir y reenviar', 'Para el contador'] },
  { titulo: 'Stock y compras', cosas: ['Productos y stock', 'Contar inventario', 'Compras', 'Vencimientos', 'Traspasos'] },
  { titulo: 'Clientes y plata', cosas: ['Fiado', 'Clientes', 'Gastos'] },
  { titulo: 'Producción y reparto', cosas: ['Producción del día', 'Recetas', 'Pedidos y rutas'] },
  { titulo: 'Mirar el negocio', cosas: ['Resumen', 'Reportes', 'Bitácora'] },
]

/** Un bloque de la tabla: una fila de títulos y, debajo, sus filas. `null` es una celda vacía. */
export interface BloqueDeLaTabla {
  titulos: string[]
  filas: (string | null)[][]
}

/**
 * LA TABLA PARTIDA SEGÚN CUÁNTAS COLUMNAS CABEN: 3 en el computador y 2 en el
 * celular. Los grupos van de izquierda a derecha, y la columna más corta de un
 * bloque se rellena con celdas vacías para que la fila siga siendo una fila.
 */
export function bloquesDeLaTabla(columnas: number): BloqueDeLaTabla[] {
  const bloques: BloqueDeLaTabla[] = []
  for (let i = 0; i < LA_TABLA_DEL_PLAN.length; i += columnas) {
    const grupos = LA_TABLA_DEL_PLAN.slice(i, i + columnas)
    const alto = Math.max(...grupos.map((g) => g.cosas.length))
    bloques.push({
      titulos: grupos.map((g) => g.titulo),
      filas: Array.from({ length: alto }, (_, fila) => grupos.map((g) => g.cosas[fila] ?? null)),
    })
  }
  return bloques
}

/** Un módulo del sistema, contado como un momento del día y con su pantalla de verdad. */
export interface ModuloDeLaVitrina {
  codigo: string
  /** Corto y como lo diría él. Donde se puede, el mismo nombre del menú del sistema. */
  nombre: string
  /**
   * La línea del plan que lo promete, escrita igual que en `incluye`. Una
   * prueba la busca: si alguien reescribe la línea, la vitrina no puede quedar
   * diciendo una cosa en el módulo y otra en el precio.
   */
  enElPlan: string
  /**
   * La hora del día en que pasa. Calza con las pantallas: las ventas del
   * minimarket de las fotos son entre las 12:15 y las 12:24.
   */
  hora: string
  /** Lo que pasa, en pocas palabras. Es el título. */
  titulo: string
  /** Una sola frase. Esto es una vitrina, no un manual. */
  texto: string
  /**
   * El sello de goma que cae sobre la pantalla, si lleva. Dice lo que pasó
   * ("RECIBIDO", "CUADRA"), nunca imita el timbre del SII.
   */
  sello?: string
  /** El recorte de la pantalla, en `public/vitrina/`. */
  imagen: string
  alt: string
  /**
   * El tamaño del archivo, para reservar su alto antes de que cargue. Todas
   * miden lo mismo (1024 x 640 a doble resolución): se cambian con pestañas
   * en el mismo lugar, y una más alta que otra haría saltar la página.
   */
  ancho: number
  alto: number
}

/**
 * LOS MÓDULOS MÁS IMPORTANTES, CONTADOS COMO UN DÍA EN EL LOCAL.
 *
 * El mostrador no está porque ya es el héroe: esta lista es lo que pasa
 * alrededor de él, en el orden de un día de trabajo, desde la primera boleta
 * hasta el cierre de la caja.
 *
 * Las imágenes son recortes de pantallas de verdad, de un minimarket de prueba
 * sembrado en la demo local: `scripts/vitrina/sembrar.js` lo arma y
 * `fotografiar.js` saca las fotos. Si el sistema cambia, se corren de nuevo y
 * las fotos no quedan mostrando pantallas que ya no existen. El stock se
 * fotografía sin las pestañas que trae el rubro.
 */
export const MODULOS_DE_LA_VITRINA: ModuloDeLaVitrina[] = [
  {
    codigo: 'documentos',
    nombre: 'Boleta y factura',
    enElPlan: 'Boleta y factura electrónica al SII',
    hora: '12:24',
    titulo: 'Vendes y sale la boleta.',
    texto: 'Cada venta con su boleta electrónica, y todas a la vista en Mis ventas.',
    imagen: '/vitrina/modulo-ventas.webp',
    alt: 'Mis ventas: lo vendido hoy, cuántos documentos van y cada boleta con su estado, aceptada en el SII',
    ancho: 2048,
    alto: 1280,
  },
  {
    codigo: 'stock',
    nombre: 'Stock',
    enElPlan: 'Productos, clientes y stock, con merma y cambio de precios',
    hora: '13:10',
    titulo: 'Quedan 3 marraquetas.',
    texto: 'Te avisa lo que quedó bajo su mínimo, antes de que se acabe.',
    sello: 'Reponer',
    imagen: '/vitrina/modulo-stock.webp',
    alt: 'El stock: la plata en el estante, dos productos para reponer y la marraqueta con 3 de un mínimo de 10',
    ancho: 2048,
    alto: 1280,
  },
  {
    codigo: 'compras',
    nombre: 'Compras',
    enElPlan: 'Compras, proveedores y gastos',
    hora: '16:30',
    titulo: 'Llega el proveedor.',
    texto: 'Anotas la compra y la mercadería entra sola al stock.',
    sello: 'Recibido',
    imagen: '/vitrina/modulo-compras.webp',
    alt: 'Las compras: lo que falta pagar y dos facturas de proveedor pendientes, con su neto, IVA y total',
    ancho: 2048,
    alto: 1280,
  },
  {
    codigo: 'fiado',
    nombre: 'Fiado',
    enElPlan: 'Fiado, con lo que debe cada cliente',
    hora: '18:05',
    titulo: 'Rosa abona al fiado.',
    texto: 'Cada vecino con su cuenta y un tope que pones tú. Se acabó la libreta.',
    sello: 'Anotado',
    imagen: '/vitrina/modulo-fiado.webp',
    alt: 'El fiado: el total por cobrar y cuatro clientes con lo que deben y su tope',
    ancho: 2048,
    alto: 1280,
  },
  {
    codigo: 'reportes',
    nombre: 'Reportes',
    enElPlan: 'Reportes, con el tablero de cómo va el negocio',
    hora: '20:45',
    titulo: 'Ves cuánto te dejó el día.',
    texto: 'El margen de cada producto, no solo lo vendido, y si vendes más o menos que antes.',
    imagen: '/vitrina/modulo-reportes.webp',
    alt: 'Los reportes: lo vendido en el mes y lo más vendido, con la cantidad, el total y el margen de cada producto',
    ancho: 2048,
    alto: 1280,
  },
  {
    codigo: 'caja',
    nombre: 'Caja',
    enElPlan: 'Caja y cierre del día',
    hora: '21:00',
    titulo: 'Cierras la caja.',
    texto: 'Cuentas la plata una vez: el sistema ya sabe cuánto debería haber.',
    sello: 'Cuadró',
    imagen: '/vitrina/modulo-caja.webp',
    alt: 'La caja del día: lo que debería haber en el cajón, las ventas en efectivo y las de la máquina de tarjetas',
    ancho: 2048,
    alto: 1280,
  },
]

/** Días de prueba. Es el mismo número que aplica el sistema al dar de alta. */
export const DIAS_DE_PRUEBA = 30

/**
 * «Un día con HiGestio»: la animación del minimarket que abre el botón de la
 * portada. Es un solo HTML en `public/`, copiado desde `HiGestio/web-3d` con su
 * `llevar-a-la-portada.cjs`. El servidor le da su propia política de contenido
 * (`PAGINAS_APARTE` en `servidor/cabeceras.js`, con esta misma dirección).
 */
export const UN_DIA_CON_HIGESTIO = '/un-dia-con-higestio.html'

/**
 * LO QUE NO TE COBRAMOS (la "E3" del lienzo, elegida el 11-10-2026), con los
 * mismos puntos guía de los precios. Solo lo que el sistema da de verdad hoy:
 * la prueba, el mes gratis del anual, el Excel que subimos nosotros, boletas y
 * facturas sin tope de documentos (la conexión al SII es propia y no cobra por
 * documento), sin instalación, sin permanencia (los términos lo dicen) y los
 * 30 días que sigue vendiendo el que pagó y se le atrasó el pago.
 */
export const LO_QUE_NO_TE_COBRAMOS: ReadonlyArray<{ que: string; cuanto: string }> = [
  { que: 'La prueba', cuanto: `${DIAS_DE_PRUEBA} días` },
  { que: 'Primer mes del anual', cuanto: 'la primera vez' },
  { que: 'Tu lista desde Excel', cuanto: 'la subimos' },
  { que: 'Boletas y facturas', cuanto: 'sin límite' },
  { que: 'Instalación', cuanto: 'no hay' },
  { que: 'Permanencia', cuanto: 'ninguna' },
  { que: 'Si se te atrasa el pago', cuanto: '30 días más' },
]

/**
 * LA DIRECCIÓN DEL REGISTRO, con el rubro que la persona ya eligió en la
 * vitrina: el que tocó "Botillería" ya decidió, y volver a preguntárselo del
 * otro lado es hacerle repetir el trabajo.
 */
export function enlaceAlRegistro(eleccion: { rubro?: string | null } = {}): string {
  return eleccion.rubro ? `/registro?rubro=${encodeURIComponent(eleccion.rubro)}` : '/registro'
}

/** Una institución del ecosistema con la que trabajamos. */
export interface OrganizacionDeLaVitrina {
  /** Su nombre, tal como ella lo escribe. Va en el `alt` de su logo. */
  nombre: string
  /** El archivo en `public/organizaciones/`. */
  logo: string
  /** Su sitio, si quiere que se lo enlacemos. */
  sitio?: string
  /**
   * El color sobre el que va su logo, para las que solo publican su logo en
   * blanco (Prospecta+ y Santo Tomás, octubre de 2026). Sobre el papel blanco
   * de la vitrina ese archivo no se ve, y teñirlo es justo lo que no se hace:
   * va tal cual, sobre el color que la propia institución usa detrás de él en
   * su sitio, que es como se usa una versión en negativo.
   */
  fondo?: string
}

/**
 * LAS INSTITUCIONES CON LAS QUE TRABAJAMOS.
 *
 * Agregar una es agregar una línea acá y dejar su archivo en
 * `public/organizaciones/`. La sección de la vitrina no aparece si esta lista
 * está vacía: una franja de logos sin logos se ve como un error del sitio.
 *
 * DOS CUIDADOS, y los dos son de respeto ajeno:
 *
 * 1. El logo de una institución se pone con su permiso. Es su marca, no
 *    nuestra, y aparecer en la vitrina de un producto que se vende dice algo
 *    de ella.
 * 2. El archivo se usa TAL COMO ELLA LO ENTREGA. Nada de recortarlo, teñirlo
 *    ni rehacerlo: casi todas tienen un manual de marca que lo prohíbe, y una
 *    versión hecha a mano de una marca registrada es un problema de verdad.
 */
export const ORGANIZACIONES_DE_LA_VITRINA: OrganizacionDeLaVitrina[] = [
  {
    nombre: 'Ecosistema Biobío, innovación y emprendimiento',
    logo: '/organizaciones/ecosistema-biobio.png',
    sitio: 'https://ecosistemabiobio.cl',
  },
  {
    // El programa de IncubaUdeC en que está HiGestio (seleccionado el 31-08-2026).
    // Logo de incubaudec.cl/prospecta, sobre el azul de esa misma página.
    nombre: 'Prospecta+, IncubaUdeC',
    logo: '/organizaciones/prospecta-mas.png',
    fondo: '#223871',
  },
  {
    // Logo del encabezado de ust.cl (versión 2024), sobre su mismo verde.
    nombre: 'Universidad Santo Tomás',
    logo: '/organizaciones/universidad-santo-tomas.svg',
    fondo: '#009C88',
  },
]

/**
 * Precio en pesos chilenos, como se escribe en Chile: $39.990.
 *
 * Sin decimales a propósito: el peso no los usa y ponerlos hace que el precio
 * se lea más caro de lo que es.
 */
export function precioChileno(monto: number): string {
  return `$${monto.toLocaleString('es-CL')}`
}

/**
 * LO QUE TRAE HIGESTIO, EN LOS GRUPOS DEL SISTEMA (la "M5" del lienzo,
 * 03-11-2026).
 *
 * Danilo pidió orden: la barra ordenada y todo a la vista. Esta lista es el
 * menú Producto de la barra, la sección "Todo lo que trae" y las columnas del
 * pie, en ese orden y con los mismos nombres. Los grupos son los del menú del
 * sistema (`lib/menu.ts`), así el que se registra encuentra adentro lo mismo,
 * donde la vitrina le dijo.
 */
export interface CosaDelProducto {
  nombre: string
  /** Qué hace, en una línea. */
  que: string
  /** Salió hace poco: lleva la marca "Nuevo". */
  nuevo?: boolean
  /**
   * A dónde lleva, si tiene página propia (24-11-2026: casi todas la tienen,
   * cada una con su búsqueda). Sin página, lleva a /producto.
   */
  enlace?: string
}

export interface GrupoDelProducto {
  titulo: string
  cosas: CosaDelProducto[]
}

export const LO_QUE_TRAE_HIGESTIO: GrupoDelProducto[] = [
  {
    titulo: 'Vender y cobrar',
    cosas: [
      { nombre: 'Vender', que: 'Con el lector, a un toque o por kilo', enlace: '/punto-de-venta' },
      { nombre: 'Caja del día', que: 'La apertura, el cierre y la plata de cada turno', enlace: '/caja-y-gastos' },
      { nombre: 'Máquina de tarjetas', que: 'Mercado Pago Point y TUU: el monto llega solo', enlace: '/con-mercado-pago-point' },
      { nombre: 'Caja para el computador', que: 'Windows y Mac, abre directo a vender', nuevo: true, enlace: '/descargar' },
      { nombre: 'Vende sin internet', que: 'La caja del computador sigue si se corta', nuevo: true, enlace: '/punto-de-venta-sin-internet' },
    ],
  },
  {
    titulo: 'Boleta y SII',
    cosas: [
      { nombre: 'Boleta y factura electrónica', que: 'Salen al SII en el momento de cobrar', enlace: '/boleta-y-factura-electronica' },
      { nombre: 'Notas de crédito y débito', que: 'Para corregir una venta ya emitida', enlace: '/boleta-y-factura-electronica' },
      { nombre: 'Guía de despacho', que: 'Electrónica, para despachos y traspasos', nuevo: true, enlace: '/boleta-y-factura-electronica' },
      { nombre: 'Corregir y reenviar', que: 'La boleta que el SII no aceptó, desde Mis ventas', nuevo: true, enlace: '/boleta-y-factura-electronica' },
      { nombre: 'Para el contador', que: 'Los libros del mes listos para bajar', enlace: '/para-tu-contador' },
    ],
  },
  {
    titulo: 'Stock y compras',
    cosas: [
      { nombre: 'Productos y stock', que: 'Aviso de lo que quedó bajo su mínimo', enlace: '/control-de-stock' },
      { nombre: 'Contar inventario', que: 'De a un estante, con la diferencia en plata', nuevo: true, enlace: '/control-de-stock' },
      { nombre: 'Compras y proveedores', que: 'La factura sube el stock y anota lo que debes', enlace: '/compras-y-proveedores' },
      { nombre: 'Cambiar precios', que: 'Un porcentaje a todo un estante, de una', enlace: '/control-de-stock' },
      { nombre: 'Varios locales', que: 'Traspasos de stock y plata entre locales', nuevo: true, enlace: '/varios-locales' },
    ],
  },
  {
    titulo: 'Clientes y plata',
    cosas: [
      { nombre: 'Fiado', que: 'Cada vecino con su cuenta, su tope y sus días', enlace: '/fiado' },
      { nombre: 'Clientes', que: 'Lo que debe y lo que compró cada uno', enlace: '/fiado' },
      { nombre: 'Gastos', que: 'Con su factura y su IVA', enlace: '/caja-y-gastos' },
      { nombre: 'Promociones', que: 'Combos y precio por cantidad' },
      { nombre: 'Reportes', que: 'Lo que vendes y cuánto te deja' },
    ],
  },
  {
    titulo: 'Producción y reparto',
    cosas: [
      { nombre: 'Producción del día', que: 'Las horneadas, una por una', enlace: '/produccion-y-recetas' },
      { nombre: 'Recetas', que: 'Cuánto te cuesta cada producto', enlace: '/produccion-y-recetas' },
      { nombre: 'Encargos', que: 'Con abono, y lo que se retira mañana' },
      { nombre: 'Pedidos y rutas', que: 'El camión sale y vuelve rendido' },
    ],
  },
]

/**
 * LO NUEVO, justo debajo de la portada (pedido de Danilo, 03-11-2026: "tiene
 * que estar todo lo nuevo a la vista"). Es lo que salió en octubre de 2026.
 * Cuando deje de ser nuevo, se saca de acá y de la marca "Nuevo" de arriba: una
 * prueba exige que cada novedad tenga su cosa marcada en la lista.
 */
export interface Novedad {
  titulo: string
  texto: string
  /** El nombre de la cosa de `LO_QUE_TRAE_HIGESTIO` que estrena. */
  cosa: string
}

export const LO_NUEVO: Novedad[] = [
  { titulo: 'La caja para el computador.', texto: 'Un programa para Windows y Mac que abre directo a vender, sin el navegador.', cosa: 'Caja para el computador' },
  { titulo: 'Vende aunque se corte internet.', texto: 'La caja del computador sigue vendiendo e imprimiendo, y sube las ventas cuando vuelve la conexión.', cosa: 'Vende sin internet' },
  { titulo: 'Varios locales en una cuenta.', texto: 'Traspasos de stock, plata de un local a otro y cada persona en sus locales.', cosa: 'Varios locales' },
  { titulo: 'Contar inventario de a un estante.', texto: 'Con el escáner o la planilla, y la diferencia dicha en plata.', cosa: 'Contar inventario' },
  { titulo: 'Guía de despacho electrónica.', texto: 'Para despachar y para mover mercadería entre tus locales.', cosa: 'Guía de despacho' },
  { titulo: 'La boleta que el SII no aceptó, corregida.', texto: 'Se corrige y se reenvía desde Mis ventas, sin llamar a nadie.', cosa: 'Corregir y reenviar' },
]

/** Con lo que funciona: lo que el comerciante ya tiene en el mostrador. */
export const EQUIPOS_DE_LA_VITRINA: { nombre: string; que: string }[] = [
  { nombre: 'Lector de códigos de barras', que: 'Lo enchufas y pasas el producto.' },
  { nombre: 'Impresora térmica de 80 mm', que: 'La que tiene casi cualquier almacén.' },
  { nombre: 'Balanza', que: 'Vendes por kilo con la balanza conectada.' },
  { nombre: 'Máquina de tarjetas', que: 'Mercado Pago Point y TUU: el monto llega solo a la máquina.' },
  { nombre: 'Computador, tablet o celular', que: 'En el navegador, sin instalar nada.' },
  { nombre: 'Caja para Windows y Mac', que: 'Un programa solo para vender, que sigue si se corta internet.' },
]

/**
 * QUIÉNES SOMOS, corto y sin fundadores (Danilo los sacó el 02-11-2026). Dice
 * Biobío y no la comuna: la comuna va en el pie, con la razón social.
 */
export const QUIENES_SOMOS = [
  'Somos del Biobío y hacemos Higestio para el negocio de barrio: la botillería, el almacén y el minimarket.',
  'Existe para que un negocio chico emita sus boletas y sepa cómo le va, sin pagar un sistema para el SII y otro para todo lo demás.',
]
