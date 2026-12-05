import type { MaquinaDeCobro } from '../api/cobro-integrado'

/**
 * CON QUÉ MÁQUINA COBRA ESTE EQUIPO.
 *
 * "Este computador es la Caja 1 y cobra con la Point de la entrada" (D6 del PRD
 * del cobro integrado). Se elige una vez por local y se guarda en el navegador,
 * igual que el local: el cajero en hora punta no elige nada, el equipo ya sabe.
 *
 * NADA GUARDADO ES "A MANO", que es el cobro de hoy. Por eso un negocio que no
 * conectó ninguna máquina (don Claudio) no ve ningún cambio: acá no hay nada y
 * el punto de venta cobra exactamente como antes.
 */

/** Lo mínimo del almacenamiento del navegador, para poder probarlo sin navegador. */
export interface Almacen {
  getItem(clave: string): string | null
  setItem(clave: string, valor: string): void
  removeItem(clave: string): void
}

/**
 * El `localStorage`, si se puede usar. En modo privado o con el sitio bloqueado
 * el solo hecho de mirarlo lanza: ahí no hay máquina y se cobra como hoy.
 */
function delNavegador(): Almacen | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** La clave del PRD (§13.5). La usa también la configuración cuando dice "Usar en este equipo". */
export function claveDeLaMaquina(sucursalId: string): string {
  return `gestio.maquina.${sucursalId}`
}

/**
 * El id de la máquina elegida para este local, o null.
 *
 * Se guarda el id a secas. Se acepta además un objeto con `terminalId` o `id`,
 * por si la pantalla de configuración lo escribe así: las dos se construyeron a
 * la vez y es más barato entender las dos formas que desencontrarse.
 */
export function maquinaGuardada(sucursalId: string | null, almacen: Almacen | null = delNavegador()): string | null {
  if (!sucursalId || almacen === null) return null
  try {
    const crudo = almacen.getItem(claveDeLaMaquina(sucursalId))?.trim()
    if (!crudo) return null
    if (!crudo.startsWith('{')) return crudo
    const dato = JSON.parse(crudo) as { terminalId?: unknown; id?: unknown }
    const id = dato.terminalId ?? dato.id
    return typeof id === 'string' && id !== '' ? id : null
  } catch {
    return null
  }
}

/** Elige la máquina de este equipo para el local. `null` es "a mano". */
export function guardarMaquina(
  sucursalId: string | null,
  terminalId: string | null,
  almacen: Almacen | null = delNavegador(),
): void {
  if (!sucursalId || almacen === null) return
  try {
    if (terminalId === null) almacen.removeItem(claveDeLaMaquina(sucursalId))
    else almacen.setItem(claveDeLaMaquina(sucursalId), terminalId)
  } catch {
    // Sin almacenamiento no se recuerda la elección, pero el mostrador sigue vendiendo.
  }
}

/**
 * LAS MÁQUINAS DEL NEGOCIO, O NINGUNA.
 *
 * Cualquier cosa que no sea la lista es "no hay máquina": el backend sin el
 * cobro integrado (404), un usuario sin permiso (403), el wifi caído. Sin
 * máquina el punto de venta cobra exactamente como hoy, así que acá no se avisa
 * ni se reintenta nada: el mostrador no se entera.
 */
export async function maquinasOSinMaquina(cargar: () => Promise<MaquinaDeCobro[]>): Promise<MaquinaDeCobro[]> {
  try {
    const maquinas = await cargar()
    return Array.isArray(maquinas) ? maquinas : []
  } catch {
    return []
  }
}

/**
 * Las máquinas que se le pueden ofrecer a este equipo: activas y de este local.
 *
 * Una máquina sin local es de la API anterior al cobro integrado, que tenía
 * otra forma de cobrar: ofrecerla sería mandarle un cobro que no entiende.
 */
export function maquinasDelLocal(maquinas: MaquinaDeCobro[], sucursalId: string | null): MaquinaDeCobro[] {
  if (!sucursalId) return []
  return maquinas.filter((m) => m.activa && m.sucursalId === sucursalId)
}

/**
 * LA MÁQUINA CON QUE COBRA ESTE EQUIPO, o null para cobrar como hoy.
 *
 * Tiene que estar guardada Y seguir siendo una máquina activa del local. Si la
 * apagaron o la movieron a otro local, el equipo vuelve solo a cobrar a mano, en
 * vez de mandarle cobros a una máquina que ya no está.
 */
export function maquinaQueCobra(
  maquinas: MaquinaDeCobro[],
  sucursalId: string | null,
  guardadaId: string | null,
): MaquinaDeCobro | null {
  if (guardadaId === null) return null
  return maquinasDelLocal(maquinas, sucursalId).find((m) => m.id === guardadaId) ?? null
}

/**
 * EL COBRO QUE ESTE EQUIPO TIENE EN LA MÁQUINA, para retomarlo si se recarga la página.
 *
 * El servidor sabe qué cobros vivos tiene cada máquina, pero no cuál es de este
 * equipo: dos cajas pueden compartir una máquina, y retomar el cobro de la otra
 * le limpiaría el carro a quien no cobró. Por eso se anota acá cuál mandó este
 * equipo, y solo ese se retoma.
 */
export interface CobroAnotado {
  intentoId: string
  ventaId: string
  maquinaId: string
  maquinaNombre: string
  monto: number
  /** Epoch ms. Una anotación de hace medio día no es el cobro que está pasando. */
  anotadoEn: number
}

const VENCE_EN_MS = 12 * 60 * 60 * 1000

export function claveDelCobroEnCurso(sucursalId: string): string {
  return `gestio.cobro-en-maquina.${sucursalId}`
}

export function anotarCobro(sucursalId: string | null, cobro: CobroAnotado, almacen: Almacen | null = delNavegador()): void {
  if (!sucursalId || almacen === null) return
  try {
    almacen.setItem(claveDelCobroEnCurso(sucursalId), JSON.stringify(cobro))
  } catch {
    // Sin almacenamiento no se puede retomar al recargar; el cobro sigue igual.
  }
}

export function cobroAnotado(
  sucursalId: string | null,
  ahora = Date.now(),
  almacen: Almacen | null = delNavegador(),
): CobroAnotado | null {
  if (!sucursalId || almacen === null) return null
  try {
    const crudo = almacen.getItem(claveDelCobroEnCurso(sucursalId))
    if (!crudo) return null
    const dato = JSON.parse(crudo) as Partial<CobroAnotado>
    const completo =
      typeof dato.intentoId === 'string' &&
      typeof dato.ventaId === 'string' &&
      typeof dato.maquinaId === 'string' &&
      typeof dato.anotadoEn === 'number'
    if (!completo || ahora - (dato.anotadoEn as number) > VENCE_EN_MS) {
      almacen.removeItem(claveDelCobroEnCurso(sucursalId))
      return null
    }
    return {
      intentoId: dato.intentoId as string,
      ventaId: dato.ventaId as string,
      maquinaId: dato.maquinaId as string,
      maquinaNombre: typeof dato.maquinaNombre === 'string' ? dato.maquinaNombre : '',
      monto: typeof dato.monto === 'number' ? dato.monto : 0,
      anotadoEn: dato.anotadoEn as number,
    }
  } catch {
    return null
  }
}

export function borrarCobroAnotado(sucursalId: string | null, almacen: Almacen | null = delNavegador()): void {
  if (!sucursalId || almacen === null) return
  try {
    almacen.removeItem(claveDelCobroEnCurso(sucursalId))
  } catch {
    /* nada que borrar */
  }
}
