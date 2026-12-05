import { describe, expect, it } from 'vitest'
import {
  porQueNoSeCorrige,
  renglonesDelEncargo,
  anulacionDelEncargo,
  avisoDelRetiro,
  CLIENTE_NUEVO,
  diaSiguiente,
  cuerpoDelRetiro,
  documentoDelRetiro,
  documentosDelRetiro,
  nombreDelDocumentoDelRetiro,
  pideClaveParaEntregarSinBoleta,
  seRetiranManana,
  clientesParaEncargo,
  hayAlgoEncargado,
  itemsDelEncargo,
  pesosDe,
  quienRetira,
  tieneQuienRetira,
  totalDelEncargo,
} from './encargo'
import codigoDeEncargos from '../pages/Encargos.tsx?raw'

const cf = { id: 'cf', nombre: 'Consumidor Final', telefono: null, esConsumidorFinal: true }
const sofia = { id: 's', nombre: 'Sofía Pérez', telefono: ' 987654321 ', esConsumidorFinal: false }

describe('Quién viene a buscar el encargo', () => {
  it('no ofrece "Consumidor Final": al encargo hay que ponerle nombre', () => {
    expect(clientesParaEncargo([cf, sofia])).toEqual([sofia])
  })

  it('con cliente nuevo, sin nombre escrito no se puede tomar', () => {
    expect(tieneQuienRetira(CLIENTE_NUEVO, '  ')).toBe(false)
    expect(tieneQuienRetira(CLIENTE_NUEVO, 'Sofía')).toBe(true)
    expect(tieneQuienRetira('s', '')).toBe(true)
  })

  it('en la lista se ve el nombre y el teléfono para llamarla', () => {
    expect(quienRetira(sofia)).toEqual({ nombre: 'Sofía Pérez', telefono: '987654321' })
    expect(quienRetira({ ...sofia, telefono: '' })).toEqual({ nombre: 'Sofía Pérez', telefono: null })
    expect(quienRetira(undefined).nombre).toBe('Cliente')
  })
})

describe('Lo que se escribe en el encargo', () => {
  const torta = { productoId: '', descripcion: 'Torta mil hojas', cantidad: '1', precioUnitario: '15.000' }

  it('"15.000" son quince mil pesos, no $15', () => {
    expect(totalDelEncargo([torta])).toBe(15000)
    expect(itemsDelEncargo([torta])[0].precioUnitario).toBe(15000)
    expect(pesosDe('5.000')).toBe(5000)
  })

  it('medio kilo escrito con coma se puede tomar y vale la mitad', () => {
    const queso = { productoId: 'p', descripcion: 'Queso', cantidad: '0,5', precioUnitario: '12.000' }
    expect(hayAlgoEncargado([queso])).toBe(true)
    expect(totalDelEncargo([queso])).toBe(6000)
    expect(itemsDelEncargo([queso])).toEqual([
      { productoId: 'p', descripcion: 'Queso', cantidad: 0.5, precioUnitario: 12000 },
    ])
  })

  it('lo que entregan los campos ("0.5", "15000") se lee igual', () => {
    expect(totalDelEncargo([{ ...torta, cantidad: '0.5', precioUnitario: '15000' }])).toBe(7500)
  })

  it('sin precio o sin descripción no hay nada que tomar', () => {
    expect(hayAlgoEncargado([{ ...torta, precioUnitario: '' }])).toBe(false)
    expect(hayAlgoEncargado([{ ...torta, descripcion: '  ' }])).toBe(false)
    expect(itemsDelEncargo([{ ...torta, cantidad: '' }])).toEqual([])
  })
})

describe('anular pregunta por el abono (24-10-2026)', () => {
  const pesos = (n: number) => `$${n}`
  it('con abono no se anula hasta decir si se devolvió', () => {
    expect(anulacionDelEncargo(10000, null, pesos).puedeAnular).toBe(false)
  })
  it('si se lo devolvió, se manda devolverAbono y se dice que salió de la caja', () => {
    expect(anulacionDelEncargo(10000, true, pesos, { esAdmin: true })).toMatchObject({
      puedeAnular: true,
      decision: { devolverAbono: true },
      mensaje: 'Encargo anulado. El abono de $10000 salió de la caja.',
    })
  })
  it('si se queda con el abono, se dice y no sale nada', () => {
    expect(anulacionDelEncargo(10000, false, pesos).decision).toEqual({ devolverAbono: false })
  })
  it('sin abono, se anula sin preguntar', () => {
    expect(anulacionDelEncargo(0, null, pesos)).toMatchObject({ puedeAnular: true, decision: undefined, mensaje: 'Encargo anulado' })
  })
  it('el abono de antes, que no sabe con qué entró, pregunta con qué se devuelve', () => {
    // Antes salía siempre en efectivo, aunque lo hubiera pagado por transferencia.
    const r = anulacionDelEncargo(10000, true, pesos, { esAdmin: true, abonoSinMedio: 10000, medioPago: 'transferencia' })
    expect(r.preguntaElMedio).toBe(true)
    expect(r.decision).toEqual({ devolverAbono: true, medioPago: 'transferencia' })
    expect(anulacionDelEncargo(10000, true, pesos, { esAdmin: true, abonoSinMedio: 0 }).preguntaElMedio).toBe(false)
  })
  it('devolver saca plata: quien no es administrador escribe la clave de uno', () => {
    expect(anulacionDelEncargo(10000, true, pesos, { esAdmin: false })).toMatchObject({ pideClave: true, puedeAnular: false })
    expect(anulacionDelEncargo(10000, true, pesos, { esAdmin: false, clave: 'jefe' })).toMatchObject({
      puedeAnular: true,
      decision: { devolverAbono: true, clave: 'jefe' },
    })
    // Quedarse con el abono no mueve plata: no pide clave.
    expect(anulacionDelEncargo(10000, false, pesos, { esAdmin: false }).pideClave).toBe(false)
  })
})

describe('el abono que sobró al entregar (24-10-2026)', () => {
  const pesos = (n: number) => `$${n}`
  it('dice cuánto devolverle al cliente cuando la venta salió más barata que el abono', () => {
    expect(avisoDelRetiro(3000, pesos)).toContain('devuélvele $3000 al cliente')
    expect(avisoDelRetiro(0, pesos)).toBe('Encargo entregado')
    expect(avisoDelRetiro(undefined, pesos)).toBe('Encargo entregado')
  })
})

describe('se retiran mañana (24-10-2026)', () => {
  it('son los que se retiran el día siguiente, también a fin de mes', () => {
    const encargos = [
      { id: 'a', fechaRetiro: '2026-10-31' },
      { id: 'b', fechaRetiro: '2026-11-01' },
      { id: 'c', fechaRetiro: '2026-11-02' },
    ]
    expect(seRetiranManana(encargos, '2026-10-31').map((e) => e.id)).toEqual(['b'])
    expect(diaSiguiente('2026-12-31')).toBe('2027-01-01')
  })
})

/**
 * CON EL SII APAGADO NO SALE UNA "BOLETA SIN FOLIO" (revisión del 28-11). El
 * retiro arrancaba siempre en "Boleta": la venta entraba al libro del contador
 * como documento del SII sin que el SII la tuviera.
 */
describe('El documento del retiro sigue la regla del mostrador', () => {
  it('sin SII solo se ofrece el comprobante interno', () => {
    expect(documentosDelRetiro(false)).toEqual(['ticket'])
  })

  it('sin SII se manda interno aunque la ventana haya quedado en boleta', () => {
    expect(documentoDelRetiro('boleta', false)).toBe('ticket')
    expect(documentoDelRetiro('factura', false)).toBe('ticket')
  })
})

/**
 * ENTREGAR UN ENCARGO SIN BOLETA, CON CLAVE (H8 del 03-12-2026). Con SII no
 * había manera de entregar sin boleta, ni con clave. Ahora el interno vuelve al
 * selector y lo autoriza un administrador; el administrador conectado no
 * escribe su propia clave (H11). Sin autorización, nunca sale sin boleta.
 */
describe('Entregar un encargo sin boleta, con clave', () => {
  const cajero = { esAdmin: false, autorizacion: null }
  const conClave = { esAdmin: false, autorizacion: 'aut-1' }
  const admin = { esAdmin: true, autorizacion: null }

  it('con SII se ofrecen boleta, factura y el interno', () => {
    expect(documentosDelRetiro(true)).toEqual(['boleta', 'factura', 'ticket'])
  })

  it('el interno dice que pide clave, salvo al administrador', () => {
    expect(nombreDelDocumentoDelRetiro('ticket', false)).toBe('Comprobante interno (pide clave)')
    expect(nombreDelDocumentoDelRetiro('ticket', true)).toBe('Comprobante interno')
    expect(nombreDelDocumentoDelRetiro('boleta', false)).toBe('Boleta')
  })

  it('elegir el interno pide la clave al cajero, no al administrador ni con la autorización en la mano', () => {
    expect(pideClaveParaEntregarSinBoleta('ticket', true, cajero)).toBe(true)
    expect(pideClaveParaEntregarSinBoleta('ticket', true, admin)).toBe(false)
    expect(pideClaveParaEntregarSinBoleta('ticket', true, conClave)).toBe(false)
    expect(pideClaveParaEntregarSinBoleta('boleta', true, cajero)).toBe(false)
    expect(pideClaveParaEntregarSinBoleta('ticket', false, cajero)).toBe(false)
  })

  it('con SII el interno solo sale con autorización o con sesión de administrador; si no, boleta', () => {
    expect(documentoDelRetiro('ticket', true, cajero)).toBe('boleta')
    expect(documentoDelRetiro('ticket', true)).toBe('boleta')
    expect(documentoDelRetiro('ticket', true, conClave)).toBe('ticket')
    expect(documentoDelRetiro('ticket', true, admin)).toBe('ticket')
    expect(documentoDelRetiro('factura', true, cajero)).toBe('factura')
  })

  it('la autorización viaja solo con el interno', () => {
    expect(cuerpoDelRetiro('ticket', true, conClave, 'efectivo')).toEqual({
      tipoDocumento: 'ticket',
      medioPago: 'efectivo',
      autorizacionInternoId: 'aut-1',
    })
    expect(cuerpoDelRetiro('boleta', true, conClave, 'debito')).toEqual({ tipoDocumento: 'boleta', medioPago: 'debito' })
    expect(cuerpoDelRetiro('ticket', true, admin, 'efectivo')).toEqual({ tipoDocumento: 'ticket', medioPago: 'efectivo' })
    expect(cuerpoDelRetiro('ticket', true, cajero, 'efectivo')).toEqual({ tipoDocumento: 'boleta', medioPago: 'efectivo' })
    expect(cuerpoDelRetiro('boleta', false, conClave, 'efectivo')).toEqual({ tipoDocumento: 'ticket', medioPago: 'efectivo' })
  })
})

/**
 * La pantalla del retiro y de anular, leída del código: el repositorio no
 * tiene con qué montarla. Lo que se cuida es el camino de la clave y la salida
 * del encargo con su boleta ya emitida (H2 y H8 del 03-12-2026).
 */
describe('El retiro con clave y anular con la boleta emitida, en la pantalla', () => {
  it('el interno abre la clave del administrador con el título "Entregar sin boleta" y avisa que no va al SII', () => {
    expect(codigoDeEncargos).toContain('titulo="Entregar sin boleta"')
    expect(codigoDeEncargos).toContain('mostradorApi.autorizarInterno(clave)')
    expect(codigoDeEncargos).toContain('{AVISO_ENTREGA_SIN_BOLETA}')
  })

  it('si el servidor dice INTERNO_SIN_AUTORIZAR, borra la autorización y vuelve a pedir la clave', () => {
    expect(codigoDeEncargos).toMatch(
      /codigo === CODIGO_INTERNO_SIN_AUTORIZAR\) \{[^}]*setAutorizacion\(null\)[^}]*setPidiendoClave\(true\)/,
    )
  })

  it('cancelar la clave vuelve a boleta, y cambiar de documento borra la autorización', () => {
    expect(codigoDeEncargos).toMatch(/onClose=\{\(\) => \{[^}]*setAutorizacion\(null\)[^}]*setTipoDocumento\('boleta'\)/)
    expect(codigoDeEncargos).toMatch(/function elegirDocumento\(documento: DocumentoDeVenta\) \{\s*setAutorizacion\(null\)/)
  })

  it('anular un encargo con la boleta emitida ofrece "Terminar la entrega", que abre el retiro', () => {
    expect(codigoDeEncargos).toContain('codigo === CODIGO_ENCARGO_CON_BOLETA_EMITIDA')
    expect(codigoDeEncargos).toContain('Terminar la entrega</Button>')
    expect(codigoDeEncargos).toMatch(/onTerminarEntrega=\{\(\) => \{[^}]*setRetirando\(anulando\)/)
  })
})

describe('corregir un encargo ya tomado (29-11-2026)', () => {
  const tomado = [
    { productoId: 'torta', descripcion: 'Torta mil hojas', cantidad: 1, precioUnitario: 35000 },
    { productoId: null, descripcion: 'Queque a pedido', cantidad: 0.5, precioUnitario: 12000 },
  ]

  it('los renglones vuelven a los campos como se escriben, y suman lo mismo', () => {
    const renglones = renglonesDelEncargo(tomado)

    expect(renglones).toEqual([
      { productoId: 'torta', descripcion: 'Torta mil hojas', cantidad: '1', precioUnitario: '35000' },
      { productoId: '', descripcion: 'Queque a pedido', cantidad: '0,5', precioUnitario: '12000' },
    ])
    expect(totalDelEncargo(renglones)).toBe(41000)
    expect(itemsDelEncargo(renglones)).toEqual(tomado)
  })

  it('no puede quedar valiendo menos que el abono que ya dejó', () => {
    const renglones = renglonesDelEncargo(tomado)

    expect(porQueNoSeCorrige(renglones, 10000)).toBeNull()
    expect(porQueNoSeCorrige(renglones, 50000)).toMatch(/abono/)
    expect(porQueNoSeCorrige([], 0)).toMatch(/al menos una/)
  })
})

/**
 * "CÓMO LO QUIERE" NO SE LLENA CON EL NOMBRE DEL PRODUCTO (#166 de la lista del
 * 29-11): queda para lo que se escribe, y el renglón dice las dos cosas.
 */
describe('cómo lo quiere va aparte del producto', () => {
  const torta = { productoId: 'torta', nombreDelProducto: 'Torta mil hojas', descripcion: '', cantidad: '1', precioUnitario: '15000' }

  it('con el producto elegido y nada escrito, el renglón es el producto', () => {
    expect(hayAlgoEncargado([torta])).toBe(true)
    expect(itemsDelEncargo([torta])[0].descripcion).toBe('Torta mil hojas')
  })

  it('con algo escrito, el renglón dice el producto y cómo lo quiere', () => {
    expect(itemsDelEncargo([{ ...torta, descripcion: ' sin nueces ' }])[0].descripcion).toBe('Torta mil hojas, sin nueces')
  })

  it('lo encargado a pedido, sin producto, es lo que se escribió', () => {
    expect(itemsDelEncargo([{ productoId: '', descripcion: 'Torta de piña', cantidad: '1', precioUnitario: '12000' }])[0].descripcion).toBe(
      'Torta de piña',
    )
  })
})
