import { describe, expect, it } from 'vitest'
import {
  aNombreDeQuien,
  avisoDeBoletaPendiente,
  avisosDeFolios,
  avisoSinFolios,
  cobroQueSeOfrece,
  documentoAlCambiarLaEmision,
  documentoPorDefecto,
  sinFoliosPara,
  ventaSinIva,
  textoDelCobro,
} from './documento-de-venta'

describe('con qué documento arranca la venta', () => {
  it('con SII arranca en boleta; sin SII, en comprobante interno', () => {
    expect(documentoPorDefecto(true)).toBe('boleta')
    expect(documentoPorDefecto(false)).toBe('ticket')
  })

  it('si el SII aparece después (la configuración llegó tarde), vuelve a boleta', () => {
    expect(documentoAlCambiarLaEmision('ticket', true, false)).toBe('boleta')
  })

  it('pero respeta el comprobante interno que alguien eligió a mano para esta venta', () => {
    expect(documentoAlCambiarLaEmision('ticket', true, true)).toBe('ticket')
  })

  it('sin SII siempre es interno, y la factura elegida no se toca mientras haya SII', () => {
    expect(documentoAlCambiarLaEmision('boleta', false, false)).toBe('ticket')
    expect(documentoAlCambiarLaEmision('factura', true, false)).toBe('factura')
  })
})

describe('lo que dice el botón de cobrar', () => {
  const monto = '$5.540'

  it('dice con qué documento sale la venta', () => {
    expect(textoDelCobro({ documento: 'boleta', emiteConSii: true, fiado: false, monto })).toBe('Cobrar con boleta $5.540')
    expect(textoDelCobro({ documento: 'factura', emiteConSii: true, fiado: false, monto })).toBe('Cobrar con factura $5.540')
    expect(textoDelCobro({ documento: 'ticket', emiteConSii: true, fiado: false, monto })).toBe('Cobrar sin boleta $5.540')
  })

  it('al fiar también', () => {
    expect(textoDelCobro({ documento: 'boleta', emiteConSii: true, fiado: true, monto })).toBe('Fiar con boleta $5.540')
  })

  it('al negocio sin SII no le repite "sin boleta" en cada venta', () => {
    expect(textoDelCobro({ documento: 'ticket', emiteConSii: false, fiado: false, monto })).toBe('Cobrar $5.540')
  })
})

describe('sin folios', () => {
  it('sin folios de boleta la venta NO pasa sola a comprobante interno: lo elige el cajero', () => {
    expect(documentoPorDefecto(true)).toBe('boleta')
    expect(documentoAlCambiarLaEmision('boleta', true, false)).toBe('boleta')
  })

  it('el comprobante interno elegido a mano se respeta', () => {
    expect(documentoAlCambiarLaEmision('ticket', true, true)).toBe('ticket')
  })

  it('la factura elegida no se toca', () => {
    expect(documentoAlCambiarLaEmision('factura', true, false)).toBe('factura')
  })

  it('cuenta los folios de cada documento por su código del SII', () => {
    const folios = { '39': 0, '33': 12 }
    expect(sinFoliosPara('boleta', folios)).toBe(true)
    expect(sinFoliosPara('factura', folios)).toBe(false)
    expect(sinFoliosPara('factura', { '39': 50 })).toBe(true)
    expect(sinFoliosPara('ticket', folios)).toBe(false)
  })

  it('LA VENTA SIN IVA mira los folios de la boleta exenta (41), no los de 39', () => {
    const conBoletaSinExenta = { '39': 120 }
    expect(sinFoliosPara('boleta', conBoletaSinExenta, true)).toBe(true)
    expect(sinFoliosPara('boleta', conBoletaSinExenta, false)).toBe(false)
    expect(sinFoliosPara('boleta', { '39': 0, '41': 30 }, true)).toBe(false)
    expect(sinFoliosPara('factura', { '33': 10 }, true)).toBe(true)
    expect(sinFoliosPara('factura', { '33': 0, '34': 5 }, true)).toBe(false)
  })

  it('la venta es exenta solo si ninguna línea lleva IVA, y la cuenta vacía no lo es', () => {
    expect(ventaSinIva([{ tasaIva: '0' }, { tasaIva: '0' }])).toBe(true)
    expect(ventaSinIva([{ tasaIva: '0' }, { tasaIva: '19' }])).toBe(false)
    expect(ventaSinIva([])).toBe(false)
  })

  it('el aviso y el botón nombran el documento exento cuando es el que falta', () => {
    expect(avisoSinFolios('boleta', true, true)).toContain('No quedan folios de boleta exenta')
    expect(
      cobroQueSeOfrece({
        documento: 'factura',
        emiteConSii: true,
        fiado: false,
        monto: '$1.000',
        sinFolios: true,
        faltaElegirAQuienSeFactura: false,
        exenta: true,
      }).texto,
    ).toBe('No quedan folios de factura exenta')
  })

  it('SIN SABER NO SE FRENA NADA: si el servidor no contestó, se vende como siempre', () => {
    expect(sinFoliosPara('boleta', null)).toBe(false)
    expect(sinFoliosPara('boleta', undefined)).toBe(false)
  })

  it('al cajero no se lo manda a Configuración, que no puede abrir', () => {
    expect(avisoSinFolios('boleta', false)).toContain('Avísale al administrador')
    expect(avisoSinFolios('boleta', false)).not.toContain('Configuración')
    expect(avisoSinFolios('boleta', true)).toContain('Configuración, pestaña SII')
  })
})

describe('el botón grande de cobrar con factura', () => {
  const base = { emiteConSii: true, fiado: false, monto: '$1.000', sinFolios: false, faltaElegirAQuienSeFactura: false }

  it('sin folios de factura no ofrece cobrar con factura: dice por qué y no se aprieta', () => {
    const b = cobroQueSeOfrece({ ...base, documento: 'factura', sinFolios: true })
    expect(b).toEqual({ texto: 'No quedan folios de factura', habilitado: false })
    expect(b.texto).not.toMatch(/Cobrar con factura/)
  })

  it('sin elegir a quién se factura, lo pide y no se aprieta', () => {
    expect(cobroQueSeOfrece({ ...base, documento: 'factura', faltaElegirAQuienSeFactura: true })).toEqual({
      texto: 'Elige a quién le facturas',
      habilitado: false,
    })
  })

  it('con folios y cliente elegido, cobra con factura como siempre', () => {
    expect(cobroQueSeOfrece({ ...base, documento: 'factura' })).toEqual({
      texto: 'Cobrar con factura $1.000',
      habilitado: true,
    })
  })

  it('el comprobante interno no gasta folios: se cobra aunque no queden', () => {
    expect(cobroQueSeOfrece({ ...base, documento: 'ticket', sinFolios: true })).toEqual({
      texto: 'Cobrar sin boleta $1.000',
      habilitado: true,
    })
  })

  it('el negocio sin SII cobra como siempre', () => {
    expect(cobroQueSeOfrece({ ...base, emiteConSii: false, documento: 'ticket', sinFolios: true }).habilitado).toBe(true)
  })
})

describe('a nombre de quién va la venta', () => {
  it('la factura NO toma sola al primer cliente: parte vacía hasta que se elige', () => {
    expect(aNombreDeQuien({ documento: 'factura', fiado: false, elegidoId: '', consumidorFinalId: 'cf' })).toBe('')
    expect(aNombreDeQuien({ documento: 'factura', fiado: false, elegidoId: 'pedrito', consumidorFinalId: 'cf' })).toBe(
      'pedrito',
    )
  })

  it('la boleta y el interno van al Consumidor Final aunque haya alguien elegido', () => {
    expect(aNombreDeQuien({ documento: 'boleta', fiado: false, elegidoId: 'pedrito', consumidorFinalId: 'cf' })).toBe('cf')
    expect(aNombreDeQuien({ documento: 'ticket', fiado: false, elegidoId: '', consumidorFinalId: undefined })).toBe('')
  })

  it('el fiado va a quien se eligió', () => {
    expect(aNombreDeQuien({ documento: 'boleta', fiado: true, elegidoId: '', consumidorFinalId: 'cf' })).toBe('')
  })
})

/**
 * SIN FOLIOS DE BOLETA SE VENDE CON "BOLETA PENDIENTE" (H7 del 03-12-2026).
 * Antes Vender bloqueaba el cobro y la única salida era el interno con la clave
 * del dueño en cada venta. Ahora se cobra como boleta, la venta queda en
 * "ventas sin boleta" y sale al cargar folios.
 */
describe('Sin folios se vende con boleta pendiente', () => {
  const base = { emiteConSii: true, fiado: false, monto: '$1.000', sinFolios: true, faltaElegirAQuienSeFactura: false }
  const sinNada = { '39': 0, '41': 0, '33': 0, '34': 0 }

  it('el botón dice que la boleta sale al cargar folios, y se aprieta', () => {
    expect(cobroQueSeOfrece({ ...base, documento: 'boleta' })).toEqual({
      texto: 'Cobrar con boleta (sale al cargar folios) $1.000',
      habilitado: true,
    })
    expect(cobroQueSeOfrece({ ...base, documento: 'boleta', fiado: true }).texto).toBe(
      'Fiar con boleta (sale al cargar folios) $1.000',
    )
  })

  it('sin folios de boleta avisa en amarillo y no frena; sin folios de factura sigue frenando', () => {
    const boleta = avisosDeFolios({ documento: 'boleta', emiteConSii: true, folios: sinNada, exenta: false, puedeCargarFolios: true })
    expect(boleta).toEqual({
      sinFolios: true,
      frena: null,
      boletaPendiente: 'No quedan folios: las ventas salen con boleta pendiente. Carga folios en Configuración.',
    })
    const factura = avisosDeFolios({ documento: 'factura', emiteConSii: true, folios: sinNada, exenta: false, puedeCargarFolios: true })
    expect(factura.frena).toContain('No quedan folios de factura')
    expect(factura.boletaPendiente).toBeNull()
  })

  it('al cajero le dice a quién avisarle, y nombra la boleta exenta si es la que falta', () => {
    expect(avisoDeBoletaPendiente(false)).toBe(
      'No quedan folios: las ventas salen con boleta pendiente. Avísale al administrador para que cargue folios.',
    )
    expect(avisoDeBoletaPendiente(true, true)).toContain('No quedan folios de boleta exenta')
  })

  it('con folios, con el interno, sin SII o sin saber, no dice nada', () => {
    const nada = { sinFolios: false, frena: null, boletaPendiente: null }
    const entrada = { emiteConSii: true, exenta: false, puedeCargarFolios: true }
    expect(avisosDeFolios({ ...entrada, documento: 'boleta', folios: { '39': 10 } })).toEqual(nada)
    expect(avisosDeFolios({ ...entrada, documento: 'ticket', folios: sinNada })).toEqual(nada)
    expect(avisosDeFolios({ ...entrada, emiteConSii: false, documento: 'boleta', folios: sinNada })).toEqual(nada)
    expect(avisosDeFolios({ ...entrada, documento: 'boleta', folios: null })).toEqual(nada)
  })
})
