import { describe, expect, it } from 'vitest'
import type { VentaDeLaCaja } from '../../api/caja-instalada'
import { ErrorDelSistemaError, RespuestaConError, SinConexionError, TiempoAgotadoError } from '../../api/errores'
import { NEGOCIO_SIN_PLAN_VIGENTE, PlanNoVigenteError } from '../../api/bloqueo-del-plan'
import { almacenEnMemoria } from './base-local'
import { ColaDeVentas, descarteDe, enOrden, queHacerConElError, sinLaHoraDeMandar, type Candado, type VentaPorSubir, type VistaDeLaVenta } from './cola'

/*
 * LA COLA DE LAS VENTAS SIN INTERNET (30-10-2026): suben en orden, con la
 * misma clave y una hora de mandar nueva en cada intento; sin red se espera,
 * y el "no" del servidor queda a la vista en vez de repetirse.
 */

const VISTA: VistaDeLaVenta = { total: 1000, aCobrar: 1000, medio: 'efectivo', tipoDocumento: 'boleta', cliente: null, paga: null, lineas: [] }

function venta(clave: string, hechaEn: string): VentaDeLaCaja {
  return {
    claveIdempotencia: clave,
    hechaEn,
    enviadaEn: hechaEn,
    tipoDocumento: 'boleta',
    lineas: [{ productoId: 'p1', descripcion: 'Pan', cantidad: 1, precioUnitarioBruto: 1000, tasaIva: '19', descuento: 0 } as VentaDeLaCaja['lineas'][number]],
    pagos: [{ medioPago: 'efectivo', monto: 1000 }],
  }
}

const libre: Candado = async (hacer) => {
  await hacer()
  return true
}

function armar(opciones: { respuestas?: Array<Error | 'ok'>; negocio?: string; candado?: Candado; inicial?: VentaPorSubir[] } = {}) {
  const almacen = almacenEnMemoria<VentaPorSubir>(opciones.inicial ?? [])
  const enviadas: Array<{ venta: VentaDeLaCaja; sucursal: string | null }> = []
  const respuestas = [...(opciones.respuestas ?? [])]
  let reloj = Date.parse('2026-10-30T15:00:00.000Z')
  const cola = new ColaDeVentas(
    almacen,
    async (v, sucursal) => {
      enviadas.push({ venta: v, sucursal })
      const r = respuestas.shift() ?? 'ok'
      if (r !== 'ok') throw r
      return { ventaId: `v-${v.claveIdempotencia}`, correlativo: enviadas.length, yaExistia: false }
    },
    {
      candado: opciones.candado ?? libre,
      negocio: () => opciones.negocio ?? 'aromos',
      ahora: () => new Date((reloj += 60_000)),
    },
  )
  const agregar = (clave: string, hechaEn: string, negocio = 'aromos') =>
    cola.agregar({ venta: sinLaHoraDeMandar(venta(clave, hechaEn)), vista: VISTA, negocio, sucursal: 'local-1' })
  return { cola, almacen, enviadas, agregar }
}

describe('qué hacer con un intento que no salió', () => {
  it('sin red o sin respuesta a tiempo se espera y se corta la cola', () => {
    expect(queHacerConElError(new SinConexionError())).toBe('sin_red')
    expect(queHacerConElError(new TiempoAgotadoError())).toBe('sin_red')
  })
  it('el servidor caído, "espera" o algo desconocido: se prueba después', () => {
    expect(queHacerConElError(new ErrorDelSistemaError(502))).toBe('despues')
    expect(queHacerConElError(new RespuestaConError('Demasiados intentos', 429, null))).toBe('despues')
    expect(queHacerConElError(new Error('Se cerró la sesión. Vuelve a entrar.'))).toBe('despues')
  })
  it('un 4xx es un no del servidor: queda con problema', () => {
    expect(queHacerConElError(new RespuestaConError('Los pagos no cuadran', 409, null))).toBe('problema')
    expect(queHacerConElError(new RespuestaConError('Datos inválidos', 400, null))).toBe('problema')
    expect(queHacerConElError(new PlanNoVigenteError(NEGOCIO_SIN_PLAN_VIGENTE))).toBe('problema')
  })
})

describe('la cola', () => {
  it('se guarda sin la hora de mandar, y la misma clave no se guarda dos veces', async () => {
    const { cola, almacen, agregar } = armar()
    await agregar('c1', '2026-10-30T14:00:00.000Z')
    await agregar('c1', '2026-10-30T14:00:00.000Z')
    const guardadas = await almacen.todos()
    expect(guardadas).toHaveLength(1)
    expect('enviadaEn' in guardadas[0].venta).toBe(false)
    expect(cola.foto().porSubir).toBe(1)
  })

  it('sube en el orden en que se vendió, con la misma clave y una hora de mandar nueva en cada una', async () => {
    const { cola, enviadas, agregar } = armar()
    await agregar('tarde', '2026-10-30T14:30:00.000Z')
    await agregar('temprano', '2026-10-30T14:00:00.000Z')
    const r = await cola.subir()
    expect(enviadas.map((e) => e.venta.claveIdempotencia)).toEqual(['temprano', 'tarde'])
    expect(enviadas.map((e) => e.venta.hechaEn)).toEqual(['2026-10-30T14:00:00.000Z', '2026-10-30T14:30:00.000Z'])
    // Cada intento con su propia hora de mandar, posterior a la venta.
    expect(enviadas[0].venta.enviadaEn).not.toBe(enviadas[1].venta.enviadaEn)
    expect(Date.parse(enviadas[0].venta.enviadaEn)).toBeGreaterThan(Date.parse(enviadas[0].venta.hechaEn))
    expect(enviadas.every((e) => e.sucursal === 'local-1')).toBe(true)
    expect(r.subidas).toHaveLength(2)
    expect(cola.foto().ventas).toEqual([])
  })

  it('sin red corta ahí: la venta queda, y el reintento manda la MISMA clave con otra hora de mandar', async () => {
    const { cola, enviadas, agregar } = armar({ respuestas: [new SinConexionError()] })
    await agregar('c1', '2026-10-30T14:00:00.000Z')
    await agregar('c2', '2026-10-30T14:05:00.000Z')
    await cola.subir()
    // No se insistió con la segunda: tampoco iba a llegar.
    expect(enviadas.map((e) => e.venta.claveIdempotencia)).toEqual(['c1'])
    expect(cola.foto().porSubir).toBe(2)
    expect(cola.foto().ventas[0].ultimoError).toMatch(/conectarnos/)
    await cola.subir()
    expect(enviadas.map((e) => e.venta.claveIdempotencia)).toEqual(['c1', 'c1', 'c2'])
    expect(enviadas[1].venta.enviadaEn).not.toBe(enviadas[0].venta.enviadaEn)
    expect(enviadas[1].venta.hechaEn).toBe(enviadas[0].venta.hechaEn)
    expect(cola.foto().porSubir).toBe(0)
  })

  it('un 4xx no se repite: queda con problema y su mensaje, y las demás siguen', async () => {
    const { cola, enviadas, agregar } = armar({ respuestas: [new RespuestaConError('Los pagos no cuadran con la venta', 409, null)] })
    await agregar('c1', '2026-10-30T14:00:00.000Z')
    await agregar('c2', '2026-10-30T14:05:00.000Z')
    const r = await cola.subir()
    expect(r.subidas.map((s) => s.venta.clave)).toEqual(['c2'])
    expect(r.conProblema.map((v) => v.clave)).toEqual(['c1'])
    expect(cola.foto()).toMatchObject({ porSubir: 0, conProblema: 1 })
    expect(cola.foto().ventas[0]).toMatchObject({ estado: 'con_problema', problema: 'Los pagos no cuadran con la venta' })
    // Subir de nuevo no la vuelve a mandar.
    await cola.subir()
    expect(enviadas).toHaveLength(2)
  })

  it('reintentar la con problema la manda con la misma clave; descartar la borra', async () => {
    const { cola, enviadas, agregar, almacen } = armar({
      respuestas: [new RespuestaConError('La caja está cerrada', 409, null), new RespuestaConError('Otra vez no', 409, null)],
    })
    await agregar('c1', '2026-10-30T14:00:00.000Z')
    await cola.subir()
    await cola.reintentar('c1')
    expect(enviadas.map((e) => e.venta.claveIdempotencia)).toEqual(['c1', 'c1'])
    expect(cola.foto().ventas[0].problema).toBe('Otra vez no')
    await cola.descartar('c1', () => Promise.resolve())
    expect(await almacen.todos()).toEqual([])
    expect(cola.foto().ventas).toEqual([])
  })

  it('DESCARTAR PIDE LA CLAVE DE UN ADMINISTRADOR (M18): si el servidor no la acepta, la venta sigue en la cola', async () => {
    const { cola, agregar, almacen } = armar({ respuestas: [new RespuestaConError('La caja está cerrada', 409, null)] })
    await agregar('c1', '2026-10-30T14:00:00.000Z')
    await cola.subir()
    const anotadas: string[] = []
    await expect(
      cola.descartar('c1', (v) => {
        anotadas.push(v.clave)
        return Promise.reject(new RespuestaConError('Esa no es una clave de administrador', 409, null))
      }),
    ).rejects.toThrow('Esa no es una clave de administrador')
    expect(anotadas).toEqual(['c1'])
    expect(await almacen.todos()).toHaveLength(1)
    expect(cola.foto().conProblema).toBe(1)
  })

  it('al servidor le dice qué se descarta: la clave del administrador, cuánto, cuándo, el folio y el motivo', async () => {
    const { cola, agregar } = armar({ respuestas: [new RespuestaConError('La caja está cerrada', 409, null)] })
    const guardada = await agregar('c1', '2026-10-30T14:00:00.000Z')
    await cola.subir()
    const conProblema = cola.guardada('c1')!
    expect(descarteDe(conProblema, 'clave-del-jefe')).toEqual({
      clave: 'clave-del-jefe',
      claveIdempotencia: 'c1',
      total: 1000,
      hechaEn: '2026-10-30T14:00:00.000Z',
      problema: 'La caja está cerrada',
    })
    const conFolio = { ...guardada, venta: { ...guardada.venta, folio: 1203, dispositivoId: 'caja-7' } }
    expect(descarteDe(conFolio, 'x')).toMatchObject({ folio: 1203, dispositivoId: 'caja-7' })
  })

  it('el servidor caído no frena a las demás, y la venta se vuelve a probar en la próxima subida', async () => {
    const { cola, enviadas, agregar } = armar({ respuestas: [new ErrorDelSistemaError(500)] })
    await agregar('c1', '2026-10-30T14:00:00.000Z')
    await agregar('c2', '2026-10-30T14:05:00.000Z')
    await cola.subir()
    expect(enviadas.map((e) => e.venta.claveIdempotencia)).toEqual(['c1', 'c2'])
    expect(cola.foto()).toMatchObject({ porSubir: 1, conProblema: 0 })
    await cola.subir()
    expect(cola.foto().porSubir).toBe(0)
  })

  it('solo sube y muestra las del negocio de la sesión abierta', async () => {
    const { cola, enviadas, agregar } = armar({ negocio: 'aromos' })
    await agregar('mia', '2026-10-30T14:00:00.000Z')
    await agregar('de-otro', '2026-10-30T14:01:00.000Z', 'otro-negocio')
    expect(cola.foto().ventas.map((v) => v.clave)).toEqual(['mia'])
    await cola.subir()
    expect(enviadas.map((e) => e.venta.claveIdempotencia)).toEqual(['mia'])
  })

  it('con el candado tomado en otra pestaña no hace nada', async () => {
    const ocupado: Candado = async () => false
    const { cola, enviadas, agregar } = armar({ candado: ocupado })
    await agregar('c1', '2026-10-30T14:00:00.000Z')
    const r = await cola.subir()
    expect(r.ocupada).toBe(true)
    expect(enviadas).toEqual([])
  })

  it('antes de subir lee la base: lo que otra pestaña ya subió no se manda de nuevo', async () => {
    const { cola, almacen, enviadas, agregar } = armar()
    await agregar('c1', '2026-10-30T14:00:00.000Z')
    await almacen.quitar('c1')
    await cola.subir()
    expect(enviadas).toEqual([])
  })

  it('lo guardado sobrevive a recargar: otra cola sobre la misma base lo encuentra', async () => {
    const primera = armar()
    await primera.agregar('c1', '2026-10-30T14:00:00.000Z')
    const despues = armar({ inicial: await primera.almacen.todos() })
    await despues.cola.cargar()
    expect(despues.cola.foto().porSubir).toBe(1)
  })

  it('enOrden: por la hora de la venta y, si empatan, por el orden en que se guardaron', () => {
    const base = { negocio: 'n', sucursal: null, vista: VISTA, estado: 'por_subir' as const, problema: null, ultimoError: null, intentos: 0 }
    const a = { ...base, clave: 'a', orden: 2, venta: sinLaHoraDeMandar(venta('a', '2026-10-30T14:00:00.000Z')) }
    const b = { ...base, clave: 'b', orden: 1, venta: sinLaHoraDeMandar(venta('b', '2026-10-30T14:00:00.000Z')) }
    const c = { ...base, clave: 'c', orden: 0, venta: sinLaHoraDeMandar(venta('c', '2026-10-30T15:00:00.000Z')) }
    expect(enOrden([c, a, b]).map((v) => v.clave)).toEqual(['b', 'a', 'c'])
  })
})

describe('la boleta con folio propio (30-10-2026)', () => {
  const conFolio = (clave: string): VentaDeLaCaja => ({ ...venta(clave, '2026-10-30T14:00:00.000Z'), folio: 1203, dispositivoId: '7f3a2b1c-0000-4000-8000-000000000001' })

  it('sube con el folio y la caja que la imprimió, en cada intento', async () => {
    const { cola, enviadas } = armar({ respuestas: [new SinConexionError()] })
    await cola.agregar({ venta: sinLaHoraDeMandar(conFolio('f1')), vista: { ...VISTA, folio: 1203 }, negocio: 'aromos', sucursal: 'local-1' })
    await cola.subir()
    await cola.subir()
    expect(enviadas).toHaveLength(2)
    for (const e of enviadas) {
      expect(e.venta).toMatchObject({ claveIdempotencia: 'f1', folio: 1203, dispositivoId: '7f3a2b1c-0000-4000-8000-000000000001', hechaEn: '2026-10-30T14:00:00.000Z' })
    }
  })

  it('si el servidor dice que el folio no vale, queda con problema y su mensaje', async () => {
    const { cola, agregar } = armar({
      respuestas: [new RespuestaConError('El folio 1203 ya lo usó otra venta.', 409, { code: 'FOLIO_DE_LA_CAJA_NO_VALE' })],
    })
    await cola.agregar({ venta: sinLaHoraDeMandar(conFolio('f1')), vista: { ...VISTA, folio: 1203 }, negocio: 'aromos', sucursal: 'local-1' })
    await agregar('c2', '2026-10-30T14:05:00.000Z')
    const r = await cola.subir()
    expect(r.conProblema.map((v) => v.clave)).toEqual(['f1'])
    expect(r.subidas.map((s) => s.venta.clave)).toEqual(['c2'])
    expect(cola.foto().ventas[0]).toMatchObject({ estado: 'con_problema', problema: 'El folio 1203 ya lo usó otra venta.' })
  })

  it('si el folio se anuló porque la caja se dio por perdida, queda con problema y no se repite sola', async () => {
    const mensaje =
      'El folio 1203 se anuló porque la caja se dio por perdida, y ya no vale para ninguna boleta. Esta venta no puede subir con él: revísala con quien administra la boleta electrónica.'
    const { cola, enviadas } = armar({ respuestas: [new RespuestaConError(mensaje, 409, { code: 'FOLIO_DE_LA_CAJA_NO_VALE' })] })
    await cola.agregar({ venta: sinLaHoraDeMandar(conFolio('f1')), vista: { ...VISTA, folio: 1203 }, negocio: 'aromos', sucursal: 'local-1' })
    const r = await cola.subir()
    await cola.subir()
    expect(r.conProblema.map((v) => v.clave)).toEqual(['f1'])
    expect(enviadas).toHaveLength(1)
    expect(cola.foto().ventas[0]).toMatchObject({ estado: 'con_problema', problema: mensaje })
  })
})

/*
 * LA VENTA QUE NO SE PUDO GUARDAR SE SABE (auditoría del front 12-11-2026,
 * C5). Con el disco lleno la venta quedaba solo en la memoria de la pestaña y
 * la pantalla decía "queda guardada en este computador": un F5 la borraba.
 */
describe('con el disco lleno', () => {
  function colaConElDiscoLleno() {
    const almacen = almacenEnMemoria<VentaPorSubir>()
    let lleno = true
    const enviadas: string[] = []
    const cola = new ColaDeVentas(
      { ...almacen, poner: (v) => (lleno ? Promise.resolve(false) : almacen.poner(v)) },
      async (v) => {
        enviadas.push(v.claveIdempotencia)
        return { ventaId: `v-${v.claveIdempotencia}`, correlativo: enviadas.length, yaExistia: false }
      },
      { candado: libre, negocio: () => 'aromos', ahora: () => new Date('2026-10-30T15:00:00.000Z') },
    )
    const agregar = (clave: string) =>
      cola.agregar({ venta: sinLaHoraDeMandar(venta(clave, '2026-10-30T14:00:00.000Z')), vista: VISTA, negocio: 'aromos', sucursal: 'local-1' })
    return { cola, agregar, vaciar: () => void (lleno = false) }
  }

  it('la venta queda en la cola para subir, pero marcada como no guardada en el computador', async () => {
    const { cola, agregar } = colaConElDiscoLleno()

    await agregar('v1')

    expect(cola.quedoEnElComputador('v1')).toBe(false)
    expect(cola.foto()).toMatchObject({ porSubir: 1, sinGuardar: 1 })
  })

  it('al subirse deja de contar como no guardada', async () => {
    const { cola, agregar } = colaConElDiscoLleno()
    await agregar('v1')

    await cola.subir()

    expect(cola.foto()).toMatchObject({ porSubir: 0, sinGuardar: 0 })
  })

  it('con el disco bien, la venta queda guardada y no hay aviso', async () => {
    const { cola, agregar, vaciar } = colaConElDiscoLleno()
    vaciar()

    await agregar('v1')

    expect(cola.quedoEnElComputador('v1')).toBe(true)
    expect(cola.foto().sinGuardar).toBe(0)
  })
})
