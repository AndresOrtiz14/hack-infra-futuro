import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  borradorDeLaVenta,
  documentoDeOrigen,
  elegirVenta,
  opcionDeVenta,
  opcionesDeVenta,
  origenesQueFaltan,
  tituloDeVenta,
  TOPE_DE_ORIGENES,
  ventasDeLasNotas,
  type VentaNombrable,
} from './notas'

const boleta: VentaNombrable = {
  id: 'v-boleta',
  tipoDocumento: 'boleta',
  correlativo: 30,
  // Con folio, como toda boleta de verdad: sin él se muestra "sin folio".
  folioAsignado: 30,
  fecha: '2026-07-24T12:00:00.000Z',
  totales: { total: 1500 },
}
const interno: VentaNombrable = { id: 'v-interno', tipoDocumento: 'ticket', correlativo: 2 }
const factura: VentaNombrable = { id: 'v-factura', tipoDocumento: 'factura', correlativo: 4, folioAsignado: 4 }

/**
 * EL NOMBRE DEL DOCUMENTO. Estaba escrito a mano en tres pantallas como
 * "factura o si no boleta", así que el comprobante interno —que no es un
 * documento tributario y no existe para el SII— se llamaba "Boleta".
 */
describe('cómo se nombra el documento sobre el que va la nota', () => {
  it('la boleta y la factura se llaman por su nombre', () => {
    expect(tituloDeVenta(boleta)).toBe('Boleta N° 30')
    expect(tituloDeVenta(factura)).toBe('Factura N° 4')
  })

  it('la boleta se nombra con el número del papel, no con el interno', () => {
    // La boleta 816 salía como "Boleta N° 16" y el cajero no reconocía el
    // papel que el cliente tenía en la mano.
    const conFolio: VentaNombrable = { ...boleta, correlativo: 16, folioAsignado: 816 }
    expect(tituloDeVenta(conFolio)).toBe('Boleta N° 816')
    expect(documentoDeOrigen('v-boleta', [conFolio])).toBe('Boleta N° 816')
    expect(opcionDeVenta(conFolio)).toContain('Boleta N° 816')
    // Cuando el SII ya la aceptó, el folio también está en la venta.
    expect(tituloDeVenta({ ...boleta, correlativo: 16, folio: 816, folioAsignado: null })).toBe('Boleta N° 816')
  })

  it('el comprobante interno NO se llama boleta', () => {
    expect(tituloDeVenta(interno)).toBe('Comprobante interno N° 2')
    expect(tituloDeVenta(interno)).not.toContain('Boleta')
  })

  it('sin número todavía es un borrador', () => {
    expect(tituloDeVenta({ id: 'v', tipoDocumento: 'boleta', correlativo: null })).toBe(
      'Boleta en borrador',
    )
  })

  it('nombra la venta de origen a partir de su id', () => {
    expect(documentoDeOrigen('v-interno', [boleta, interno])).toBe('Comprobante interno N° 2')
  })

  it('cuando la venta de origen no está, no inventa un nombre', () => {
    expect(documentoDeOrigen('v-que-no-vino', [boleta])).toBe('')
    expect(documentoDeOrigen(undefined, [boleta])).toBe('')
  })

  it('la opción del desplegable trae fecha y total cuando los hay', () => {
    expect(opcionDeVenta(boleta)).toContain('Boleta N° 30')
    expect(opcionDeVenta(boleta)).toContain('$1.500')
    expect(opcionDeVenta(interno)).toBe('Comprobante interno N° 2 · $0')
  })
})

/**
 * ELEGIR LA VENTA. El caso que motivó todo: se entra desde "Mis ventas · Anular
 * con nota de crédito" con el id de una venta que no está entre las últimas
 * 300, y el código hacía `?? emitidas[0]`. La nota de crédito se armaba sobre
 * LA ÚLTIMA VENTA DEL DÍA: se devolvía plata de una boleta que nadie pidió
 * anular, y la que sí se quería anular quedaba viva.
 */
describe('sobre qué venta se hace la nota', () => {
  const recientes = [boleta, factura]

  it('la venta pedida desde Mis ventas, cuando está entre las recientes', () => {
    const r = elegirVenta({ pedida: 'v-factura', recientes })
    expect(r).toEqual({ estado: 'elegida', venta: factura })
  })

  it('la venta pedida que no está entre las recientes, traída por id', () => {
    const vieja: VentaNombrable = { id: 'v-marzo', tipoDocumento: 'boleta', correlativo: 7, folioAsignado: 7 }
    const r = elegirVenta({ pedida: 'v-marzo', recientes, traida: vieja })
    expect(r).toEqual({ estado: 'elegida', venta: vieja })
  })

  it('NO cae en otra venta cuando la pedida no aparece', () => {
    const r = elegirVenta({ pedida: 'v-marzo', recientes, traida: null })
    expect(r).toEqual({ estado: 'no-esta', id: 'v-marzo' })
    // Lo importante no es el rótulo: es que no quedó elegida la primera.
    expect(r).not.toEqual({ estado: 'elegida', venta: recientes[0] })
  })

  it('mientras la busca no decide nada', () => {
    expect(elegirVenta({ pedida: 'v-marzo', recientes, cargando: true })).toEqual({
      estado: 'buscando',
    })
  })

  it('lo que la persona elige en el desplegable le gana a lo que vino en la URL', () => {
    const r = elegirVenta({ elegida: 'v-factura', pedida: 'v-boleta', recientes })
    expect(r).toEqual({ estado: 'elegida', venta: factura })
  })

  it('sin venta pedida, la primera de la lista es un default cómodo', () => {
    expect(elegirVenta({ recientes })).toEqual({ estado: 'elegida', venta: boleta })
  })

  it('sin ventas emitidas no hay nada sobre qué hacer la nota', () => {
    expect(elegirVenta({ recientes: [] })).toEqual({ estado: 'sin-ventas' })
  })

  /**
   * LA QUE FALLA SIEMPRE NO SE PROPONE SOLA. Al abrir la pantalla quedaba
   * elegida la última venta del día, que casi siempre es la que el SII todavía
   * no acepta: lo primero que se veía era un error rojo sobre una venta que
   * nadie había elegido, y el formulario no aparecía.
   */
  it('sin venta pedida, la primera que ADMITE la nota', () => {
    const r = elegirVenta({ recientes, sirve: (v) => v.id !== 'v-boleta' })
    expect(r).toEqual({ estado: 'elegida', venta: factura })
  })

  it('si ninguna admite la nota igual se propone la primera, para poder explicar por qué', () => {
    const r = elegirVenta({ recientes, sirve: () => false })
    expect(r).toEqual({ estado: 'elegida', venta: boleta })
  })

  it('la venta pedida desde Mis ventas se respeta aunque no admita la nota', () => {
    const r = elegirVenta({ pedida: 'v-boleta', recientes, sirve: () => false })
    expect(r).toEqual({ estado: 'elegida', venta: boleta })
  })

  it('la venta traída por id aparece en el desplegable', () => {
    const vieja: VentaNombrable = { id: 'v-marzo', tipoDocumento: 'boleta', correlativo: 7, folioAsignado: 7 }
    expect(opcionesDeVenta(recientes, vieja).map((v) => v.id)).toEqual([
      'v-marzo',
      'v-boleta',
      'v-factura',
    ])
    // Y no se repite si ya estaba.
    expect(opcionesDeVenta(recientes, boleta)).toHaveLength(2)
    expect(opcionesDeVenta(recientes, null)).toHaveLength(2)
  })
})

describe('el borrador que ya existe para esa venta', () => {
  it('se reusa en vez de apilar uno nuevo por cada reintento', () => {
    const borradores = [
      { id: 'n1', comprobanteId: 'v-boleta' },
      { id: 'n2', comprobanteId: 'v-factura' },
    ]
    expect(borradorDeLaVenta(borradores, 'v-factura')?.id).toBe('n2')
    expect(borradorDeLaVenta(borradores, 'v-otra')).toBeUndefined()
  })
})

/**
 * EL DOCUMENTO DE ORIGEN DE UNA NOTA VIEJA.
 *
 * La lista de notas dice "sobre Boleta N° 30" buscando la venta entre las
 * recientes. Desde que la nota se puede hacer sobre una venta que NO está entre
 * ellas, justo esa nota quedaba con un guión: la única fila que no se podía
 * leer era la que el arreglo hizo posible. Lo que la nota trae es un uuid, así
 * que sin ir a buscar la venta no hay nombre que poner.
 */
describe('las ventas que la lista de notas tiene que ir a buscar', () => {
  const notas = [
    { id: 'n1', comprobanteId: 'v-boleta' },
    { id: 'n2', comprobanteId: 'v-marzo' },
  ]

  it('pide la que no está entre las recientes', () => {
    expect(origenesQueFaltan(notas, [boleta])).toEqual(['v-marzo'])
  })

  it('no pide las que ya están, ni pide dos veces la misma', () => {
    expect(origenesQueFaltan(notas, [boleta, { id: 'v-marzo' }])).toEqual([])
    const repetidas = [
      { id: 'n1', comprobanteId: 'v-marzo' },
      { id: 'n2', comprobanteId: 'v-marzo' },
    ]
    expect(origenesQueFaltan(repetidas, [])).toEqual(['v-marzo'])
  })

  it('una nota sin comprobante no pide nada', () => {
    const raras: { id: string; comprobanteId?: unknown }[] = [
      { id: 'n1' },
      { id: 'n2', comprobanteId: 42 },
    ]
    expect(origenesQueFaltan(raras, [])).toEqual([])
  })

  it('con una lista larguísima no dispara una consulta por fila', () => {
    const muchas = Array.from({ length: 200 }, (_, i) => ({ id: `n${i}`, comprobanteId: `v${i}` }))
    expect(origenesQueFaltan(muchas, [])).toHaveLength(TOPE_DE_ORIGENES)
  })
})

describe('traer esas ventas del servidor', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  /** Contesta la venta pedida, salvo las que se le digan que no existen. */
  function servidor(sinPermiso: string[] = []) {
    const pedidos: string[] = []
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const id = url.split('/ventas/')[1]
        pedidos.push(id)
        const existe = !sinPermiso.includes(id)
        return {
          ok: existe,
          status: existe ? 200 : 404,
          text: async () => (existe ? JSON.stringify({ id, tipoDocumento: 'boleta', correlativo: 7, folioAsignado: 7 }) : ''),
          json: async () => ({}),
        } as unknown as Response
      }),
    )
    return pedidos
  }

  const notas = [
    { id: 'n1', comprobanteId: 'v-boleta' },
    { id: 'n2', comprobanteId: 'v-marzo' },
  ]

  it('trae la vieja y no vuelve a pedir las que ya están', async () => {
    const pedidos = servidor()
    const traidas = await ventasDeLasNotas(notas, [boleta])
    expect(pedidos).toEqual(['v-marzo'])
    expect(traidas.map((v) => v.id)).toEqual(['v-marzo'])
    // Y con eso la lista ya puede nombrarla en vez de poner un guión.
    expect(documentoDeOrigen('v-marzo', [boleta, ...traidas])).toBe('Boleta N° 7')
  })

  it('la venta que no se puede traer deja esa fila con el guión y nada más', async () => {
    servidor(['v-marzo'])
    const traidas = await ventasDeLasNotas(notas, [boleta])
    expect(traidas).toEqual([])
    expect(documentoDeOrigen('v-marzo', [boleta, ...traidas])).toBe('')
  })
})
