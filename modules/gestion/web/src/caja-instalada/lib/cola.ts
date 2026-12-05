import type { DescarteDeLaVenta, VentaDeLaCaja, VentaDeLaCajaRegistrada } from '../../api/caja-instalada'
import { SinConexionError } from '../../api/errores'
import type { Almacen } from './base-local'
import type { DocumentoDeLaCaja, MedioDeLaCaja } from './cobro'

/**
 * LA COLA DE LAS VENTAS HECHAS SIN INTERNET (30-10-2026).
 *
 * Se cobró sin internet: la venta entera (lo mismo que se manda a
 * `POST /ventas/de-la-caja`, con su clave y la hora en que se apretó Cobrar)
 * queda guardada en el computador y la caja sigue atendiendo. Cuando vuelve la
 * conexión se suben solas, en el orden en que se hicieron.
 *
 * LAS REGLAS, en el orden en que importan:
 *
 * - **La misma clave siempre.** Cada intento lleva la clave con que se guardó:
 *   si un intento llegó y se cortó la respuesta, el siguiente encuentra esa
 *   venta y el servidor no emite otra boleta ni cobra dos veces.
 * - **La hora de mandar, nueva en cada intento** (`enviadaEn`). Con ella y con
 *   `hechaEn` el servidor corrige el reloj del computador y la venta cae en la
 *   hora en que de verdad se hizo, aunque suba tres horas después.
 * - **Sin red se espera, no se insiste.** Si el intento no llega, la cola se
 *   corta ahí y se vuelve a probar al volver la conexión o en el próximo
 *   reintento: mandar las otras cuarenta sin red es gastar la batería en nada.
 * - **El "no" del servidor no se repite en loop.** Un 4xx (la venta no cuadra,
 *   el plan venció, ya no existe el producto) no se arregla insistiendo: la
 *   venta queda "con problema" con el mensaje del servidor, a la vista en el
 *   Historial, para que alguien la reintente o la descarte. Las demás siguen.
 * - **Una sola pestaña sube a la vez** (ver `candado.ts`).
 */

export type EstadoDeLaVentaPorSubir = 'por_subir' | 'con_problema'

/** Lo que se muestra de la venta mientras espera: el servidor todavía no la conoce. */
export interface VistaDeLaVenta {
  /** El total del documento, con las promociones. */
  total: number
  /** Lo que se cobró de verdad (en efectivo, redondeado a $10). */
  aCobrar: number
  medio: MedioDeLaCaja
  tipoDocumento: DocumentoDeLaCaja
  /** A nombre de quién, o `null` para el Consumidor final. */
  cliente: string | null
  /** Con cuánto pagó en efectivo, para el vuelto del papel. */
  paga: number | null
  lineas: Array<{ descripcion: string; cantidad: number; unidad: string; precioUnitario: number; total: number }>
  /**
   * El folio propio con que se imprimió la boleta sin internet, o nada si salió
   * el comprobante provisorio. El Historial la muestra como "Boleta N".
   */
  folio?: number | null
}

/** La venta tal como se manda, sin la hora de mandar: cada intento pone la suya. */
export type VentaSinEnviar = Omit<VentaDeLaCaja, 'enviadaEn'>

export interface VentaPorSubir {
  /** La clave de idempotencia de la venta: la misma en cada intento. */
  clave: string
  /** De qué negocio es: con otra sesión abierta no se sube (el servidor la cargaría al negocio equivocado). */
  negocio: string
  /** En qué local se vendió: la venta sube a ese local aunque después se elija otro. */
  sucursal: string | null
  /** El orden en que se guardó; desempata la hora. */
  orden: number
  venta: VentaSinEnviar
  vista: VistaDeLaVenta
  estado: EstadoDeLaVentaPorSubir
  /** Lo que dijo el servidor al rechazarla (solo con problema). */
  problema: string | null
  /** Lo que pasó en el último intento que no llegó (sin red, servidor caído). */
  ultimoError: string | null
  intentos: number
}

export type Enviar = (venta: VentaDeLaCaja, sucursal: string | null) => Promise<VentaDeLaCajaRegistrada>

/** Hace algo con el candado de la subida tomado. `false` si otra pestaña lo tenía. */
export type Candado = (hacer: () => Promise<void>) => Promise<boolean>

/**
 * QUÉ HACER CON UN INTENTO QUE NO SALIÓ.
 *
 * - `sin_red`: no llegó (sin internet, se cortó, no contestó a tiempo). Puede
 *   que haya llegado y se perdiera la respuesta: por eso se repite con la
 *   misma clave. Se corta la cola: las demás tampoco van a llegar.
 * - `despues`: llegó y el servidor tuvo un problema suyo (5xx), pidió esperar
 *   (429) o pasó algo que no sabemos. Se vuelve a probar en el próximo
 *   reintento, pero no frena a las demás.
 * - `problema`: el servidor contestó que no (4xx). No se reintenta solo.
 */
export function queHacerConElError(error: unknown): 'sin_red' | 'despues' | 'problema' {
  if (error instanceof SinConexionError) return 'sin_red'
  const status = typeof error === 'object' && error !== null ? (error as { status?: unknown }).status : undefined
  if (typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429) return 'problema'
  return 'despues'
}

/** La venta para guardar: sin la hora de mandar, que cada intento pone de nuevo. */
export function sinLaHoraDeMandar(venta: VentaDeLaCaja): VentaSinEnviar {
  const copia: Partial<VentaDeLaCaja> = { ...venta }
  delete copia.enviadaEn
  return copia as VentaSinEnviar
}

/** El intento: la venta guardada con la hora de mandar de ESTE intento. */
export function intentoDeSubida(guardada: VentaPorSubir, ahora: Date): VentaDeLaCaja {
  return { ...guardada.venta, enviadaEn: ahora.toISOString() }
}

/** En el orden en que se hicieron: la hora de la venta, y si empatan, el orden en que se guardaron. */
export function enOrden(ventas: readonly VentaPorSubir[]): VentaPorSubir[] {
  return [...ventas].sort((a, b) => {
    const porHora = Date.parse(a.venta.hechaEn) - Date.parse(b.venta.hechaEn)
    return porHora !== 0 ? porHora : a.orden - b.orden
  })
}

export interface FotoDeLaCola {
  /** Las de este negocio, en orden. */
  ventas: VentaPorSubir[]
  porSubir: number
  conProblema: number
  subiendo: boolean
  /**
   * Las que no se pudieron guardar en el computador (disco lleno) y viven solo
   * en esta pestaña: cerrar o recargar el programa las pierde (C5).
   */
  sinGuardar: number
}

export interface ResultadoDeLaSubida {
  subidas: Array<{ venta: VentaPorSubir; respuesta: VentaDeLaCajaRegistrada }>
  conProblema: VentaPorSubir[]
  /** Otra pestaña estaba subiendo: esta no hizo nada. */
  ocupada: boolean
}

export interface OpcionesDeLaCola {
  candado: Candado
  /** El negocio de la sesión abierta: solo se suben y se muestran las suyas. */
  negocio: () => string | null
  ahora?: () => Date
  /** Algo cambió en la base: las otras pestañas tienen que volver a leerla. */
  alCambiar?: () => void
}

const VACIA: FotoDeLaCola = { ventas: [], porSubir: 0, conProblema: 0, subiendo: false, sinGuardar: 0 }

export class ColaDeVentas {
  private ventas = new Map<string, VentaPorSubir>()
  /** Las claves de las que quedaron solo en la memoria de esta pestaña. */
  private readonly sinGuardar = new Set<string>()
  private subiendo = false
  private copia: FotoDeLaCola = VACIA
  private readonly escuchas = new Set<() => void>()
  private secuencia = 0

  private readonly almacen: Almacen<VentaPorSubir>
  private readonly enviar: Enviar
  private readonly opciones: OpcionesDeLaCola

  constructor(almacen: Almacen<VentaPorSubir>, enviar: Enviar, opciones: OpcionesDeLaCola) {
    this.almacen = almacen
    this.enviar = enviar
    this.opciones = opciones
  }

  private ahora(): Date {
    return this.opciones.ahora?.() ?? new Date()
  }

  /** Lee de nuevo lo guardado: al abrir, y cuando otra pestaña avisa que cambió. */
  async cargar(): Promise<void> {
    const guardadas = await this.almacen.todos()
    this.ventas = new Map(guardadas.map((v) => [v.clave, v]))
    this.avisar()
  }

  /** La venta guardada con esa clave, si ya está en la cola. */
  guardada(clave: string): VentaPorSubir | undefined {
    return this.ventas.get(clave)
  }

  /** ¿Esa venta quedó guardada en el computador, o solo en esta pestaña? */
  quedoEnElComputador(clave: string): boolean {
    return !this.sinGuardar.has(clave)
  }

  /** Anota si lo último que se guardó de esa venta quedó en el computador. */
  private anotarSiSeGuardo(clave: string, enElComputador: boolean): void {
    if (enElComputador) this.sinGuardar.delete(clave)
    else this.sinGuardar.add(clave)
  }

  /** Guarda una venta hecha sin internet. Si la misma clave ya estaba, no la duplica. */
  async agregar(nueva: { venta: VentaSinEnviar; vista: VistaDeLaVenta; negocio: string; sucursal: string | null }): Promise<VentaPorSubir> {
    const ya = this.ventas.get(nueva.venta.claveIdempotencia)
    if (ya) return ya
    const guardada: VentaPorSubir = {
      clave: nueva.venta.claveIdempotencia,
      negocio: nueva.negocio,
      sucursal: nueva.sucursal,
      orden: this.ahora().getTime() * 1000 + (this.secuencia++ % 1000),
      venta: nueva.venta,
      vista: nueva.vista,
      estado: 'por_subir',
      problema: null,
      ultimoError: null,
      intentos: 0,
    }
    this.anotarSiSeGuardo(guardada.clave, await this.almacen.poner(guardada))
    this.ventas.set(guardada.clave, guardada)
    this.avisar(true)
    return guardada
  }

  /**
   * SUBE LO QUE ESPERA, una por una y en orden, con el candado tomado. Antes
   * de empezar vuelve a leer la base: otra pestaña pudo haber subido algunas.
   */
  async subir(): Promise<ResultadoDeLaSubida> {
    const resultado: ResultadoDeLaSubida = { subidas: [], conProblema: [], ocupada: false }
    if (this.subiendo) return { ...resultado, ocupada: true }
    this.subiendo = true
    this.avisar()
    try {
      const tomado = await this.opciones.candado(async () => {
        await this.cargar()
        const negocio = this.opciones.negocio()
        // Las que se agregan mientras se sube entran en otra vuelta; cada una se prueba una vez por subida.
        const probadas = new Set<string>()
        for (;;) {
          const siguiente = enOrden(
            [...this.ventas.values()].filter((v) => v.estado === 'por_subir' && v.negocio === negocio && !probadas.has(v.clave)),
          )[0]
          if (siguiente === undefined) return
          probadas.add(siguiente.clave)
          if ((await this.subirUna(siguiente, resultado)) === 'sin_red') return
        }
      })
      return tomado ? resultado : { ...resultado, ocupada: true }
    } finally {
      this.subiendo = false
      this.avisar()
    }
  }

  /** Un intento de una venta: subió, quedó con problema, o espera la próxima. */
  private async subirUna(venta: VentaPorSubir, resultado: ResultadoDeLaSubida): Promise<'subio' | 'sin_red' | 'despues' | 'problema'> {
    const intentos = venta.intentos + 1
    try {
      const respuesta = await this.enviar(intentoDeSubida(venta, this.ahora()), venta.sucursal)
      await this.almacen.quitar(venta.clave)
      this.ventas.delete(venta.clave)
      this.sinGuardar.delete(venta.clave)
      resultado.subidas.push({ venta, respuesta })
      this.avisar(true)
      return 'subio'
    } catch (error) {
      const mensaje = error instanceof Error && error.message ? error.message : 'No se pudo subir.'
      const que = queHacerConElError(error)
      const despues: VentaPorSubir =
        que === 'problema'
          ? { ...venta, intentos, estado: 'con_problema', problema: mensaje, ultimoError: null }
          : { ...venta, intentos, ultimoError: mensaje }
      this.anotarSiSeGuardo(venta.clave, await this.almacen.poner(despues))
      this.ventas.set(venta.clave, despues)
      if (que === 'problema') resultado.conProblema.push(despues)
      this.avisar(true)
      return que
    }
  }

  /** La venta con problema vuelve a la cola, con la MISMA clave, y se prueba al tiro. */
  async reintentar(clave: string): Promise<ResultadoDeLaSubida> {
    const venta = this.ventas.get(clave)
    if (venta) {
      const otraVez: VentaPorSubir = { ...venta, estado: 'por_subir', problema: null }
      this.anotarSiSeGuardo(clave, await this.almacen.poner(otraVez))
      this.ventas.set(clave, otraVez)
      this.avisar(true)
    }
    return this.subir()
  }

  /**
   * SE BORRA DEL COMPUTADOR Y NO SE SUBE NUNCA, con la clave de un
   * administrador (M18, 28-11-2026). Antes bastaba confirmar en la pantalla y
   * no quedaba rastro: la boleta ya estaba en manos del cliente y el dinero en
   * el cajón. `anotar` le pregunta al servidor, que revisa la clave y lo deja
   * en la bitácora; si dice que no, o no hay internet, la venta sigue acá.
   */
  async descartar(clave: string, anotar: (venta: VentaPorSubir) => Promise<unknown>): Promise<void> {
    const venta = this.ventas.get(clave)
    if (venta === undefined) return
    await anotar(venta)
    await this.almacen.quitar(clave)
    this.ventas.delete(clave)
    this.sinGuardar.delete(clave)
    this.avisar(true)
  }

  foto(): FotoDeLaCola {
    return this.copia
  }

  suscribir(escucha: () => void): () => void {
    this.escuchas.add(escucha)
    return () => this.escuchas.delete(escucha)
  }

  private avisar(cambioLaBase = false): void {
    const negocio = this.opciones.negocio()
    const ventas = enOrden([...this.ventas.values()].filter((v) => v.negocio === negocio))
    this.copia = {
      ventas,
      porSubir: ventas.filter((v) => v.estado === 'por_subir').length,
      conProblema: ventas.filter((v) => v.estado === 'con_problema').length,
      subiendo: this.subiendo,
      sinGuardar: ventas.filter((v) => this.sinGuardar.has(v.clave)).length,
    }
    for (const escucha of this.escuchas) escucha()
    if (cambioLaBase) this.opciones.alCambiar?.()
  }
}

/** Lo que se le manda al servidor para descartar la venta: la clave del administrador y qué se pierde. */
export function descarteDe(venta: VentaPorSubir, claveDelAdministrador: string): DescarteDeLaVenta {
  const { folio, dispositivoId } = venta.venta
  return {
    clave: claveDelAdministrador,
    claveIdempotencia: venta.clave,
    total: venta.vista.total,
    hechaEn: venta.venta.hechaEn,
    ...(folio != null && dispositivoId ? { folio, dispositivoId } : {}),
    ...(venta.problema ? { problema: venta.problema.slice(0, 300) } : {}),
  }
}

/** "1 venta", "3 ventas". */
export function ventasEnPalabras(n: number): string {
  return n === 1 ? '1 venta' : `${n} ventas`
}
