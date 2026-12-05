import { describe, expect, it } from 'vitest'
import { avisoDeCifras, cifrasDeVentas, estadosDelResumen, elServidorBusco, elServidorFiltro, MEDIOS_DEL_FILTRO } from './cifras-de-ventas'

function venta(total: number, estado = 'emitida', acreditado = 0) {
  return { estado, totales: { total }, acreditado }
}

/**
 * EL CASO REAL: don Claudio, filtro "Mes". El listado baja de a 100, así que la
 * pantalla sumaba 100 documentos y $294.601 cuando el mes tenía 109 y $324.251.
 */
describe('los números de arriba en Mis ventas', () => {
  const cargadas = Array.from({ length: 100 }, () => venta(2946))

  it('con el resumen del servidor muestra el filtro entero, no la tanda cargada', () => {
    const r = cifrasDeVentas({
      resumen: { cantidad: 109, monto: 324251 },
      cargadas,
      faltan: 9,
      busca: '',
    })
    expect(r.cantidad).toBe(109)
    expect(r.monto).toBe(324251)
    expect(r.parcial).toBe(false)
  })

  it('sin resumen del servidor suma lo cargado y lo dice', () => {
    const r = cifrasDeVentas({ resumen: null, cargadas, faltan: 9, busca: '' })
    expect(r.cantidad).toBe(100)
    expect(r.monto).toBe(294600)
    expect(r.parcial).toBe(true)
  })

  it('si está todo cargado, lo de la pantalla no es parcial', () => {
    const r = cifrasDeVentas({ resumen: null, cargadas: [venta(1000)], faltan: 0, busca: '' })
    expect(r).toEqual({ cantidad: 1, monto: 1000, promedio: 1000, parcial: false, motivo: null })
  })

  it('contra un servidor que no entiende la búsqueda, se suma lo que se ve', () => {
    // No devuelve `busca`, así que no aplicó la búsqueda: sus 109 documentos
    // son los del período entero y responden otra pregunta que la tabla.
    const r = cifrasDeVentas({
      resumen: { cantidad: 109, monto: 324251 },
      cargadas: [venta(1000)],
      faltan: 9,
      busca: 'Jamón',
    })
    expect(r.cantidad).toBe(1)
    expect(r.monto).toBe(1000)
    expect(r.parcial).toBe(true)
  })

  it('al sumar lo cargado, un borrador no es una venta y lo devuelto no se cuenta', () => {
    const r = cifrasDeVentas({
      resumen: null,
      cargadas: [venta(1000), venta(500, 'borrador'), venta(800, 'congelada', 300)],
      faltan: 0,
      busca: '',
    })
    expect(r.cantidad).toBe(2)
    expect(r.monto).toBe(1500)
  })

  it('la venta promedio no divide por cero', () => {
    expect(cifrasDeVentas({ resumen: null, cargadas: [], faltan: 0, busca: '' }).promedio).toBe(0)
  })
})

/**
 * "VENDIDO" ES UNA SOLA COSA, LA DIGA QUIEN LA DIGA: los documentos vigentes
 * menos lo devuelto con notas de crédito. El resumen del servidor responde eso
 * (HiGestioSaaS/higestio-backend#134) y la cuenta de respaldo también, así que
 * sobre las mismas filas tienen que dar el mismo número. El día que una de las
 * dos deje de descontar las devoluciones, el "Vendido" sube justo lo devuelto y
 * don Claudio lo lee como plata que entró.
 */
describe('las dos fuentes del Vendido dan lo mismo', () => {
  // Una boleta de $59.500 devuelta entera y otra de $9.500 intacta.
  const cargadas = [venta(59500, 'congelada', 59500), venta(9500)]
  /** Lo que contesta el servidor sobre esas mismas dos filas. */
  const delServidor = { cantidad: 2, monto: 9500 }

  it('la cuenta de respaldo descuenta lo devuelto, igual que el servidor', () => {
    const respaldo = cifrasDeVentas({ resumen: null, cargadas, faltan: 0, busca: '' })
    const servidor = cifrasDeVentas({ resumen: delServidor, cargadas, faltan: 0, busca: '' })
    expect(respaldo.monto).toBe(servidor.monto)
    expect(respaldo.cantidad).toBe(servidor.cantidad)
    // Y el número es el neto, no el bruto: sumar los totales daría $69.000.
    expect(respaldo.monto).toBe(9500)
  })
})

/**
 * POR QUÉ LOS NÚMEROS NO SON DEL PERÍODO. Decía siempre "son de las N que están
 * cargadas", y con algo escrito en el buscador esa N eran las que coincidían y
 * no las cargadas: el que lo leía no entendía de qué le hablaban.
 */
describe('el aviso de abajo de las tarjetas', () => {
  const cargadas = [venta(1000)]

  it('sin resumen del servidor, el buscador habla de la búsqueda y no de las cargadas', () => {
    const r = cifrasDeVentas({ resumen: null, cargadas, faltan: 9, busca: 'Jamón' })
    expect(r.motivo).toBe('busqueda')
    // 100 cargadas, 1 coincide: el aviso no puede nombrar ninguno de los dos
    // números como si fuera "lo que está cargado".
    const aviso = avisoDeCifras(r, 100)
    expect(aviso).toBe(
      'Estos tres números son solo de lo que coincide con lo que buscaste, no de todo el período.',
    )
    expect(aviso).not.toContain('100')
    expect(aviso).not.toContain('cargadas')
  })

  it('sin resumen, buscando, el número nunca es el del período aunque esté todo cargado', () => {
    const r = cifrasDeVentas({ resumen: null, cargadas, faltan: 0, busca: 'Jamón' })
    expect(r.parcial).toBe(true)
    expect(r.motivo).toBe('busqueda')
  })

  it('sin buscador, dice cuántas están cargadas', () => {
    const r = cifrasDeVentas({ resumen: null, cargadas, faltan: 9, busca: '' })
    expect(r.motivo).toBe('carga')
    expect(avisoDeCifras(r, 100)).toBe(
      'Estos tres números son de las 100 que están cargadas, no de todo el período.',
    )
  })

  it('con el número del servidor no hay nada que avisar', () => {
    const r = cifrasDeVentas({ resumen: { cantidad: 109, monto: 324251 }, cargadas, faltan: 9, busca: '' })
    expect(avisoDeCifras(r, 100)).toBeNull()
  })
})

/**
 * EL BUSCADOR AHORA LO RESUELVE EL SERVIDOR, Y ESO CAMBIA EL NÚMERO GRANDE.
 *
 * Buscar "Jamón" filtraba en el navegador sobre las 100 filas cargadas, y estos
 * tres números se sumaban sobre ESAS. Con 209 ventas en el mes, el jamón que se
 * vendió en las otras 109 no entraba: la pantalla decía que se había vendido
 * menos jamón del que se vendió, y encima lo decía sin equivocarse en nada que
 * se pudiera notar. Ahora el resumen recibe la misma búsqueda y contesta por
 * todas.
 */
describe('cuando el servidor sí busca', () => {
  const cargadas = [venta(3570)]

  it('el número grande es el de TODAS las que coinciden, no el de las cargadas', () => {
    const r = cifrasDeVentas({
      // El servidor buscó "Jamón" en la base: 14 ventas por $49.980. En
      // pantalla alcanzó a bajar una sola.
      resumen: { cantidad: 14, monto: 49980, busca: 'Jamón' },
      cargadas,
      faltan: 13,
      busca: 'Jamón',
    })

    expect(r.cantidad).toBe(14)
    expect(r.monto).toBe(49980)
    // Y no hay nada que avisar: el número está completo para lo que se buscó.
    expect(r.parcial).toBe(false)
    expect(avisoDeCifras(r, 1)).toBeNull()
  })

  it('el mismo texto con espacios de más sigue siendo la misma búsqueda', () => {
    // La pantalla manda el texto recortado y el servidor devuelve lo que
    // aplicó. Si se compararan crudos, un espacio al final haría creer que el
    // servidor no entendió y el número volvería a ser el de lo cargado.
    const r = cifrasDeVentas({
      resumen: { cantidad: 14, monto: 49980, busca: 'Jamón' },
      cargadas,
      faltan: 13,
      busca: '  Jamón  ',
    })

    expect(r.cantidad).toBe(14)
    expect(r.parcial).toBe(false)
  })

  it('si el servidor contestó por OTRA búsqueda, no se le cree', () => {
    // La respuesta de la búsqueda anterior, que llegó tarde. Creerle sería
    // poner los números del jamón arriba de la tabla del pan.
    const r = cifrasDeVentas({
      resumen: { cantidad: 14, monto: 49980, busca: 'Jamón' },
      cargadas,
      faltan: 0,
      busca: 'Pan',
    })

    expect(r.cantidad).toBe(1)
    expect(r.monto).toBe(3570)
    expect(r.motivo).toBe('busqueda')
  })
})

/**
 * De esto cuelga si la tabla vuelve a filtrar las filas o no. Cuando el
 * servidor buscó, filtrarlas de nuevo en el navegador ESCONDE ventas: el
 * servidor también busca por RUT y por razón social, y el filtro de la pantalla
 * no mira eso, así que la tabla mostraría menos que el número de arriba.
 */
describe('elServidorBusco', () => {
  it('le cree cuando devuelve el mismo texto que se le mandó', () => {
    expect(elServidorBusco({ cantidad: 1, monto: 100, busca: 'Jamón' }, 'Jamón')).toBe(true)
    expect(elServidorBusco({ cantidad: 1, monto: 100, busca: 'Jamón' }, ' Jamón ')).toBe(true)
  })

  it('no le cree al servidor viejo, que descarta la búsqueda en silencio', () => {
    // Sin el campo `busca` no hay forma de saber que la aplicó, y de hecho no
    // la aplicó: contestó por el período entero.
    expect(elServidorBusco({ cantidad: 109, monto: 324251 }, 'Jamón')).toBe(false)
  })

  it('sin resumen no hay nada que creer', () => {
    expect(elServidorBusco(null, 'Jamón')).toBe(false)
    expect(elServidorBusco(undefined, '')).toBe(false)
  })

  it('sin buscador, el resumen del período es el bueno', () => {
    expect(elServidorBusco({ cantidad: 109, monto: 324251, busca: null }, '')).toBe(true)
    // El servidor viejo tampoco se equivoca cuando no se busca nada.
    expect(elServidorBusco({ cantidad: 109, monto: 324251 }, '   ')).toBe(true)
  })
})

/**
 * "Vendido" es lo que existe tributariamente. Sin `?estado`, el servidor cuenta
 * TODO —borradores y anuladas incluidos—, así que el filtro del resumen es el
 * de la pantalla cruzado con los estados vigentes.
 */
describe('qué estados se le piden al resumen', () => {
  it('con todos los estados a la vista, solo los que cuentan como venta', () => {
    expect(estadosDelResumen('todas')).toEqual(['emitida', 'congelada'])
  })

  it('con un estado elegido que cuenta, solo ese', () => {
    expect(estadosDelResumen('emitida')).toEqual(['emitida'])
    expect(estadosDelResumen('congelada')).toEqual(['congelada'])
  })

  it('con borradores o anuladas no hay nada vendido que preguntar', () => {
    expect(estadosDelResumen('borrador')).toEqual([])
    expect(estadosDelResumen('anulada')).toEqual([])
  })
})

describe('los filtros de medio de pago y de persona', () => {
  it('se creen solo si el servidor los devuelve', () => {
    expect(elServidorFiltro({ cantidad: 1, monto: 100, medioPago: 'debito' }, { medioPago: 'debito' })).toBe(true)
    // El servidor anterior los descarta en silencio y no devuelve nada.
    expect(elServidorFiltro({ cantidad: 9, monto: 900 }, { medioPago: 'debito' })).toBe(false)
    expect(elServidorFiltro({ cantidad: 9, monto: 900 }, { vendedorId: 'u1' })).toBe(false)
  })

  it('sin filtros puestos no hay nada que confirmar', () => {
    expect(elServidorFiltro({ cantidad: 9, monto: 900 }, {})).toBe(true)
  })
})

describe('el filtro por medio de Mis ventas', () => {
  it('tiene todos los medios con que se cobra, cheque incluido, y el fiado', () => {
    expect(MEDIOS_DEL_FILTRO.map((m) => m.valor)).toEqual(['efectivo', 'debito', 'credito', 'transferencia', 'cheque', 'fiado'])
  })
})
