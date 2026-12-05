/**
 * EL RECORRIDO: EL TUTORIAL QUE SE HACE SOBRE LAS PANTALLAS DE VERDAD.
 *
 * No es un video ni una pantalla aparte con capturas: se oscurece el sistema,
 * se ilumina UN elemento real (el buscador de Vender, el botón de abrir la
 * caja) y al lado un globo dice qué es y para qué sirve. Diez partes cortas,
 * cada una en su pantalla, que se pueden saltar o hacer al ritmo de cada uno.
 *
 * Acá vive todo lo que se puede probar sin montar nada: el guion, quién ve qué
 * parte, cómo se avanza y se retrocede, dónde se acuerda por dónde iba cada
 * persona y dónde se pone el globo. Lo que toca la pantalla (el velo, el
 * agujero, el globo) vive en `components/recorrido`.
 *
 * TRES REGLAS DEL GUION:
 *
 * 1. Cada paso señala algo que existe. El ancla es el valor de un atributo
 *    `data-recorrido` escrito en la pantalla, y un test lee el código y falla
 *    si alguien renombra o saca el elemento.
 * 2. A cada persona, su recorrido. El cajero no ve Configuración, así que no
 *    se le explica: los pasos se filtran con los mismos permisos del menú.
 * 3. Si el elemento no aparece (la caja está cerrada, la cuenta está vacía, el
 *    módulo se apagó), el globo va al centro sin agujero. Nunca se queda
 *    pegado esperando algo que no va a llegar.
 */

import type { Me } from '../api/types'
import { gruposVisibles } from './menu'
import { puedeVer, puedeVerLaRuta } from './permisos'
import type { Terminos } from './terminologia'
import { un } from './genero-del-termino'

/* ------------------------------------------------------------------------ */
/* Lo que el guion sabe de quien mira                                        */
/* ------------------------------------------------------------------------ */

/** Un cajón del menú (un grupo con título) y las pantallas que esta persona ve adentro. */
export interface CajonDelMenu {
  titulo: string
  items: { to: string; label: string }[]
}

/**
 * LO QUE EL GUION NECESITA SABER PARA DECIDIR Y PARA HABLAR: qué pantallas ve
 * la persona, qué tiene encendido el negocio y cómo se llaman las cosas ahí.
 */
export interface ContextoDelGuion {
  t: Terminos
  /** ¿Puede entrar a esa pantalla? Con la misma regla del menú y del router. */
  ve: (ruta: string) => boolean
  /** ¿Tiene ese módulo? (el permiso de la persona y lo encendido del negocio) */
  puede: (modulo: string) => boolean
  /** ¿El negocio tiene encendido ese módulo? Sin saberlo, no. */
  encendido: (modulo: string) => boolean
  esAdmin: boolean
  /** Hay teclado de verdad: vale la pena nombrar los atajos. */
  conTeclado: boolean
  /**
   * Pantalla de teléfono (bajo `lg`): el menú es un cajón que se abre con un
   * botón y la cuenta del mostrador queda debajo de los productos. El
   * recorrido enseña eso en el celular, y los atajos de teclado en el computador.
   */
  enCelular: boolean
  /** Los cajones del menú que esta persona ve. */
  cajones: CajonDelMenu[]
}

export function contextoDelGuion(input: {
  user: Me | null
  modulosActivos?: string[]
  terminos: Terminos
  conTeclado?: boolean
  enCelular?: boolean
}): ContextoDelGuion {
  const { user, modulosActivos, terminos } = input
  return {
    t: terminos,
    ve: (ruta) => puedeVerLaRuta(user, ruta, modulosActivos),
    puede: (modulo) => puedeVer(user, modulo, modulosActivos),
    encendido: (modulo) => (modulosActivos ?? []).includes(modulo),
    esAdmin: user?.esAdmin === true,
    conTeclado: input.conTeclado ?? true,
    enCelular: input.enCelular ?? false,
    cajones: gruposVisibles(terminos, user, modulosActivos)
      .filter((s) => s.titulo !== undefined)
      .map((s) => ({ titulo: s.titulo as string, items: s.items.map((i) => ({ to: i.to, label: i.label })) })),
  }
}

/* ------------------------------------------------------------------------ */
/* El guion                                                                   */
/* ------------------------------------------------------------------------ */

/** Un texto fijo, o uno que depende de la persona y de la terminología del negocio. */
export type TextoDelGuion = string | ((c: ContextoDelGuion) => string)

export interface PasoDelRecorrido {
  id: string
  /**
   * La pantalla donde se muestra. `null`: donde esté la persona, porque lo que
   * se señala está en todas (el menú y la cabecera).
   */
  ruta: string | null
  /** El valor de `data-recorrido` que se ilumina. `null`: el globo va al centro. */
  ancla: string | null
  /** Otras anclas que se iluminan junto con la principal, como un solo agujero. */
  tambien?: string[]
  titulo: TextoDelGuion
  texto: TextoDelGuion
  /** El título del cajón del menú que se abre mientras dura el paso. */
  abrirGrupo?: string
  /** Lo que se señala está en el menú: en el teléfono, el cajón del menú se abre. */
  enElMenu?: boolean
  /** Otra pantalla que la persona tiene que poder ver: la del ítem del menú que se señala. */
  siVe?: string
  /** Lo que además tiene que cumplirse: un módulo encendido, ser administrador. */
  cuando?: (c: ContextoDelGuion) => boolean
}

export interface ParteDelRecorrido {
  id: string
  titulo: TextoDelGuion
  /** Lo que dura la parte entera, para quien la ve completa. */
  minutos: number
  pasos: PasoDelRecorrido[]
}

/** Lo que se ilumina en el menú, por pantalla. Lo pone `AppLayout` al dibujar cada ítem. */
export const ANCLAS_DEL_MENU: Readonly<Record<string, string>> = {
  '/': 'menu-resumen',
  '/pos': 'menu-vender',
  '/caja': 'menu-caja',
}

/** El ancla del ítem del menú que lleva a esa pantalla, si el recorrido lo señala. */
export function anclaDelMenu(to: string): string | undefined {
  return ANCLAS_DEL_MENU[to]
}

const soloAdmin = (c: ContextoDelGuion) => c.esAdmin
const emite = (c: ContextoDelGuion) => c.encendido('fiscal')

/**
 * EL GUION. Frases cortas, en chileno y de tú, sin guiones: lo lee alguien
 * parado en el mostrador. Lo que dice cada paso se comprobó contra lo que la
 * pantalla hace de verdad; si la pantalla cambia, el texto cambia con ella.
 */
export const PARTES: readonly ParteDelRecorrido[] = [
  {
    id: 'mapa',
    titulo: 'Dónde está cada cosa',
    minutos: 1,
    pasos: [
      {
        // EN EL CELULAR EL MENÚ NO SE VE: está detrás de un botón. Sin este
        // paso, los que siguen muestran un menú que la persona después no
        // sabe cómo abrir. Con el cajón cerrado, a propósito.
        id: 'menu-abrir',
        ruta: null,
        ancla: 'menu-abrir',
        titulo: 'Todo está en el menú',
        texto: 'En el celular el menú se guarda para dejarte espacio. Tócalo aquí para ir a cualquier pantalla.',
        cuando: (c) => c.enCelular,
      },
      {
        id: 'menu-resumen',
        ruta: null,
        ancla: 'menu-resumen',
        siVe: '/',
        enElMenu: true,
        titulo: 'El Resumen es tu inicio',
        texto: 'Aquí ves cómo va el día: lo que vendiste, la caja y lo que te falta por hacer.',
      },
      {
        id: 'menu-vender',
        ruta: null,
        ancla: 'menu-vender',
        siVe: '/pos',
        enElMenu: true,
        titulo: 'Vender es el mostrador',
        texto: (c) => `Es la pantalla que vas a usar todo el día. Tócala cuando llegue ${un(c.t.cliente)}.`,
      },
      {
        id: 'menu-caja',
        ruta: null,
        ancla: 'menu-caja',
        siVe: '/caja',
        enElMenu: true,
        titulo: 'En Caja abres y cierras el día',
        texto: 'Partes con el sencillo y al final cierras contando la plata.',
      },
      {
        id: 'menu-cajones',
        ruta: null,
        ancla: 'menu-cajones',
        enElMenu: true,
        // Uno abierto muestra que un cajón tiene pantallas adentro. Se cierra
        // solo al pasar al paso siguiente y no queda guardado.
        abrirGrupo: 'Dinero',
        cuando: (c) => c.cajones.length > 0,
        titulo: 'Lo demás está ordenado en cajones',
        texto: (c) => resumenDeLosCajones(c),
      },
      {
        id: 'menu-ayuda',
        ruta: null,
        ancla: 'menu-ayuda',
        tambien: ['menu-recorrido'],
        enElMenu: true,
        titulo: 'Si te pierdes, aquí hay ayuda',
        texto: 'Nos escribes con un toque. Y justo arriba vuelves a abrir este tutorial.',
      },
      {
        // La letra va acá y no al final con la Configuración: la usa también el
        // cajero, que no ve Configuración, y a quien le cuesta leer le sirve
        // desde el primer minuto del recorrido.
        id: 'letra',
        ruta: null,
        ancla: 'menu-letra',
        titulo: 'Si te cuesta leer, agranda la letra',
        texto: 'Toca aquí y elige Letra grande. Queda así en este equipo.',
      },
    ],
  },
  {
    id: 'productos',
    titulo: (c) => `Tus ${c.t.producto.pluralMin}`,
    minutos: 2,
    pasos: [
      {
        id: 'productos-nuevo',
        ruta: '/productos',
        ancla: 'productos-nuevo',
        titulo: (c) => `Agrega ${un(c.t.producto)}`,
        texto: 'Con su nombre y su precio basta. El código de barras es opcional: si lo tiene, la pistola lo encuentra.',
      },
      {
        id: 'productos-subir-lista',
        ruta: '/productos',
        ancla: 'productos-subir-lista',
        titulo: '¿Tienes tu lista en Excel?',
        texto: 'Súbela entera de una vez.',
      },
      {
        id: 'productos-buscar',
        ruta: '/productos',
        ancla: 'productos-buscar',
        titulo: 'Para cambiar un precio, búscalo',
        texto: (c) => `Escribe el nombre o el código y toca el ${c.t.producto.min}.`,
      },
      {
        id: 'stock-resumen',
        ruta: '/inventario',
        ancla: 'stock-resumen',
        titulo: (c) => `El stock baja solo con cada ${c.t.venta.min}`,
        texto: 'Si le pones un mínimo, te avisa cuando hay que reponer.',
      },
    ],
  },
  {
    id: 'vender',
    titulo: 'Vender y cobrar',
    minutos: 2,
    pasos: [
      {
        id: 'pos-buscar',
        ruta: '/pos',
        ancla: 'pos-buscar',
        titulo: 'Busca lo que te piden',
        texto: 'Escribe el nombre o pasa el código con la pistola. Con dos letras ya aparece.',
      },
      {
        // EN EL COMPUTADOR, EL TECLADO. Es lo que hace rápido al cajero con
        // pistola, y el panel solo se ve con teclado y pantalla ancha.
        id: 'pos-atajos',
        ruta: '/pos',
        ancla: 'pos-atajos',
        titulo: 'Con el teclado vas más rápido',
        texto: 'Enter agrega, F2 cobra y F4 cambia boleta por factura. Si escribes 6* antes del código, llevas seis. Aquí los tienes siempre.',
        cuando: (c) => !c.enCelular && c.conTeclado,
      },
      {
        id: 'pos-mas-vendidos',
        ruta: '/pos',
        ancla: 'pos-mas-vendidos',
        titulo: 'O tócalo aquí',
        texto: 'Lo que más vendes queda siempre a mano, sin tener que buscarlo.',
      },
      {
        id: 'pos-cuenta',
        ruta: '/pos',
        ancla: 'pos-cuenta',
        titulo: 'Todo va a la cuenta',
        texto: (c) =>
          c.enCelular
            ? 'En el celular queda más abajo: al agregar algo aparece Ver cuenta y cobrar. Ahí cambias la cantidad o lo quitas con la x.'
            : 'Cambia la cantidad con más y menos, ponle un descuento o quítalo con la x.',
      },
      {
        // Sin documentos electrónicos no hay selector: el mostrador dice
        // "Sin boleta electrónica" y la venta sale como comprobante interno.
        id: 'pos-documento',
        ruta: '/pos',
        ancla: 'pos-documento',
        cuando: emite,
        titulo: 'Boleta o factura',
        texto: (c) => `Si no te piden factura, va boleta. La factura va a nombre de ${un(c.t.cliente)} con RUT.`,
      },
      {
        id: 'pos-medios-de-pago',
        ruta: '/pos',
        ancla: 'pos-medios-de-pago',
        titulo: 'Elige cómo paga',
        // Fiado solo aparece para quien puede fiar (ver `lib/fiar-con-permiso`).
        texto: (c) =>
          c.puede('cuenta_corriente')
            ? 'Efectivo, Débito, Crédito, Transferencia o Fiado.'
            : 'Efectivo, Débito, Crédito o Transferencia.',
      },
      {
        // El campo "Paga con" aparece recién con algo en la cuenta y en
        // efectivo: se ilumina el bloque del total, que siempre está.
        id: 'pos-paga-con',
        ruta: '/pos',
        ancla: 'pos-paga-con',
        titulo: 'Si paga en efectivo, anota con cuánto',
        texto: 'Con algo en la cuenta, aquí anotas con cuánto paga y te dice el vuelto.',
      },
      {
        id: 'pos-cobrar',
        ruta: '/pos',
        ancla: 'pos-cobrar',
        titulo: 'Cobra y listo',
        // El F2 ya lo enseña el paso de los atajos, en el computador.
        texto: (c) =>
          emite(c) ? 'Se emite la boleta y la venta queda anotada.' : 'La venta queda anotada y puedes imprimir el comprobante interno.',
      },
    ],
  },
  {
    // La caja abierta y la cerrada muestran cosas distintas: se señala lo que
    // haya, y lo que no está se explica con el globo al centro.
    id: 'caja',
    titulo: 'La caja',
    minutos: 1,
    pasos: [
      {
        id: 'caja-abrir',
        ruta: '/caja',
        ancla: 'caja-abrir',
        titulo: 'Al llegar, abre la caja',
        texto: 'Anota con cuánto sencillo partes.',
      },
      {
        id: 'caja-deberia-haber',
        ruta: '/caja',
        ancla: 'caja-deberia-haber',
        titulo: 'Cuánto debería haber en el cajón',
        texto: 'Lo calcula solo, con las ventas en efectivo y lo que sacas o pones.',
      },
      {
        id: 'caja-movimientos',
        ruta: '/caja',
        ancla: 'caja-movimientos',
        titulo: 'Si sacas o pones plata, anótalo',
        texto: 'Para pagarle al proveedor o cuando traes sencillo. Así la caja cuadra.',
      },
      {
        id: 'caja-cerrar',
        ruta: '/caja',
        ancla: 'caja-cerrar',
        titulo: 'Al final del día, ciérrala contando',
        texto: 'Cuentas la plata del cajón y te dice si cuadró, si faltó o si sobró.',
      },
    ],
  },
  {
    id: 'ventas',
    titulo: (c) => `Mis ${c.t.venta.pluralMin}`,
    minutos: 1,
    pasos: [
      {
        id: 'ventas-filtros',
        ruta: '/ventas',
        ancla: 'ventas-filtros',
        titulo: (c) => `Aquí están todas tus ${c.t.venta.pluralMin}`,
        texto: (c) => `Elige el día arriba, o busca por número, ${c.t.producto.min} o ${c.t.cliente.min}.`,
      },
      {
        // Reimprimir y anular viven en el detalle, que se abre al tocar una
        // venta: no hay nada que iluminar antes de tocarla, así que va dicho
        // acá. Anular NO pide clave: se hace con una nota de crédito.
        id: 'ventas-lista',
        ruta: '/ventas',
        ancla: 'ventas-lista',
        titulo: (c) => `Cada ${c.t.venta.min} con su documento`,
        texto: (c) =>
          [
            emite(c) ? 'Ves su número, quién la hizo y si el SII ya la aceptó.' : 'Ves su número, quién la hizo y el total.',
            c.ve('/notas-credito')
              ? 'Tócala para reimprimirla o anularla con una nota de crédito.'
              : 'Tócala para ver el detalle y reimprimirla.',
          ].join(' '),
      },
    ],
  },
  {
    id: 'stock-y-compras',
    titulo: 'Stock y compras',
    minutos: 1,
    pasos: [
      {
        id: 'stock-reponer',
        ruta: '/inventario',
        ancla: 'stock-reponer',
        titulo: 'Lo que hay que reponer',
        texto: 'Aquí aparece lo que bajó de su mínimo.',
      },
      {
        id: 'stock-mermas',
        ruta: '/inventario',
        ancla: 'stock-mermas',
        cuando: (c) => c.encendido('inventario'),
        titulo: 'Lo que se pierde o se vence',
        texto: 'Anótalo como Merma, en Más de su fila, así el stock no miente. Aquí ves cuánto perdiste.',
      },
      {
        id: 'compras-registrar',
        ruta: '/compras',
        ancla: 'compras-registrar',
        titulo: 'Cuando llega mercadería, anótala',
        texto: 'Subes el XML que te manda el proveedor, o la anotas a mano, y la mercadería entra sola al stock.',
      },
    ],
  },
  {
    id: 'fiado',
    titulo: 'Fiado',
    minutos: 1,
    pasos: [
      {
        id: 'fiado-total',
        ruta: '/fiado',
        ancla: 'fiado-total',
        titulo: 'Quién te debe y cuánto',
        texto: (c) => `Arriba el total, y abajo cada ${c.t.cliente.min} con lo que debe.`,
      },
      {
        id: 'fiado-pago',
        ruta: '/fiado',
        ancla: 'fiado-pago',
        titulo: 'Cuando te pagan, anótalo',
        texto: 'Toca Anotar pago: la deuda baja y el pago queda anotado.',
      },
      {
        id: 'fiado-en-el-mostrador',
        ruta: '/pos',
        ancla: 'pos-medios-de-pago',
        cuando: (c) => c.puede('cuenta_corriente'),
        titulo: 'Para fiar, elige Fiado al cobrar',
        texto: (c) => `Y eliges al ${c.t.cliente.min}: queda anotado en su fiado.`,
      },
    ],
  },
  {
    id: 'gastos-y-reportes',
    titulo: 'Gastos y reportes',
    minutos: 1,
    pasos: [
      {
        id: 'gastos-anotar',
        ruta: '/gastos',
        ancla: 'gastos-anotar',
        titulo: 'Anota los gastos del local',
        texto: 'Luz, agua, arriendo, sueldos. Así sabes en qué se va la plata.',
      },
      {
        id: 'reportes-periodo',
        ruta: '/reportes',
        ancla: 'reportes-periodo',
        titulo: 'Cuánto vendiste y cuánto te dejó',
        texto: (c) =>
          `Elige el mes o las fechas. Abajo ves lo vendido, lo que más sale y cuánto te deja cada ${c.t.producto.min}.`,
      },
    ],
  },
  {
    // Usuarios es solo del administrador (la ruta lleva `soloAdmin` en App).
    id: 'equipo',
    titulo: 'Tu equipo',
    minutos: 1,
    pasos: [
      {
        id: 'usuarios-nuevo',
        ruta: '/usuarios',
        ancla: 'usuarios-nuevo',
        cuando: soloAdmin,
        titulo: 'Agrega a quien atiende',
        texto: 'Cada persona con su usuario y su clave. Así sabes quién vendió qué.',
      },
      {
        id: 'usuarios-lista',
        ruta: '/usuarios',
        ancla: 'usuarios-lista',
        cuando: soloAdmin,
        titulo: 'Elige qué puede hacer',
        texto: 'Al crearla eliges: Vender y cobrar, Encargado o Administrador. Después lo cambias en Permisos.',
      },
      {
        // La clave de un administrador se pide en la caja (reabrir un cierre,
        // y en la caja completa, mover la plata del mostrador o desactivar una
        // cuenta). No hay un solo lugar que señalar: va al centro.
        id: 'clave-de-administrador',
        ruta: '/usuarios',
        ancla: null,
        cuando: soloAdmin,
        titulo: 'Lo delicado pide la clave de administrador',
        texto: 'Por ejemplo, reabrir un cierre de caja. Así nadie lo hace a escondidas.',
      },
    ],
  },
  {
    id: 'negocio',
    titulo: 'Tu negocio y el SII',
    minutos: 1,
    pasos: [
      {
        id: 'config-negocio',
        ruta: '/configuracion',
        ancla: 'config-negocio',
        titulo: 'Tus datos',
        texto: (c) =>
          emite(c)
            ? 'Nombre, RUT y dirección. Salen en la boleta.'
            : 'Nombre, RUT y dirección. El nombre y la dirección salen en el ticket.',
      },
      {
        id: 'config-sii',
        ruta: '/configuracion',
        ancla: 'config-sii',
        titulo: 'La boleta electrónica',
        texto: 'Tu certificado digital y tus folios. Te guiamos paso a paso.',
      },
    ],
  },
]

/* ------------------------------------------------------------------------ */
/* El recorrido de cada persona                                               */
/* ------------------------------------------------------------------------ */

export interface PasoVisible {
  id: string
  /** Desde 1, dentro de su parte. */
  numero: number
  ruta: string | null
  ancla: string | null
  tambien: string[]
  titulo: string
  texto: string
  abrirGrupo?: string
  enElMenu: boolean
}

export interface ParteVisible {
  id: string
  /** Desde 1, entre las partes que esta persona ve. */
  numero: number
  titulo: string
  minutos: number
  pasos: PasoVisible[]
}

const resolver = (texto: TextoDelGuion, c: ContextoDelGuion) => (typeof texto === 'function' ? texto(c) : texto)

function pasoCorresponde(paso: PasoDelRecorrido, c: ContextoDelGuion): boolean {
  if (paso.ruta !== null && !c.ve(paso.ruta)) return false
  if (paso.siVe !== undefined && !c.ve(paso.siVe)) return false
  return paso.cuando === undefined || paso.cuando(c)
}

/**
 * EL RECORRIDO DE ESTA PERSONA: solo los pasos de lo que puede ver, numerados
 * de nuevo, y sin las partes que quedaron vacías. Al cajero le queda un
 * recorrido de unos cinco minutos; al dueño con todo encendido, el entero.
 *
 * Los minutos de una parte recortada bajan en proporción, y nunca a menos de uno.
 */
export function partesPara(c: ContextoDelGuion, partes: readonly ParteDelRecorrido[] = PARTES): ParteVisible[] {
  const visibles: ParteVisible[] = []
  for (const parte of partes) {
    const pasos = parte.pasos.filter((p) => pasoCorresponde(p, c))
    if (pasos.length === 0) continue
    visibles.push({
      id: parte.id,
      numero: visibles.length + 1,
      titulo: resolver(parte.titulo, c),
      minutos: Math.max(1, Math.round((parte.minutos * pasos.length) / parte.pasos.length)),
      pasos: pasos.map((p, i) => ({
        id: p.id,
        numero: i + 1,
        ruta: p.ruta,
        ancla: p.ancla,
        tambien: p.tambien ?? [],
        titulo: resolver(p.titulo, c),
        texto: resolver(p.texto, c),
        ...(p.abrirGrupo !== undefined ? { abrirGrupo: p.abrirGrupo } : {}),
        enElMenu: p.enElMenu === true,
      })),
    })
  }
  return visibles
}

/** "a", "a y b", "a, b y c". */
export function enumerar(cosas: readonly string[]): string {
  if (cosas.length <= 1) return cosas.join('')
  return `${cosas.slice(0, -1).join(', ')} y ${cosas[cosas.length - 1]}`
}

/**
 * CÓMO SE NOMBRA CADA PANTALLA AL CONTAR QUÉ HAY EN LOS CAJONES, y en qué
 * orden: primero lo de todos los días. Lo que no está acá (los módulos de
 * rubro) se nombra con su propio rótulo del menú.
 */
const PALABRA_DEL_CAJON: Readonly<Record<string, (t: Terminos) => string>> = {
  '/ventas': (t) => `tus ${t.venta.pluralMin}`,
  '/gastos': () => 'gastos',
  '/fiado': () => 'fiado',
  '/reportes': () => 'reportes',
  '/compras': () => 'compras',
  '/proveedores': () => 'proveedores',
  '/productos': (t) => t.producto.pluralMin,
  '/inventario': () => 'stock',
  '/clientes': (t) => t.cliente.pluralMin,
  '/promociones': () => 'promociones',
  '/precio-del-dia': () => 'cambiar precios',
  '/notas-credito': () => 'notas de crédito',
  '/despacho': (t) => t.remito.pluralMin,
  '/notas-debito': () => 'notas de débito',
}
const ORDEN_DEL_CAJON = Object.keys(PALABRA_DEL_CAJON)

/**
 * QUÉ HAY EN LOS CAJONES QUE ESTA PERSONA VE, en una línea por cajón y con lo
 * más usado primero: "Dinero: tus ventas, gastos, fiado y reportes." Hasta
 * cuatro por cajón: la lista entera de un rubro completo no cabe en un globo.
 */
export function resumenDeLosCajones(c: ContextoDelGuion, tope = 4): string {
  const lugar = (to: string) => {
    const i = ORDEN_DEL_CAJON.indexOf(to)
    return i === -1 ? ORDEN_DEL_CAJON.length : i
  }
  return c.cajones
    .filter((cajon) => cajon.items.length > 0)
    .map((cajon) => {
      const palabras = [...cajon.items]
        .sort((a, b) => lugar(a.to) - lugar(b.to))
        .slice(0, tope)
        .map((i) => PALABRA_DEL_CAJON[i.to]?.(c.t) ?? i.label.charAt(0).toLowerCase() + i.label.slice(1))
      return `${cajon.titulo}: ${enumerar(palabras)}.`
    })
    .join(' ')
}

/**
 * LO QUE TARDA UN PASO: leer dos frases, mirar lo iluminado y tocar Siguiente.
 * Los minutos se cuentan por pasos y no sumando los de cada parte: redondear
 * parte por parte inflaba el total (el dueño veía "12 minutos" para lo que se
 * hace en nueve).
 */
export const SEGUNDOS_POR_PASO = 15

function minutosDePasos(pasos: number): number {
  return pasos <= 0 ? 0 : Math.max(1, Math.round((pasos * SEGUNDOS_POR_PASO) / 60))
}

/** Lo que dura el recorrido entero de esta persona. */
export function minutosDelRecorrido(partes: readonly ParteVisible[]): number {
  return minutosDePasos(partes.reduce((suma, p) => suma + p.pasos.length, 0))
}

/**
 * EL TEXTO DE LA BIENVENIDA, con los minutos de VERDAD de esta persona y solo
 * lo que su recorrido enseña: al cajero no se le promete cargar productos.
 */
export function textoDeLaBienvenida(partes: readonly ParteVisible[], t: Terminos): string {
  const tiene = (id: string) => partes.some((p) => p.id === id)
  const cosas = [
    tiene('vender') ? 'a vender' : null,
    tiene('caja') ? 'a cerrar la caja' : null,
    tiene('productos') ? `a cargar tus ${t.producto.pluralMin}` : null,
  ].filter((c): c is string => c !== null)
  const minutos = minutosDelRecorrido(partes)
  const aprendes = cosas.length > 0 ? `Aprendes ${enumerar(cosas)}` : 'Aprendes lo principal'
  return `Son ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}, en partes cortas. ${aprendes}, a tu ritmo y sin que nadie tenga que explicártelo.`
}

/* ------------------------------------------------------------------------ */
/* Dónde se acuerda por dónde iba cada persona                                */
/* ------------------------------------------------------------------------ */

/**
 * - `nuevo`: nunca se lo ofrecimos, o nunca contestó.
 * - `saltado`: dijo "Ahora no" o "Saltar el tutorial". No se vuelve a ofrecer.
 * - `en_curso`: lo empezó y no lo terminó. El menú lo retoma donde quedó.
 * - `terminado`: lo vio entero.
 */
export type EstadoGuardado = 'nuevo' | 'saltado' | 'en_curso' | 'terminado'

export interface EstadoDelRecorrido {
  v: 1
  estado: EstadoGuardado
  /** La parte donde va (el id), o `null` si no empezó. */
  parte: string | null
  /** El paso dentro de la parte, desde 0. */
  paso: number
  /** Las partes que vio enteras. */
  hechas: string[]
}

export const RECORRIDO_NUEVO: EstadoDelRecorrido = { v: 1, estado: 'nuevo', parte: null, paso: 0, hechas: [] }

/**
 * Por negocio Y por persona, en este equipo: el dueño que ya lo vio no hace
 * que se le deje de ofrecer al cajero que entra mañana en el mismo computador.
 */
export function claveDelRecorrido(tenantId: string, usuarioId: string): string {
  return `gestio.recorrido.${tenantId}.${usuarioId}`
}

type Almacen = Pick<Storage, 'getItem' | 'setItem'>

const ESTADOS: readonly EstadoGuardado[] = ['nuevo', 'saltado', 'en_curso', 'terminado']

/**
 * Por dónde iba. Cualquier problema con el almacenamiento (modo incógnito, un
 * valor que no es JSON, una versión que no conocemos) cuenta como `nuevo`.
 *
 * Con el estado bien y la posición rota, se respeta el estado y se arranca la
 * posición de cero: a quien dijo "Ahora no" no se le vuelve a ofrecer por un
 * número mal guardado.
 */
export function leerRecorrido(almacen: Almacen | null | undefined, tenantId: string, usuarioId: string): EstadoDelRecorrido {
  try {
    const crudo = almacen?.getItem(claveDelRecorrido(tenantId, usuarioId))
    if (!crudo) return RECORRIDO_NUEVO
    const valor: unknown = JSON.parse(crudo)
    if (typeof valor !== 'object' || valor === null) return RECORRIDO_NUEVO
    const v = valor as Partial<Record<keyof EstadoDelRecorrido, unknown>>
    if (v.v !== 1 || !ESTADOS.includes(v.estado as EstadoGuardado)) return RECORRIDO_NUEVO
    const paso = typeof v.paso === 'number' && Number.isInteger(v.paso) && v.paso >= 0 ? v.paso : 0
    return {
      v: 1,
      estado: v.estado as EstadoGuardado,
      parte: typeof v.parte === 'string' ? v.parte : null,
      paso: typeof v.parte === 'string' ? paso : 0,
      hechas: Array.isArray(v.hechas) ? v.hechas.filter((h): h is string => typeof h === 'string') : [],
    }
  } catch {
    return RECORRIDO_NUEVO
  }
}

/** Lo guarda. Sin almacenamiento vale para esta visita, y no rompe nada. */
export function guardarRecorrido(
  almacen: Almacen | null | undefined,
  tenantId: string,
  usuarioId: string,
  estado: EstadoDelRecorrido,
): void {
  try {
    almacen?.setItem(claveDelRecorrido(tenantId, usuarioId), JSON.stringify(estado))
  } catch {
    /* sin almacenamiento, se acuerda hasta que se cierre la pestaña */
  }
}

/** Solo a quien nunca contestó: el que dijo "Ahora no" lo tiene en el menú. */
export function debeOfrecerse(estado: EstadoDelRecorrido): boolean {
  return estado.estado === 'nuevo'
}

/**
 * ¿Está a la vista la tarjeta "Anota estos datos para entrar mañana"? Sale
 * recién creado el negocio y se va cuando dice que ya los anotó. Mientras
 * está, la bienvenida espera: esos datos importan más, y un aviso encima del
 * otro no se lee.
 *
 * Es la misma clave y la misma regla que usa `components/DatosParaEntrar`.
 */
export const CLAVE_DE_LOS_DATOS_PARA_ENTRAR = 'gestio.datos.para.entrar'

export function hayDatosParaEntrar(almacen: Pick<Storage, 'getItem'> | null | undefined): boolean {
  try {
    const crudo = almacen?.getItem(CLAVE_DE_LOS_DATOS_PARA_ENTRAR)
    if (!crudo) return false
    const valor: unknown = JSON.parse(crudo)
    return typeof valor === 'object' && valor !== null && Boolean((valor as { empresa?: unknown }).empresa)
  } catch {
    return false
  }
}

/* ------------------------------------------------------------------------ */
/* Avanzar y retroceder                                                       */
/* ------------------------------------------------------------------------ */

/** Desde el principio. */
export function empezarDesdeCero(partes: readonly ParteVisible[]): EstadoDelRecorrido {
  return { v: 1, estado: 'en_curso', parte: partes[0]?.id ?? null, paso: 0, hechas: [] }
}

/**
 * LA POSICIÓN, CON LO QUE ESTA PERSONA VE HOY. Si le sacaron un módulo desde
 * la última vez, la parte donde iba puede ya no estar: sigue en la primera que
 * no vio entera. Y un paso que ya no existe se corre al último que queda.
 */
export function normalizar(estado: EstadoDelRecorrido, partes: readonly ParteVisible[]): EstadoDelRecorrido {
  if (estado.estado !== 'en_curso') return estado
  const parte = partes.find((p) => p.id === estado.parte)
  if (parte !== undefined) {
    const paso = Math.min(Math.max(0, estado.paso), parte.pasos.length - 1)
    return paso === estado.paso ? estado : { ...estado, paso }
  }
  const siguiente = partes.find((p) => !estado.hechas.includes(p.id)) ?? partes[0]
  return { ...estado, parte: siguiente?.id ?? null, paso: 0 }
}

/** Dónde está parado: la parte, el paso y sus lugares en la lista. `null` si no está en curso. */
export function pasoActual(
  estado: EstadoDelRecorrido,
  partes: readonly ParteVisible[],
): { parte: ParteVisible; paso: PasoVisible; indiceDeParte: number; indiceDePaso: number } | null {
  if (estado.estado !== 'en_curso') return null
  const indiceDeParte = partes.findIndex((p) => p.id === estado.parte)
  if (indiceDeParte === -1) return null
  const parte = partes[indiceDeParte]
  const paso = parte.pasos[estado.paso]
  if (paso === undefined) return null
  return { parte, paso, indiceDeParte, indiceDePaso: estado.paso }
}

/** Dónde está, con la posición ya acomodada a lo que esta persona ve hoy. */
const donde = (estado: EstadoDelRecorrido, partes: readonly ParteVisible[]) => pasoActual(normalizar(estado, partes), partes)

/** El que sigue. Después del último, el recorrido queda terminado. */
export function siguiente(estado: EstadoDelRecorrido, partes: readonly ParteVisible[]): EstadoDelRecorrido {
  const actual = donde(estado, partes)
  if (actual === null) return estado
  const { parte, indiceDeParte, indiceDePaso } = actual
  if (indiceDePaso < parte.pasos.length - 1) return { ...estado, parte: parte.id, paso: indiceDePaso + 1 }
  const hechas = estado.hechas.includes(parte.id) ? estado.hechas : [...estado.hechas, parte.id]
  const proxima = partes[indiceDeParte + 1]
  if (proxima === undefined) return { v: 1, estado: 'terminado', parte: null, paso: 0, hechas }
  return { ...estado, parte: proxima.id, paso: 0, hechas }
}

/** El de antes. En el primero de todos, se queda donde está. */
export function anterior(estado: EstadoDelRecorrido, partes: readonly ParteVisible[]): EstadoDelRecorrido {
  const actual = donde(estado, partes)
  if (actual === null) return estado
  const { parte, indiceDeParte, indiceDePaso } = actual
  if (indiceDePaso > 0) return { ...estado, parte: parte.id, paso: indiceDePaso - 1 }
  const previa = partes[indiceDeParte - 1]
  if (previa === undefined) return { ...estado, parte: parte.id, paso: 0 }
  return { ...estado, parte: previa.id, paso: previa.pasos.length - 1 }
}

/** ¿Es el primero de todos? (el "Atrás" no tiene adónde ir) */
export function esElPrimerPaso(estado: EstadoDelRecorrido, partes: readonly ParteVisible[]): boolean {
  const actual = donde(estado, partes)
  return actual !== null && actual.indiceDeParte === 0 && actual.indiceDePaso === 0
}

/** ¿Es el último de todos? (el botón dice "Terminar") */
export function esElUltimoPaso(estado: EstadoDelRecorrido, partes: readonly ParteVisible[]): boolean {
  const actual = donde(estado, partes)
  return (
    actual !== null &&
    actual.indiceDeParte === partes.length - 1 &&
    actual.indiceDePaso === actual.parte.pasos.length - 1
  )
}

const totalDePasos = (partes: readonly ParteVisible[]) => partes.reduce((s, p) => s + p.pasos.length, 0)

/** Cuánto lleva, de 0 a 100, contando el paso que está mirando. */
export function avanceEnPorcentaje(estado: EstadoDelRecorrido, partes: readonly ParteVisible[]): number {
  if (estado.estado === 'terminado') return 100
  const actual = donde(estado, partes)
  const total = totalDePasos(partes)
  if (actual === null || total === 0) return 0
  const antes = partes.slice(0, actual.indiceDeParte).reduce((s, p) => s + p.pasos.length, 0)
  return Math.round(((antes + actual.indiceDePaso + 1) / total) * 100)
}

/** Lo que le queda, en minutos enteros. Sin empezar, el recorrido entero. */
export function minutosQueQuedan(estado: EstadoDelRecorrido, partes: readonly ParteVisible[]): number {
  if (estado.estado === 'terminado') return 0
  const actual = donde(estado, partes)
  if (actual === null) return minutosDelRecorrido(partes)
  const { parte, indiceDeParte, indiceDePaso } = actual
  const quedanEnEsta = parte.pasos.length - indiceDePaso
  const quedanDespues = partes.slice(indiceDeParte + 1).reduce((suma, p) => suma + p.pasos.length, 0)
  return Math.max(1, minutosDePasos(quedanEnEsta + quedanDespues))
}

/** "Parte 3 de 10 · Vender y cobrar" y "Paso 2 de 7". */
export function etiquetaDelPaso(
  estado: EstadoDelRecorrido,
  partes: readonly ParteVisible[],
): { parte: string; paso: string } | null {
  const actual = donde(estado, partes)
  if (actual === null) return null
  const { parte, indiceDeParte, indiceDePaso } = actual
  return {
    parte: `Parte ${indiceDeParte + 1} de ${partes.length} · ${parte.titulo}`,
    paso: `Paso ${indiceDePaso + 1} de ${parte.pasos.length}`,
  }
}

/* ------------------------------------------------------------------------ */
/* Dónde se pone el globo                                                     */
/* ------------------------------------------------------------------------ */

/** Un rectángulo de pantalla, como el de `getBoundingClientRect`. */
export interface Rect {
  top: number
  left: number
  width: number
  height: number
}

export interface Medida {
  ancho: number
  alto: number
}

export type LadoDelGlobo = 'abajo' | 'arriba' | 'derecha' | 'izquierda' | 'encima' | 'centro'

const entre = (valor: number, minimo: number, maximo: number) => Math.min(Math.max(valor, minimo), Math.max(minimo, maximo))

/**
 * DÓNDE VA EL GLOBO: abajo de lo iluminado si cabe, si no arriba, si no a la
 * derecha, si no a la izquierda. Si no cabe en ningún lado (lo iluminado es
 * casi la pantalla entera), encima, sin salirse de la pantalla. Sin nada
 * iluminado, al centro.
 */
export function lugarDelGlobo(
  ancla: Rect | null,
  globo: Medida,
  pantalla: Medida,
  margen = 12,
): { top: number; left: number; lado: LadoDelGlobo } {
  const maxTop = pantalla.alto - margen - globo.alto
  const maxLeft = pantalla.ancho - margen - globo.ancho
  if (ancla === null) {
    return {
      top: Math.round(entre((pantalla.alto - globo.alto) / 2, margen, maxTop)),
      left: Math.round(entre((pantalla.ancho - globo.ancho) / 2, margen, maxLeft)),
      lado: 'centro',
    }
  }
  const abajo = ancla.top + ancla.height
  const derecha = ancla.left + ancla.width
  const centradoEnX = Math.round(entre(ancla.left + ancla.width / 2 - globo.ancho / 2, margen, maxLeft))
  const centradoEnY = Math.round(entre(ancla.top + ancla.height / 2 - globo.alto / 2, margen, maxTop))

  if (abajo + margen + globo.alto <= pantalla.alto - margen) {
    return { top: Math.round(abajo + margen), left: centradoEnX, lado: 'abajo' }
  }
  if (ancla.top - margen - globo.alto >= margen) {
    return { top: Math.round(ancla.top - margen - globo.alto), left: centradoEnX, lado: 'arriba' }
  }
  if (derecha + margen + globo.ancho <= pantalla.ancho - margen) {
    return { top: centradoEnY, left: Math.round(derecha + margen), lado: 'derecha' }
  }
  if (ancla.left - margen - globo.ancho >= margen) {
    return { top: centradoEnY, left: Math.round(ancla.left - margen - globo.ancho), lado: 'izquierda' }
  }
  return { top: Math.round(entre(abajo + margen, margen, maxTop)), left: centradoEnX, lado: 'encima' }
}

/**
 * EL AGUJERO DEL VELO: lo que ocupan juntas todas las piezas iluminadas, con
 * un poco de aire alrededor y recortado a la pantalla. `null` si no hay nada
 * visible (sin piezas, o todas fuera de la pantalla).
 */
export function huecoDe(rects: readonly Rect[], pantalla: Medida, relleno = 6, borde = 4): Rect | null {
  const conTamano = rects.filter((r) => r.width > 0 && r.height > 0)
  if (conTamano.length === 0) return null
  const top = Math.max(Math.min(...conTamano.map((r) => r.top)) - relleno, borde)
  const left = Math.max(Math.min(...conTamano.map((r) => r.left)) - relleno, borde)
  const bottom = Math.min(Math.max(...conTamano.map((r) => r.top + r.height)) + relleno, pantalla.alto - borde)
  const right = Math.min(Math.max(...conTamano.map((r) => r.left + r.width)) + relleno, pantalla.ancho - borde)
  if (right - left < 1 || bottom - top < 1) return null
  return { top: Math.round(top), left: Math.round(left), width: Math.round(right - left), height: Math.round(bottom - top) }
}

/**
 * EN EL TELÉFONO EL GLOBO ES UNA HOJA PEGADA A UN BORDE: abajo, salvo que tape
 * lo iluminado. Ahí sube, si arriba cabe; y si no cabe en ninguno de los dos,
 * va donde queda más lugar libre.
 */
export function ladoDeLaHoja(hueco: Rect | null, altoDeLaHoja: number, altoDeLaPantalla: number): 'abajo' | 'arriba' {
  if (hueco === null) return 'abajo'
  const abajoDelHueco = hueco.top + hueco.height
  if (abajoDelHueco <= altoDeLaPantalla - altoDeLaHoja) return 'abajo'
  if (hueco.top >= altoDeLaHoja) return 'arriba'
  return hueco.top > altoDeLaPantalla - abajoDelHueco ? 'arriba' : 'abajo'
}
