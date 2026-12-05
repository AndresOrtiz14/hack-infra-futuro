import type { BloqueApartado, BloqueDelServidor } from '../../api/caja-instalada'
import type { Almacen } from './base-local'
import { queHacerConElError } from './cola'
import {
  CUANTOS_APARTAR,
  TIPO_DTE_BOLETA,
  bloqueNuevo,
  conElBloqueNuevo,
  conElFolioUsado,
  foliosLibres,
  hayQueApartar,
  juntarConElServidor,
  siguienteFolio,
  type BloqueDeLaCaja,
  type DondeEstaLaCaja,
} from './folios-propios'

/**
 * LA RESERVA DE FOLIOS DE ESTA CAJA (30-10-2026), ya con su base y su
 * servidor: aparta con internet y entrega un folio por boleta sin internet.
 * Las reglas están en `folios-propios.ts`; esto las cumple con la base del
 * computador, que es compartida entre pestañas.
 *
 * TOMAR UN FOLIO ES DE A UNO. Dos pestañas de la caja (el programa y Chrome)
 * leen la misma base: si las dos leyeran "el siguiente es el 1203" a la vez,
 * saldrían dos boletas con el mismo número. Por eso tomar y juntar pasan por
 * un turno (`Turno`) que espera al otro, y antes de elegir se vuelve a leer la
 * base. El pedido al servidor va FUERA del turno: una venta sin internet no
 * puede esperar a que conteste un servidor que no está.
 */

/** Hace una cosa a la vez, esperando a la anterior (a diferencia del candado de la cola, que se salta). */
export type Turno = <T>(hacer: () => Promise<T>) => Promise<T>

/** El turno dentro de una pestaña, sin Web Locks. */
export function turnoEnMemoria(): Turno {
  let ultima: Promise<unknown> = Promise.resolve()
  return <T,>(hacer: () => Promise<T>): Promise<T> => {
    const esta = ultima.then(hacer)
    ultima = esta.catch(() => undefined)
    return esta
  }
}

/** El turno entre pestañas: Web Locks donde exista (Chrome y Electron), si no el de la pestaña. */
export function turnoDelNavegador(nombre: string): Turno {
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined
  if (locks && typeof locks.request === 'function') {
    return <T,>(hacer: () => Promise<T>) => locks.request(nombre, hacer) as Promise<T>
  }
  return turnoEnMemoria()
}

export interface PedidosDeFolios {
  listar: (dispositivoId: string) => Promise<BloqueDelServidor[]>
  apartar: (pedido: { dispositivoId: string; tipoDte: 39; cantidad: number; claveIdempotencia: string }) => Promise<BloqueApartado>
}

/** Dónde se guarda la clave del pedido que no se supo si llegó: el reintento la repite. */
export interface ClaveDelPedido {
  leer: (donde: DondeEstaLaCaja) => string | null
  guardar: (donde: DondeEstaLaCaja, clave: string | null) => void
}

export interface OpcionesDeLaReserva {
  almacen: Almacen<BloqueDeLaCaja>
  pedidos: PedidosDeFolios
  turno: Turno
  /** El negocio y la caja de ahora; `null` sin sesión. */
  donde: () => DondeEstaLaCaja | null
  claveDelPedido: ClaveDelPedido
  nuevaClave: () => string
  ahora?: () => Date
  /** Algo cambió en la base: las otras pestañas tienen que volver a leerla. */
  alCambiar?: () => void
}

export interface FotoDeLosFolios {
  /** Las boletas que la caja puede imprimir sin internet ahora. */
  libres: number
  /** Ya se leyó la base al menos una vez. */
  cargada: boolean
}

export interface FolioTomado {
  folio: number
  tipoDte: number
  dispositivoId: string
}

export type ResultadoDeRevisar = 'listo' | 'aparto' | 'sin_red' | 'no_se_pudo' | 'sin_caja'

const VACIA: FotoDeLosFolios = { libres: 0, cargada: false }

export class ReservaDeFolios {
  private bloques: BloqueDeLaCaja[] = []
  private copia: FotoDeLosFolios = VACIA
  private readonly escuchas = new Set<() => void>()
  private revisando: Promise<ResultadoDeRevisar> | null = null
  private readonly o: OpcionesDeLaReserva

  constructor(opciones: OpcionesDeLaReserva) {
    this.o = opciones
  }

  private ahora(): Date {
    return this.o.ahora?.() ?? new Date()
  }

  /** Los bloques de este negocio y esta caja, leídos de la base. */
  private async leer(donde: DondeEstaLaCaja): Promise<BloqueDeLaCaja[]> {
    const todos = await this.o.almacen.todos()
    return todos.filter((b) => b.negocio === donde.negocio && b.dispositivoId === donde.dispositivoId)
  }

  /** Vuelve a leer la base: al abrir, y cuando otra pestaña avisa que cambió. */
  async cargar(): Promise<void> {
    const donde = this.o.donde()
    this.bloques = donde ? await this.leer(donde) : []
    // Sin avisar a las otras: leer no cambia la base, y avisar haría que se despierten entre ellas sin fin.
    this.avisar(false)
  }

  /**
   * EL SIGUIENTE FOLIO, YA ANOTADO COMO USADO. Se guarda en la base antes de
   * devolverlo: quien lo recibe recién ahí imprime. `null` si no queda ninguno
   * vigente (la venta sale con el comprobante provisorio).
   */
  async tomar(): Promise<FolioTomado | null> {
    const donde = this.o.donde()
    if (!donde) return null
    return this.o.turno(async () => {
      const bloques = await this.leer(donde)
      const siguiente = siguienteFolio(bloques, this.ahora())
      if (siguiente === null) {
        this.bloques = bloques
        this.avisar(false)
        return null
      }
      const usado = conElFolioUsado(siguiente.bloque, siguiente.folio)
      // SIN ANOTARLO EN EL COMPUTADOR NO SE ENTREGA (auditoría del front
      // 12-11-2026, C5): con el disco lleno quedaba solo en la memoria, y al
      // recargar el mismo folio volvía a salir en otra boleta. La venta sale
      // con el comprobante provisorio, que es seguro.
      if (!(await this.o.almacen.poner(usado))) {
        this.bloques = bloques
        this.avisar(false)
        return null
      }
      this.bloques = bloques.map((b) => (b.clave === usado.clave ? usado : b))
      this.avisar(true)
      return { folio: siguiente.folio, tipoDte: usado.tipoDte, dispositivoId: donde.dispositivoId }
    })
  }

  /**
   * CON INTERNET: pregunta al servidor qué tiene la caja, lo junta con lo de la
   * base y, si quedan pocos, aparta otro bloque. Una revisión a la vez por
   * pestaña: la que llega mientras otra corre espera a esa.
   */
  revisar(): Promise<ResultadoDeRevisar> {
    return (this.revisando ??= this.revisarAhora().finally(() => {
      this.revisando = null
    }))
  }

  private async revisarAhora(): Promise<ResultadoDeRevisar> {
    const donde = this.o.donde()
    if (!donde) return 'sin_caja'
    let delServidor: BloqueDelServidor[]
    try {
      delServidor = await this.o.pedidos.listar(donde.dispositivoId)
    } catch (error) {
      return queHacerConElError(error) === 'sin_red' ? 'sin_red' : 'no_se_pudo'
    }
    const libres = await this.o.turno(async () => {
      const juntos = juntarConElServidor(await this.leer(donde), delServidor, donde, this.ahora())
      for (const b of juntos.guardar) await this.o.almacen.poner(b)
      for (const clave of juntos.borrar) await this.o.almacen.quitar(clave)
      this.bloques = juntos.guardar
      this.avisar(true)
      return foliosLibres(juntos.guardar, this.ahora())
    })
    if (!hayQueApartar(libres)) return 'listo'
    return this.apartar(donde)
  }

  /**
   * APARTA OTRO BLOQUE. La clave se guarda ANTES de mandar: si el pedido llegó
   * y se cortó la respuesta, el siguiente intento manda la misma y el servidor
   * devuelve el mismo bloque en vez de apartar otro.
   */
  private async apartar(donde: DondeEstaLaCaja, otraVez = true): Promise<ResultadoDeRevisar> {
    const clave = this.o.claveDelPedido.leer(donde) ?? this.o.nuevaClave()
    this.o.claveDelPedido.guardar(donde, clave)
    let apartado: BloqueApartado
    try {
      apartado = await this.o.pedidos.apartar({
        dispositivoId: donde.dispositivoId,
        tipoDte: TIPO_DTE_BOLETA,
        cantidad: CUANTOS_APARTAR,
        claveIdempotencia: clave,
      })
    } catch (error) {
      const que = queHacerConElError(error)
      if (que === 'sin_red') return 'sin_red'
      // El servidor dijo que no (sin folios cargados, la emisión apagada): no
      // hay nada que repetir; la próxima vez es otro pedido.
      if (que === 'problema') this.o.claveDelPedido.guardar(donde, null)
      return 'no_se_pudo'
    }
    const libres = await this.o.turno(async () => {
      const nuevo = conElBloqueNuevo(await this.leer(donde), bloqueNuevo(apartado, donde))
      await this.o.almacen.poner(nuevo)
      this.bloques = await this.leer(donde)
      this.avisar(true)
      return foliosLibres(this.bloques, this.ahora())
    })
    this.o.claveDelPedido.guardar(donde, null)
    // La clave guardada era de un pedido que SÍ había llegado (su bloque ya se
    // había recuperado con la lista): devolvió ese mismo bloque, no folios
    // nuevos. Con la clave ya olvidada, se pide uno de verdad, una sola vez.
    if (apartado.yaExistia && otraVez && hayQueApartar(libres)) return this.apartar(donde, false)
    return 'aparto'
  }

  foto(): FotoDeLosFolios {
    return this.copia
  }

  suscribir(escucha: () => void): () => void {
    this.escuchas.add(escucha)
    return () => this.escuchas.delete(escucha)
  }

  private avisar(cambioLaBase: boolean): void {
    this.copia = { libres: foliosLibres(this.bloques, this.ahora()), cargada: true }
    for (const escucha of this.escuchas) escucha()
    if (cambioLaBase) this.o.alCambiar?.()
  }
}
