/**
 * QUÉ LE FALTA AL NEGOCIO QUE RECIÉN ENTRA.
 *
 * No hay pantalla de registro ni asistente de alta: el comerciante entra por
 * primera vez y se encuentra el sistema entero, vacío, sin nada que le diga por
 * dónde empezar. Esto es esa guía, y vive en el Resumen porque es donde cae.
 *
 * Tres reglas que la hacen útil en vez de molesta:
 *
 * 1. SE APAGA SOLA. Cuando no queda ningún paso, no se muestra nada. Nadie
 *    tiene que cerrarla ni "marcar como completado".
 * 2. LO OBLIGATORIO PRIMERO. Cargar productos y vender es lo que hace funcionar
 *    el sistema; el RUT y la emisión al SII son otra cosa, y van después.
 * 3. NO INVENTA URGENCIA. El paso del SII solo aparece si el negocio tiene
 *    encendida la emisión electrónica. Al que vende con boleta de papel no se
 *    le pone una tarea pendiente que no le corresponde.
 *
 * La preparación de la emisión es la única excepción a "se apaga sola": no
 * todos van a emitir, así que se PREGUNTA, y el que no emite la descarta.
 */

import type { PreparacionFiscal } from '../api/preparacion-fiscal'
import { enlaceAlPaso, listaParaEncender, loQueFaltaParaEmitir } from './preparacion-fiscal'

export interface EstadoDelNegocio {
  /**
   * Cuántos productos tiene cargados. `null` = no se sabe (todavía no contestó,
   * o esta persona no puede preguntarlo), y sin saber no se pide cargarlos.
   */
  productos: number | null
  /** Cuántas ventas hizo (de cualquier tipo). `null` = no se sabe, como arriba. */
  ventas: number | null
  /** El RUT del negocio, o `null` si todavía no lo cargó. */
  rutNegocio: string | null
  /**
   * El RUT de los datos fiscales (pestaña SII), o `null` si no están. Opcional
   * para no romper a quien no lo sabe todavía.
   */
  rutEmisor?: string | null
  /** `true` si el SII ya confirmó ese RUT. */
  rutConfirmado: boolean
  /** `true` si el negocio tiene encendida la emisión electrónica. */
  emiteConSii: boolean
  /**
   * Lo que contestó `GET /fiscal/preparacion`. `null` o ausente = no se sabe
   * (todavía no contestó, o este usuario no puede preguntarlo), y sin saber no
   * se inventa ningún paso.
   */
  preparacionFiscal?: PreparacionFiscal | null
  /** `true` si el comerciante dijo que no emite y descartó el paso de la emisión. */
  emisionDescartada?: boolean
  /**
   * Lo que contestó al registrarse a "¿Vas a emitir tus boletas y facturas
   * desde HiGestio?" (24-10-2026). `true`: la emisión es un pendiente que no se
   * descarta, porque él mismo dijo que la quiere. `false`: no se le vuelve a
   * preguntar, ya contestó. `null` o ausente: no pasó por las preguntas (los
   * negocios de antes), y se pregunta como siempre.
   */
  dijoQueEmite?: boolean | null
  /**
   * Cuántas personas activas tiene el negocio (19-10-2026). `null` o ausente =
   * no se sabe (solo el administrador lo puede preguntar), y sin saber no se pide.
   */
  personas?: number | null
  /** `true` si dijo que atiende solo y descartó el paso de agregar a alguien. */
  personasDescartado?: boolean
  /** Si la caja del local está abierta. `null` o ausente = no se sabe. */
  cajaAbierta?: boolean | null
}

export interface PasoPendiente {
  clave: 'productos' | 'caja' | 'venta' | 'personas' | 'rut' | 'emision' | 'sii'
  titulo: string
  detalle: string
  /** A dónde lleva el paso. */
  ruta: string
  /** El texto del enlace. */
  accion: string
  /** Se puede descartar: es una pregunta, no una tarea obligatoria. */
  descartable?: boolean
}

/**
 * Los pasos que le faltan, en el orden en que conviene hacerlos. Lista vacía =
 * el negocio ya está en marcha y no hay nada que mostrar.
 *
 * `terminoProducto` viene de la terminología del tenant: una verdulería no
 * carga "productos", carga "artículos" o lo que haya configurado.
 */
export function pasosPendientes(
  estado: EstadoDelNegocio,
  terminoProducto = 'productos',
): PasoPendiente[] {
  const pasos: PasoPendiente[] = []

  // UN CERO QUE NO SE SABE NO ES UN CERO. Al que no puede ver el catálogo
  // (Resumen y Gastos, por ejemplo) la lista le llegaba vacía y esto le decía
  // "Carga tus productos" con el catálogo lleno: el mismo cero inventado que
  // las fichas de abajo ya no muestran.
  if (estado.productos === 0) {
    pasos.push({
      clave: 'productos',
      titulo: `Carga tus ${terminoProducto}`,
      detalle: `Sin ${terminoProducto} el mostrador no tiene qué vender. Puedes cargarlos de a uno o subir una planilla.`,
      ruta: '/productos',
      accion: 'Ir al catálogo',
    })
  }

  // LA CAJA ANTES DE LA PRIMERA VENTA (19-10-2026): sin abrirla, el mostrador
  // avisa que está cerrada y el efectivo del día no tiene dónde quedar
  // anotado. Solo mientras no ha vendido nada: después ya sabe cómo es.
  if (estado.productos !== null && estado.productos > 0 && estado.ventas === 0 && estado.cajaAbierta === false) {
    pasos.push({
      clave: 'caja',
      titulo: 'Abre la caja',
      detalle: 'Cuenta la plata con que partes el día. Así, al cerrar, el sistema te dice si cuadra.',
      ruta: '/caja',
      accion: 'Ir a Caja',
    })
  }

  // La primera venta va DESPUÉS de tener qué vender: ponerla antes sería
  // mandarlo a una pantalla donde no puede hacer nada.
  if (estado.productos !== null && estado.productos > 0 && estado.ventas === 0) {
    pasos.push({
      clave: 'venta',
      titulo: 'Haz tu primera venta',
      detalle: 'Es la prueba de que todo quedó andando: el cobro, el vuelto y el ticket.',
      ruta: '/pos',
      accion: 'Abrir el mostrador',
    })
  }

  // QUIEN ATIENDE, CON SU PROPIO USUARIO (19-10-2026): si el cajero entra con
  // la cuenta del dueño, la bitácora y el descuadre de caja dicen que todo lo
  // hizo el dueño. Se puede descartar: hay negocios que atiende uno solo.
  if (estado.personas === 1 && estado.personasDescartado !== true) {
    pasos.push({
      clave: 'personas',
      titulo: 'Agrega a quien atiende',
      detalle: 'Cada persona entra con su usuario: así sabes quién vendió, quién cerró la caja y si le cuadró.',
      ruta: '/usuarios',
      accion: 'Ir a Usuarios',
      descartable: true,
    })
  }

  /**
   * LOS DATOS FISCALES SE PIDEN UNA VEZ. Con el paso de la emisión llevando a
   * "Datos fiscales" (RUT, razón social, dirección), la lista pedía además
   * "Carga el RUT de tu negocio" y "Comprueba tu RUT con el SII": tres
   * renglones para la misma tarea, y el comerciante no sabía por cuál empezar.
   * Ahí manda el de la emisión; si contesta "No emito", el del RUT vuelve,
   * porque el RUT igual va en el ticket.
   */
  const emision = pasoDeLaEmision(estado)
  const emisionPideDatosFiscales = emision !== null && emision.ruta === enlaceAlPaso('emisor')

  // EL RUT YA ESTÁ SI ESTÁ EN CUALQUIERA DE LOS DOS LADOS. Al que puso en marcha
  // el SII antes de llenar "Mi negocio" se le pedía "Carga el RUT de tu negocio"
  // todos los días, con los documentos ya saliendo con ese RUT.
  if (estado.rutNegocio === null && !estado.rutEmisor && !emisionPideDatosFiscales) {
    pasos.push({
      clave: 'rut',
      titulo: 'Carga el RUT de tu negocio',
      detalle:
        'Va en el ticket y lo vas a necesitar el día que emitas boletas o facturas electrónicas. Para vender no hace falta.',
      ruta: '/configuracion',
      accion: 'Ir a Configuración',
    })
  }

  if (emision !== null) pasos.push(emision)

  // Solo al que de verdad va a emitir. Al que vende con boleta de papel esto no
  // le corresponde, y ponérselo como pendiente es inventarle un problema.
  if (estado.emiteConSii && estado.rutNegocio !== null && !estado.rutConfirmado && !emisionPideDatosFiscales) {
    pasos.push({
      clave: 'sii',
      titulo: 'Comprueba tu RUT con el SII',
      detalle:
        'Confirma que el SII te reconoce como emisor electrónico. Si todavía no te tiene, lo revisamos por ti cada semana.',
      ruta: '/configuracion',
      accion: 'Comprobar ahora',
    })
  }

  return pasos
}

/**
 * CUÁNTOS HAY, SI SE SABE.
 *
 * El Resumen resuelve con una lista vacía lo que la persona no puede preguntar
 * (así no llena la consola de 403), y esa lista vacía NO es un cero: el
 * catálogo puede estar lleno. Sin permiso, o sin respuesta todavía, es `null`.
 */
export function cuantosSiSeSabe(sePuedePreguntar: boolean, lista: readonly unknown[] | null | undefined): number | null {
  if (!sePuedePreguntar || lista == null) return null
  return lista.length
}

/**
 * SOLO LOS PASOS QUE ESTA PERSONA PUEDE HACER.
 *
 * Cada paso lleva a una pantalla, y un paso que lleva a una pantalla donde la
 * persona no puede entrar es una puerta que le contesta "no tienes acceso". Al
 * cajero le aparecía "Carga el RUT de tu negocio" con el botón a Configuración,
 * que es del dueño. `puedeIr` recibe la ruta sin la consulta ni el ancla
 * (`/configuracion?paso=folios#sii` se pregunta como `/configuracion`).
 */
export function pasosQuePuedeHacer(
  pasos: PasoPendiente[],
  puedeIr: (ruta: string) => boolean,
): PasoPendiente[] {
  return pasos.filter((paso) => puedeIr(paso.ruta.split(/[?#]/)[0]))
}

/**
 * EL PASO DE LA EMISIÓN, que cambia según en qué está el negocio.
 *
 * - Con la emisión ENCENDIDA y algo pendiente no es una pregunta: sus ventas
 *   están saliendo sin documento. Dice lo primero que falta y no se descarta.
 * - Con la emisión APAGADA se pregunta si va a emitir, porque no todos emiten.
 *   El que no, lo descarta y no vuelve a aparecer.
 * - Con todo listo pero apagada, lo único que queda es encenderla.
 *
 * Los primeros pasos no nombraban ni el certificado ni los folios: el
 * comerciante se enteraba de que existían el día que intentaba emitir.
 */
function pasoDeLaEmision(estado: EstadoDelNegocio): PasoPendiente | null {
  const preparacion = estado.preparacionFiscal
  if (!preparacion) return null

  const lista = listaParaEncender(preparacion)
  if (estado.emiteConSii) {
    if (lista) return null
    const [primero] = loQueFaltaParaEmitir(preparacion)
    return {
      clave: 'emision',
      titulo: primero ? `Te falta ${primero.queHacer} para emitir` : 'Revisa lo que falta para emitir',
      detalle:
        'Tienes la emisión encendida, pero sin esto las ventas se cobran y quedan sin boleta ni factura electrónica.',
      ruta: enlaceAlPaso(primero?.paso ?? 'emisor'),
      accion: 'Completar ahora',
    }
  }

  // EL QUE DIJO QUE EMITE AL REGISTRARSE: no es una pregunta, ya la contestó.
  // Lo que falta queda a la vista hasta que lo termine.
  if (estado.dijoQueEmite === true) {
    if (lista) {
      return {
        clave: 'emision',
        titulo: 'Ya puedes dar boleta y factura electrónica',
        detalle: 'Tienes tus datos fiscales, tu certificado y tus folios. Solo falta encender la emisión.',
        ruta: enlaceAlPaso('encender'),
        accion: 'Encender la emisión',
      }
    }
    const [primero] = loQueFaltaParaEmitir(preparacion)
    return {
      clave: 'emision',
      titulo: primero ? `Te falta ${primero.queHacer} para emitir` : 'Termina de preparar la emisión',
      detalle:
        'Al registrarte dijiste que vas a emitir tus boletas y facturas desde HiGestio. Mientras no lo termines, vendes igual, pero sin boleta electrónica.',
      ruta: enlaceAlPaso(primero?.paso ?? 'emisor'),
      accion: 'Completar ahora',
    }
  }
  // Y el que dijo que no, ya contestó: sigue con su sistema de siempre.
  if (estado.dijoQueEmite === false) return null

  if (estado.emisionDescartada) return null
  if (lista) {
    return {
      clave: 'emision',
      titulo: 'Ya puedes dar boleta y factura electrónica',
      detalle: 'Tienes tus datos fiscales, tu certificado y tus folios. Solo falta encender la emisión.',
      ruta: enlaceAlPaso('encender'),
      accion: 'Encender la emisión',
      descartable: true,
    }
  }
  return {
    clave: 'emision',
    titulo: '¿Vas a dar boleta o factura electrónica?',
    detalle:
      'Te guiamos en orden: tus datos fiscales, tu certificado digital y tus folios. Para vender no hace falta.',
    ruta: enlaceAlPaso(loQueFaltaParaEmitir(preparacion)[0]?.paso ?? 'emisor'),
    accion: 'Prepara la emisión',
    descartable: true,
  }
}

/**
 * DÓNDE SE ACUERDA QUÉ PASOS DESCARTÓ.
 *
 * En el navegador y por negocio: el que atiende dos negocios desde el mismo
 * equipo puede emitir en uno y no en el otro.
 */
export function claveDeDescartados(tenantId: string): string {
  return `gestio.primeros-pasos.descartados.${tenantId}`
}

type Almacen = Pick<Storage, 'getItem' | 'setItem'>

/**
 * Los pasos descartados. Cualquier problema con el almacenamiento (modo
 * incógnito, cuota llena, un valor que no es JSON) cuenta como "ninguno": en el
 * peor caso el paso vuelve a aparecer, que es mejor que romper el Resumen.
 */
export function leerDescartados(almacen: Almacen | null | undefined, tenantId: string): string[] {
  try {
    const crudo = almacen?.getItem(claveDeDescartados(tenantId))
    if (!crudo) return []
    const valor: unknown = JSON.parse(crudo)
    return Array.isArray(valor) ? valor.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

/** Anota un paso descartado. Devuelve la lista nueva, se haya podido guardar o no. */
export function descartar(almacen: Almacen | null | undefined, tenantId: string, clave: string): string[] {
  const nuevos = [...new Set([...leerDescartados(almacen, tenantId), clave])]
  try {
    almacen?.setItem(claveDeDescartados(tenantId), JSON.stringify(nuevos))
  } catch {
    // Sin almacenamiento el paso se va igual por ahora; vuelve en la próxima visita.
  }
  return nuevos
}
