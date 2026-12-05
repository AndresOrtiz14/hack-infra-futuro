/**
 * EL catálogo de módulos del sistema. Uno solo, para todos.
 *
 * POR QUÉ EXISTE: hasta acá había TRES listas que no coincidían entre sí — las
 * claves de permisos por usuario (identidad), cuatro booleanos sueltos en la
 * configuración del tenant (`stockActivo`, `usaRemitos`, `usaProduccion`,
 * `emiteConSii`) y una lista propia en el front. Ninguna tenía categoría, y
 * agregar un módulo obligaba a tocar el dominio, una migración y el front.
 * Mientras fueran tres listas distintas, "elegir módulos por categoría" no se
 * podía construir bien encima: no había dónde preguntar qué módulos existen.
 *
 * Ahora un módulo nuevo es UNA ENTRADA DE DATOS acá. Es la misma decisión que
 * gobierna los rubros y la personalización visual: lo que cambia por negocio se
 * declara como dato, no como código, para que sumar uno no sea un despliegue.
 *
 * Vive en `shared/domain` y no dentro de un módulo porque lo consumen tres:
 * identidad (permisos por usuario), tenancy (qué tiene encendido el negocio) y
 * el front (las dos pantallas). No es lógica de nadie en particular: es
 * vocabulario común.
 */

/**
 * LOS SIETE GRUPOS, POR TAREA DEL DÍA (24-10-2026, decisión del dueño).
 *
 * Hasta acá los módulos se agrupaban por el rubro que los usaba (Botillería,
 * Panadería, Distribuidora...), y eso decía dos mentiras a la vez: que un
 * almacén no podía querer encargos con abono, y que la misma cosa eran tres
 * cosas cuando la usaban tres rubros. Ahora se agrupan por lo que el
 * comerciante HACE: vender, cobrar, los papeles del SII, comprar, el stock, el
 * reparto y mirar cómo va el negocio. Es el orden de la pantalla de módulos.
 *
 * Cada módulo va en UN grupo. El que necesita dos es señal de que son dos
 * módulos, o de que el grupo está mal elegido.
 */
export const GRUPOS_MODULO = ['vender', 'cobrar', 'sii', 'comprar', 'stock', 'reparto', 'mirar'] as const;

export type GrupoModulo = (typeof GRUPOS_MODULO)[number];

export const NOMBRE_GRUPO: Record<GrupoModulo, string> = {
  vender: 'Vender',
  cobrar: 'Cobrar y clientes',
  sii: 'SII y papeles',
  comprar: 'Comprar y gastos',
  stock: 'Stock y producción',
  reparto: 'Reparto',
  mirar: 'Mirar el negocio',
};

/** Los planes comerciales, del más chico al más grande. El orden importa: se compara. */
export const ORDEN_PLANES = ['inicio', 'pyme', 'pro'] as const;
export type PlanMinimo = (typeof ORDEN_PLANES)[number];

export interface ModuloDelCatalogo {
  clave: string;
  /** Como lo nombra el comerciante, no como lo nombra el código. */
  nombre: string;
  /** Qué le resuelve, en una línea. Es lo que se lee en la pantalla de configuración. */
  descripcion: string;
  /** En qué grupo de la pantalla de módulos aparece. */
  grupo: GrupoModulo;
  /**
   * Módulos sin los que este no funciona. Apagar Ventas no puede dejar Notas de
   * crédito encendidas: una nota de crédito es sobre una venta.
   */
  requiere: readonly string[];
  planMinimo: PlanMinimo;
  /**
   * `false` para los que no se pueden apagar. Sin Configuración no habría cómo
   * volver a encender nada, y sin Resumen el sistema abre en una pantalla que
   * no existe. La Bitácora tampoco tiene interruptor: viene con el plan.
   */
  apagable: boolean;
  /**
   * Dónde aparece el módulo cuando NO abre un ítem propio del menú, dicho como
   * lo leería el comerciante ("En Configuración, en la pestaña SII.").
   *
   * POR QUÉ EXISTE: varios de estos módulos viven adentro de otra pantalla. El
   * que enciende "Boletas y facturas" mira el menú, no ve nada nuevo y concluye
   * que el sistema no le hizo caso, cuando en realidad quedó adentro de
   * Configuración. Va SOLO en esos: cuando el módulo abre su propio ítem del
   * menú, el nombre ya dice dónde está y repetirlo sería ruido.
   */
  dondeSeVe?: string;
  /**
   * `true` mientras el módulo esté a medio construir: SIGUE EXISTIENDO en el
   * catálogo (el negocio que ya lo tiene encendido no pierde nada) pero deja
   * de OFRECERSE en la pantalla de módulos y de encenderse solo al darse de
   * alta. Un interruptor que al encenderlo no cambia nada es peor que no
   * tenerlo. Hoy no hay ninguno marcado.
   */
  enConstruccion?: boolean;
}

/**
 * El catálogo, en el orden de la pantalla: grupo por grupo, y dentro de cada
 * grupo lo de todos los días primero.
 *
 * LO QUE SE JUNTÓ EL 24-10-2026 (eran 30, quedan estos). Cuando dos módulos se
 * juntaron, quedó la clave del que ya tenía la pantalla, para no mover nada de
 * lo que ya andaba: `notas_credito` es ahora "Notas de crédito y débito",
 * `pedidos` es "Pedidos y reparto", `reportes` trae el tablero del Resumen e
 * `inventario` trae la merma y Cambiar precios. Las claves viejas se traducen
 * en `CLAVES_QUE_SE_JUNTARON` y `CLAVES_QUE_SALIERON`, abajo.
 */
const CATALOGO_LITERAL = [
  // --- Vender ---
  {
    clave: 'ventas',
    nombre: 'Ventas',
    descripcion: 'El punto de venta y el historial de lo que vendiste.',
    grupo: 'vender',
    requiere: [],
    planMinimo: 'inicio',
    apagable: false,
  },
  {
    clave: 'promociones',
    nombre: 'Promociones',
    descripcion: 'Define "llevando 3, $1.000" una vez y el mostrador la aplica solo.',
    grupo: 'vender',
    requiere: ['ventas'],
    planMinimo: 'inicio',
    apagable: true,
  },
  {
    clave: 'encargos',
    nombre: 'Encargos con abono',
    descripcion:
      'La torta del sábado: anota qué hay que tener listo cada día, el abono entra a la caja y al retirar cobras solo el saldo.',
    grupo: 'vender',
    requiere: ['ventas'],
    planMinimo: 'inicio',
    apagable: true,
  },
  {
    clave: 'servicios_terceros',
    nombre: 'Recargas y cuentas',
    descripcion:
      'Recargas, Bip! y cuentas: entra la plata a la caja, y lo tuyo es la comisión (no es venta).',
    grupo: 'vender',
    requiere: ['tesoreria'],
    planMinimo: 'inicio',
    apagable: true,
  },
  {
    // SE OFRECE DESDE EL 24-10-2026. Estuvo escondido porque no había dónde
    // decirle a un producto que lleva envase; ahora la ficha del producto trae
    // el valor del casco, y con este módulo encendido aparece ese campo.
    clave: 'envases_retornables',
    nombre: 'Envases',
    descripcion: 'Cobra el envase al que no trae casco, en su propia línea, y se lo devuelves después.',
    grupo: 'vender',
    requiere: ['ventas'],
    planMinimo: 'inicio',
    apagable: true,
    dondeSeVe: 'En la ficha de cada producto, con el valor del casco, y al vender.',
  },
  // --- Cobrar y clientes ---
  {
    // LA CAJA CON BANCO Y TARJETAS YA NO ES UN MÓDULO (24-10-2026): es un
    // ajuste adentro de Caja, "simple o con banco y tarjetas"
    // (`cajaConBanco` en la configuración). El servidor no lo lee; solo cambia
    // la pantalla.
    clave: 'tesoreria',
    nombre: 'Caja',
    descripcion: 'La plata que entra y sale, con arqueo y cierre del día.',
    grupo: 'cobrar',
    requiere: [],
    planMinimo: 'inicio',
    apagable: true,
  },
  {
    clave: 'clientes',
    nombre: 'Clientes',
    descripcion: 'Tu cartera, con los datos para emitir factura.',
    grupo: 'cobrar',
    requiere: [],
    planMinimo: 'inicio',
    apagable: true,
  },
  {
    clave: 'cuenta_corriente',
    nombre: 'Fiado',
    descripcion: 'Vender fiado y llevar lo que cada cliente debe.',
    grupo: 'cobrar',
    requiere: ['clientes'],
    planMinimo: 'inicio',
    apagable: true,
  },
  // --- SII y papeles ---
  {
    clave: 'fiscal',
    nombre: 'Boletas y facturas',
    descripcion: 'Emitir boletas y facturas electrónicas al SII con tus folios.',
    grupo: 'sii',
    requiere: ['ventas'],
    planMinimo: 'inicio',
    apagable: true,
    dondeSeVe: 'En Configuración, en la pestaña SII.',
  },
  {
    // Se juntaron las dos el 24-10-2026: las dos corrigen un documento ya
    // emitido, una para devolver y la otra para cobrar de más. Se quedó la
    // clave de la de crédito (`notas_debito` se traduce a esta).
    clave: 'notas_credito',
    nombre: 'Notas de crédito y débito',
    descripcion: 'Devolver o anular una venta ya emitida, o cobrar de más sobre ella.',
    grupo: 'sii',
    requiere: ['ventas'],
    planMinimo: 'inicio',
    apagable: true,
  },
  {
    clave: 'remitos',
    nombre: 'Guías de despacho',
    descripcion: 'Sacar mercadería antes de facturarla, y facturarla después.',
    grupo: 'sii',
    requiere: ['ventas'],
    planMinimo: 'inicio',
    apagable: true,
  },
  {
    // BAJA A INICIO (24-10-2026): el archivo para el contador lo necesita
    // cualquier negocio que emite, no solo el que paga Pyme.
    clave: 'libro_iva',
    nombre: 'Para el contador',
    descripcion: 'Los libros de compra y venta del mes, en un archivo que se abre en Excel.',
    grupo: 'sii',
    requiere: ['ventas'],
    planMinimo: 'inicio',
    apagable: true,
  },
  // --- Comprar y gastos ---
  {
    // Comprar por bulto ya no es un módulo: el saco que se vende por kilo o la
    // caja que se vende por unidad funciona para todos adentro de Gastos y
    // compras, con las presentaciones del producto.
    clave: 'gastos',
    nombre: 'Gastos y compras',
    descripcion: 'Lo que sale: gastos, proveedores y facturas de compra.',
    grupo: 'comprar',
    requiere: [],
    planMinimo: 'inicio',
    apagable: true,
  },
  // --- Stock y producción ---
  {
    // TRAE LA MERMA Y CAMBIAR PRECIOS ADENTRO (24-10-2026). Lo que se pierde
    // queda siempre como merma, sin interruptor aparte; y cambiar el precio de
    // muchos productos de una (el "precio del día" de antes) es para todos.
    clave: 'inventario',
    nombre: 'Stock',
    descripcion:
      'Cuánto tienes de cada producto, lo que se perdió como merma y cambiar los precios de muchos de una.',
    grupo: 'stock',
    requiere: [],
    planMinimo: 'inicio',
    apagable: true,
  },
  {
    clave: 'vencimientos',
    nombre: 'Vencimientos',
    descripcion:
      'Anota hasta cuándo dura cada cosa que llega y te avisa antes de que se pierda.',
    grupo: 'stock',
    requiere: ['inventario'],
    planMinimo: 'inicio',
    apagable: true,
  },
  {
    clave: 'traspasos',
    nombre: 'Traspaso entre locales',
    descripcion:
      'Manda mercadería de un local a otro: sale de uno, queda en camino y entra al otro cuando la reciben.',
    // Es Pyme porque tener varios locales es del plan Pyme.
    grupo: 'stock',
    requiere: ['inventario'],
    planMinimo: 'inicio',
    apagable: true,
    // No abre un ítem del menú: es una puerta dentro de Stock.
    dondeSeVe: 'En Stock, con el botón Traspasos. Aparece cuando tienes más de un local abierto.',
  },
  {
    clave: 'produccion',
    nombre: 'Producción del día',
    descripcion: 'Anota cuánto hiciste hoy y cierra el día: produjiste, vendiste, se perdió.',
    grupo: 'stock',
    requiere: ['inventario'],
    planMinimo: 'inicio',
    apagable: true,
  },
  {
    clave: 'recetas',
    nombre: 'Recetas',
    descripcion:
      'Qué insumos lleva cada producto. Se descuentan solos al producirlo o al venderlo.',
    grupo: 'stock',
    // Sin stock no hay de dónde descontar.
    requiere: ['inventario'],
    planMinimo: 'inicio',
    apagable: true,
  },
  // --- Reparto ---
  {
    // Se juntaron Pedidos y Rutas de reparto el 24-10-2026: es el mismo
    // recorrido, tomar el pedido y salir a entregarlo. Se quedó la clave de
    // pedidos (`rutas` se traduce a esta).
    clave: 'pedidos',
    nombre: 'Pedidos y reparto',
    descripcion:
      'Toma el pedido, ármalo, arma la hoja de ruta y marca cómo terminó cada entrega.',
    grupo: 'reparto',
    requiere: ['ventas', 'clientes'],
    planMinimo: 'inicio',
    apagable: true,
  },
  // --- Mirar el negocio ---
  {
    clave: 'dashboard',
    nombre: 'Resumen',
    descripcion: 'La pantalla de inicio con los números del día.',
    grupo: 'mirar',
    requiere: [],
    planMinimo: 'inicio',
    apagable: false,
  },
  {
    // TRAE EL TABLERO (24-10-2026): encender Reportes suma al Resumen la
    // comparación con antes, las horas, quién vende y a quién llamar.
    clave: 'reportes',
    nombre: 'Reportes',
    descripcion:
      'Cuánto vendiste, qué se vendió y cuánto dejó cada cosa, y en el Resumen si vendes más o menos que antes.',
    grupo: 'mirar',
    requiere: ['ventas'],
    planMinimo: 'inicio',
    apagable: true,
  },
  {
    // SIN INTERRUPTOR (24-10-2026): viene con el plan Pyme, y no se apaga. La
    // escriben solas, desde el servidor, las acciones que importan.
    clave: 'auditoria',
    nombre: 'Bitácora',
    descripcion: 'Quién hizo qué y cuándo.',
    grupo: 'mirar',
    requiere: [],
    planMinimo: 'inicio',
    apagable: false,
    dondeSeVe: 'En el "Historial" de cada ficha y, para el administrador, en Papeles, "Bitácora".',
  },
  {
    clave: 'config',
    nombre: 'Configuración',
    descripcion: 'Datos del negocio, locales, usuarios y este mismo listado.',
    grupo: 'mirar',
    requiere: [],
    planMinimo: 'inicio',
    apagable: false,
    dondeSeVe: 'Es esta misma pantalla de Configuración.',
  },
] as const;

/**
 * Las claves que existen, como tipo.
 *
 * Sale del `as const` de arriba, no de una lista aparte: agregar un módulo al
 * catálogo agrega su clave al tipo solo, y no hay dos listas que puedan
 * separarse.
 *
 * POR QUÉ IMPORTA: mientras esto fue `string`, `@RequiereModulo('inventaroi')`
 * compilaba sin una queja. Ninguna clave del catálogo matchea el typo, así que
 * `ModuloGuard` no lo encuentra entre los módulos otorgados y deja el endpoint
 * en 403 para todos menos el admin —que pasa siempre—. O sea: anda perfecto
 * cuando lo prueba el dueño y falla para el resto. Ahora no compila.
 */
export type ClaveModulo = (typeof CATALOGO_LITERAL)[number]['clave'];

/**
 * El catálogo, con el tipo ancho.
 *
 * `CATALOGO_LITERAL` conserva cada valor como literal, que es lo que hace
 * posible derivar `ClaveModulo`. Pero eso también le sacaría `dondeSeVe` a las
 * entradas que no lo traen y volvería tupla a `requiere`, y los
 * que recorren el catálogo necesitan el tipo declarado. Anotar acá deja las dos
 * cosas: claves cerradas para el tipo, forma normal para quien lo usa.
 */
export const CATALOGO_MODULOS: readonly ModuloDelCatalogo[] = CATALOGO_LITERAL;

/**
 * Todas las claves. Sale del literal, así que el arreglo ya viene con el tipo
 * cerrado (`CATALOGO_MODULOS` lo perdió al anotarse ancho).
 */
export const CLAVES_MODULO: readonly ClaveModulo[] = CATALOGO_LITERAL.map((m) => m.clave);

/** Por clave, para no recorrer el arreglo en cada consulta. */
const POR_CLAVE = new Map(CATALOGO_MODULOS.map((m) => [m.clave, m]));

export function moduloDelCatalogo(clave: string): ModuloDelCatalogo | null {
  return POR_CLAVE.get(clave) ?? null;
}

/** `true` si el módulo existe pero todavía no se ofrece (está a medio construir). */
export function estaEnConstruccion(clave: string): boolean {
  return POR_CLAVE.get(clave)?.enConstruccion === true;
}

/**
 * El catálogo que SÍ se le ofrece hoy a un negocio.
 *
 * Es el que tiene que mirar todo lo que PROPONE módulos: la pantalla de
 * configuración y el encendido por rubro del alta. El catálogo completo
 * (`CATALOGO_MODULOS`) sigue siendo el que mira todo lo que RESUELVE sobre
 * módulos que ya están encendidos —dependencias, cascadas, permisos—, porque
 * ahí sacarlos le apagaría al negocio algo que hoy usa.
 */
export const MODULOS_OFRECIDOS: readonly ModuloDelCatalogo[] = CATALOGO_MODULOS.filter(
  (modulo) => modulo.enConstruccion !== true,
);

/** `true` si `plan` alcanza para `planMinimo`. */
export function planAlcanza(plan: string, planMinimo: PlanMinimo): boolean {
  const actual = ORDEN_PLANES.indexOf(plan as PlanMinimo);
  // Un plan desconocido no habilita nada: es más seguro que asumir el más alto.
  if (actual === -1) return false;
  return actual >= ORDEN_PLANES.indexOf(planMinimo);
}

/**
 * Cierra el conjunto hacia abajo: agrega las dependencias de lo que se encendió.
 *
 * Encender Notas de crédito sin Ventas no es una configuración válida, es una
 * pantalla que no se puede usar. En vez de rechazarlo, se completa: es lo que el
 * comerciante quería decir.
 */
export function conDependencias(claves: string[]): string[] {
  const resultado = new Set<string>();
  const agregar = (clave: string) => {
    if (resultado.has(clave)) return;
    const modulo = POR_CLAVE.get(clave);
    if (modulo === undefined) return;
    resultado.add(clave);
    modulo.requiere.forEach(agregar);
  };
  // Una clave vieja (ver `CLAVES_QUE_SE_JUNTARON`) cuenta como la de hoy.
  traducirClavesModulo(claves).forEach(agregar);
  return [...resultado];
}

/**
 * Al APAGAR un módulo hay que apagar lo que dependía de él, en cascada.
 *
 * Si no, apagar Ventas dejaría Notas de crédito encendida y colgando de algo
 * que ya no está.
 */
export function sinDependientes(claves: string[]): string[] {
  const activos = new Set(claves);
  let cambio = true;
  while (cambio) {
    cambio = false;
    for (const modulo of CATALOGO_MODULOS) {
      if (activos.has(modulo.clave) && modulo.requiere.some((r) => !activos.has(r))) {
        activos.delete(modulo.clave);
        cambio = true;
      }
    }
  }
  return [...activos];
}

/**
 * LAS CLAVES DE ANTES DEL 24-10-2026, EN UN SOLO LUGAR.
 *
 * La migración del catálogo nuevo ya tradujo lo guardado en la base, pero las
 * claves viejas pueden seguir llegando por otro lado: un navegador con el front
 * de antes abierto, un token firmado antes del cambio, una réplica del servidor
 * de antes durante el despliegue. Sin esta tabla, `ModuloSistema.desdeClave`
 * lanzaba con la clave desconocida y la persona no podía ni entrar.
 *
 * Las que se JUNTARON pasan al módulo junto: quien tenía cualquiera de las
 * piezas queda con el módulo entero.
 */
export const CLAVES_QUE_SE_JUNTARON: Readonly<Record<string, ClaveModulo>> = {
  notas_debito: 'notas_credito',
  rutas: 'pedidos',
  dashboard_avanzado: 'reportes',
  merma: 'inventario',
  precio_dia: 'inventario',
};

/**
 * Y las que SALIERON sin juntarse con nada: se descartan. Ninguna se miraba
 * por persona (el front no las ofrecía en Permisos), así que descartarlas no le
 * quita nada a nadie. La caja con banco pasó a ser un ajuste de la Caja
 * (`cajaConBanco`), comprar por bulto y vender por pack son para todos, y el
 * horario del alcohol salió del sistema.
 */
export const CLAVES_QUE_SALIERON: readonly string[] = [
  'caja_completa',
  'fraccionamiento',
  'venta_por_pack',
  'restriccion_alcohol',
];

/**
 * La clave de hoy para una clave vieja, o `null` si el módulo salió. Una que no
 * cambió vuelve igual (exista o no: decidir si existe es de quien pregunta).
 */
export function traducirClaveModulo(clave: string): string | null {
  if (CLAVES_QUE_SALIERON.includes(clave)) return null;
  return CLAVES_QUE_SE_JUNTARON[clave] ?? clave;
}

/**
 * Una lista de claves con las viejas traducidas, sin las que salieron y sin
 * repetir, en el orden en que llegaron: `notas_credito` y `notas_debito` dan
 * una sola `notas_credito`.
 */
export function traducirClavesModulo(claves: readonly string[]): string[] {
  const deHoy = claves.map(traducirClaveModulo).filter((clave): clave is string => clave !== null);
  return [...new Set(deHoy)];
}
