import { describe, expect, it } from 'vitest'
import type { BloqueApartado, BloqueDelServidor } from '../../api/caja-instalada'
import { RespuestaConError, SinConexionError } from '../../api/errores'
import { almacenConRespaldo, almacenEnMemoria, type Almacen, type TablaDeLaBase } from './base-local'
import { dispositivoDeLaCaja, uuidNuevo } from './dispositivo'
import type { BloqueDeLaCaja, DondeEstaLaCaja } from './folios-propios'
import { ReservaDeFolios, turnoEnMemoria, type ClaveDelPedido, type PedidosDeFolios } from './reserva-de-folios'

/*
 * LA RESERVA DE FOLIOS DE LA CAJA (30-10-2026), con la base y el servidor de
 * mentira: aparta cuando quedan pocos, repite la clave del pedido cortado, y
 * el folio que entrega ya quedó anotado.
 */

const DONDE: DondeEstaLaCaja = { negocio: 'almacen', dispositivoId: '7f3a2b1c-0000-4000-8000-000000000001' }
const HOY = new Date('2026-10-30T17:00:00.000Z')

function servidor(inicial: BloqueDelServidor[] = []) {
  const bloques = [...inicial]
  const pedidos: Array<{ cantidad: number; claveIdempotencia: string }> = []
  let siguiente = 1201
  let falla: unknown = null
  const porClave = new Map<string, BloqueApartado>()
  const api: PedidosDeFolios = {
    listar: async () => {
      if (falla) throw falla
      return bloques.map((b) => ({ ...b, usados: [...b.usados] }))
    },
    apartar: async (p) => {
      pedidos.push({ cantidad: p.cantidad, claveIdempotencia: p.claveIdempotencia })
      if (falla) throw falla
      const ya = porClave.get(p.claveIdempotencia)
      if (ya) return { ...ya, yaExistia: true }
      const b: BloqueApartado = { tipoDte: 39, desde: siguiente, hasta: siguiente + p.cantidad - 1, cafId: 'caf-1', venceEl: '2027-04-30' }
      siguiente += p.cantidad
      porClave.set(p.claveIdempotencia, b)
      bloques.push({ ...b, venceEl: b.venceEl as string, reservaId: `r${b.desde}`, usados: [], quedan: p.cantidad })
      return b
    },
  }
  return {
    api,
    pedidos,
    bloques,
    fallar: (e: unknown) => {
      falla = e
    },
  }
}

function claves(): ClaveDelPedido & { guardada: () => string | null } {
  let guardada: string | null = null
  return { leer: () => guardada, guardar: (_d, c) => void (guardada = c), guardada: () => guardada }
}

function reserva(api: PedidosDeFolios, almacen: Almacen<BloqueDeLaCaja> = almacenEnMemoria(), clave = claves()) {
  let n = 0
  return new ReservaDeFolios({
    almacen,
    pedidos: api,
    turno: turnoEnMemoria(),
    donde: () => DONDE,
    claveDelPedido: clave,
    nuevaClave: () => `pedido-${(n += 1)}`,
    ahora: () => HOY,
  })
}

describe('apartar con internet', () => {
  it('sin folios aparta 30, y con suficientes no pide más', async () => {
    const s = servidor()
    const r = reserva(s.api)
    expect(await r.revisar()).toBe('aparto')
    expect(s.pedidos).toEqual([{ cantidad: 30, claveIdempotencia: 'pedido-1' }])
    expect(r.foto().libres).toBe(30)
    expect(await r.revisar()).toBe('listo')
    expect(s.pedidos).toHaveLength(1)
  })

  it('con menos de 10 libres aparta otro bloque', async () => {
    const s = servidor()
    const almacen = almacenEnMemoria<BloqueDeLaCaja>()
    const r = reserva(s.api, almacen)
    await r.revisar()
    for (let i = 0; i < 21; i++) await r.tomar()
    expect(r.foto().libres).toBe(9)
    expect(await r.revisar()).toBe('aparto')
    expect(r.foto().libres).toBe(39)
  })

  it('el pedido que se cortó se repite con la MISMA clave y no aparta dos bloques', async () => {
    const s = servidor()
    const clave = claves()
    const r = reserva(s.api, almacenEnMemoria(), clave)
    s.fallar(new SinConexionError())
    expect(await r.revisar()).toBe('sin_red')
    s.fallar(null)
    // El listar falló antes de pedir: se prueba el pedido cortado a mano.
    const cortado = servidor()
    const r2 = reserva(
      {
        listar: cortado.api.listar,
        apartar: async (p) => {
          await cortado.api.apartar(p)
          throw new SinConexionError()
        },
      },
      almacenEnMemoria(),
      clave,
    )
    expect(await r2.revisar()).toBe('sin_red')
    expect(clave.guardada()).toBe('pedido-1')
    // El bloque del pedido cortado llegó: la lista lo trae y la caja lo tiene, sin pedir otro.
    const r3 = reserva(cortado.api, almacenEnMemoria(), clave)
    expect(await r3.revisar()).toBe('listo')
    expect(r3.foto().libres).toBe(30)
    expect(cortado.pedidos).toHaveLength(1)
  })

  it('la clave guardada de un pedido que sí llegó no deja a la caja pegada en el mismo bloque', async () => {
    const s = servidor()
    const clave = claves()
    const r = reserva(s.api, almacenEnMemoria(), clave)
    expect(await r.revisar()).toBe('aparto')
    // Quedó guardada la clave del primer pedido (como si se hubiera cortado la respuesta).
    clave.guardar(DONDE, 'pedido-1')
    for (let i = 0; i < 25; i++) await r.tomar()
    expect(await r.revisar()).toBe('aparto')
    // Primero repitió la clave (devolvió el mismo bloque) y después pidió uno nuevo.
    expect(s.pedidos.map((p) => p.claveIdempotencia)).toEqual(['pedido-1', 'pedido-1', 'pedido-2'])
    expect(r.foto().libres).toBe(35)
    expect(clave.guardada()).toBeNull()
  })

  it('si el servidor dice que no hay folios, la clave se olvida y la caja sigue', async () => {
    const s = servidor()
    const clave = claves()
    const r = reserva(
      { listar: s.api.listar, apartar: () => Promise.reject(new RespuestaConError('No hay folios', 409, { code: 'SIN_FOLIOS_PARA_LA_CAJA' })) },
      almacenEnMemoria(),
      clave,
    )
    expect(await r.revisar()).toBe('no_se_pudo')
    expect(clave.guardada()).toBeNull()
    expect(await r.tomar()).toBeNull()
  })
})

describe('tomar sin internet', () => {
  it('entrega folios seguidos, ya anotados en la base, y nunca repite', async () => {
    const s = servidor()
    const almacen = almacenEnMemoria<BloqueDeLaCaja>()
    const r = reserva(s.api, almacen)
    await r.revisar()
    const a = await r.tomar()
    const b = await r.tomar()
    expect(a).toEqual({ folio: 1201, tipoDte: 39, dispositivoId: DONDE.dispositivoId })
    expect(b?.folio).toBe(1202)
    // Anotado antes de devolverlo: otra pestaña (otra reserva, la misma base) sigue en el 1203.
    const otra = reserva(s.api, almacen)
    expect((await otra.tomar())?.folio).toBe(1203)
  })

  it('dos a la vez no se llevan el mismo', async () => {
    const s = servidor()
    const almacen = almacenEnMemoria<BloqueDeLaCaja>()
    const r = reserva(s.api, almacen)
    await r.revisar()
    const juntos = await Promise.all([r.tomar(), r.tomar(), r.tomar()])
    expect(juntos.map((t) => t?.folio)).toEqual([1201, 1202, 1203])
  })

  it('al volver internet, lo usado en la cola sigue usado aunque el servidor no lo sepa', async () => {
    const s = servidor()
    const r = reserva(s.api)
    await r.revisar()
    await r.tomar()
    await r.tomar()
    // El servidor recibió solo la primera.
    s.bloques[0].usados = [1201]
    await r.revisar()
    expect((await r.tomar())?.folio).toBe(1203)
  })

  it('sin bloques, o vencidos, no hay folio: sale el comprobante provisorio', async () => {
    const vencido: BloqueDeLaCaja = {
      clave: `almacen|${DONDE.dispositivoId}|39|1`,
      negocio: DONDE.negocio,
      dispositivoId: DONDE.dispositivoId,
      tipoDte: 39,
      cafId: 'c',
      desde: 1,
      hasta: 30,
      venceEl: '2026-10-30',
      usados: [],
    }
    const r = reserva(servidor().api, almacenEnMemoria([vencido]))
    expect(await r.tomar()).toBeNull()
    await r.cargar()
    expect(r.foto().libres).toBe(0)
  })

  it('no toma folios de otro negocio ni de otra caja', async () => {
    const ajeno: BloqueDeLaCaja = {
      clave: 'otro|x|39|1',
      negocio: 'otro',
      dispositivoId: DONDE.dispositivoId,
      tipoDte: 39,
      cafId: 'c',
      desde: 1,
      hasta: 30,
      venceEl: null,
      usados: [],
    }
    const r = reserva(servidor().api, almacenEnMemoria([ajeno]))
    expect(await r.tomar()).toBeNull()
  })
})

describe('qué caja es este computador', () => {
  it('se inventa una vez por negocio y después es siempre la misma', () => {
    const guardado = new Map<string, string>()
    const a = { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => void guardado.set(k, v) }
    const id = dispositivoDeLaCaja('almacen', a)
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(dispositivoDeLaCaja('almacen', a)).toBe(id)
    expect(dispositivoDeLaCaja('otro-negocio', a)).not.toBe(id)
    expect(dispositivoDeLaCaja(null, a)).toBeNull()
  })

  it('el uuid de respaldo también es un uuid', () => {
    expect(uuidNuevo()).toMatch(/^[0-9a-f-]{36}$/)
  })
})

/*
 * EL DISCO LLENO NO REPITE FOLIOS (auditoría del front 12-11-2026, C5). Con la
 * base real del navegador y el disco sin espacio, la caja entregó 1201, 1202,
 * 1202 y 1202: anotar el folio usado fallaba en silencio y al leer ganaba la
 * copia vieja del disco. El papel ya había salido con el número repetido.
 */
/** Un disco de mentira que deja leer pero no escribir cuando se llena, como IndexedDB sin cuota. */
function discoQueSeLlena<T extends { clave: string }>() {
  const datos = new Map<string, T>()
  let lleno = false
  const tabla: TablaDeLaBase<T> = {
    todos: () => Promise.resolve([...datos.values()].map((d) => structuredClone(d))),
    leer: (clave) => Promise.resolve(datos.has(clave) ? structuredClone(datos.get(clave) as T) : undefined),
    poner: (d) => {
      if (lleno) return Promise.reject(new DOMException('sin espacio', 'QuotaExceededError'))
      datos.set(d.clave, structuredClone(d))
      return Promise.resolve()
    },
    quitar: (clave) => {
      datos.delete(clave)
      return Promise.resolve()
    },
  }
  return { tabla, llenar: (si = true) => void (lleno = si) }
}

describe('con el disco lleno', () => {
  it('no entrega un folio que no pudo anotar, y nunca el mismo dos veces', async () => {
    const s = servidor()
    const disco = discoQueSeLlena<BloqueDeLaCaja>()
    const r = reserva(s.api, almacenConRespaldo(disco.tabla))
    await r.revisar()

    const entregados: Array<number | null> = []
    entregados.push((await r.tomar())?.folio ?? null)
    disco.llenar()
    for (let i = 0; i < 3; i++) entregados.push((await r.tomar())?.folio ?? null)

    // Sin anotarlo en el disco no sale: la venta va con el comprobante provisorio.
    expect(entregados).toEqual([1201, null, null, null])
  })

  it('al volver el espacio sigue con un folio que nadie imprimió', async () => {
    const s = servidor()
    const disco = discoQueSeLlena<BloqueDeLaCaja>()
    const r = reserva(s.api, almacenConRespaldo(disco.tabla))
    await r.revisar()
    const primero = await r.tomar()
    disco.llenar()
    await r.tomar()
    disco.llenar(false)

    const despues = await r.tomar()

    expect(primero?.folio).toBe(1201)
    expect(despues?.folio).not.toBe(1201)
    expect(despues).not.toBeNull()
  })
})
