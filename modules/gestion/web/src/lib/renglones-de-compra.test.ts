import { describe, expect, it } from 'vitest'
import type { Emparejamiento } from '../api/proveedores'
import type { Presentacion } from '../api/productos'
import {
  agregarLlegada,
  articulosParaRegistrar,
  cambiarEnUna,
  cambiosDeComoViene,
  COMO_VIENE_EN_BULTOS,
  comoVieneDelRenglon,
  costoDeReferencia,
  faltaParaCrearElProveedor,
  cuantoTraeUna,
  lineaDelRenglon,
  loQueFaltaParaAnotar,
  loQueLlega,
  opcionesConElRecordado,
  opcionesDeComoViene,
  preguntaPorPreciosRaros,
  precioRaro,
  productoRecordado,
  proveedorAlAbrir,
  renglonListo,
  sePuedeRestarUna,
  subtotalDelRenglon,
  type ProductoDeLaCompra,
  type RenglonDeCompra,
} from './renglones-de-compra'

function presentacion(p: Partial<Presentacion> & Pick<Presentacion, 'id' | 'nombre' | 'equivalencia'>): Presentacion {
  return { precio: null, precioDeVenta: 0, codigo: null, codigos: [], paraVender: false, paraComprar: true, ...p }
}

const CAJA = presentacion({ id: 'caja24', nombre: 'Caja', equivalencia: 24, codigos: ['7801234000024'] })
const SIX = presentacion({ id: 'six', nombre: 'Six-pack', equivalencia: 6, codigos: ['7801234000006'], paraComprar: false, paraVender: true })

const CERVEZA: ProductoDeLaCompra = {
  id: 'cerveza',
  nombre: 'Cerveza Cristal lata 350 cc',
  unidad: 'un',
  tasaIva: '19',
  codigoIla: '26',
  costo: 600,
  presentaciones: [CAJA, SIX],
}
const QUESO: ProductoDeLaCompra = { id: 'queso', nombre: 'Queso', unidad: 'kg', tasaIva: '19', costo: 8000, presentaciones: [] }
const ARROZ_DE_ANTES: ProductoDeLaCompra = { id: 'arroz', nombre: 'Arroz', unidad: 'un', presentacion: 'Saco de 25', unidadesPorBulto: 25 }

const sinMemoria: Emparejamiento[] = []

function renglon(r: Partial<RenglonDeCompra> & Pick<RenglonDeCompra, 'id' | 'productoId'>): RenglonDeCompra {
  return {
    descripcion: '',
    cantidad: '1',
    precioUnitario: '',
    tasaIva: '19',
    descartado: '',
    enBultos: false,
    presentacionId: '',
    codigoIla: null,
    ...r,
  }
}

describe('Con qué presentación nace lo que se escanea', () => {
  it('el código de la caja trae la caja, no una lata', () => {
    expect(loQueLlega({ producto: CERVEZA, consulta: '7801234000024', memoria: sinMemoria })).toMatchObject({
      presentacionId: 'caja24',
      enBultos: false,
    })
  })

  it('el código de 12 dígitos encuentra la caja de 13, como en el mostrador', () => {
    const conCero = { ...CERVEZA, presentaciones: [presentacion({ ...CAJA, codigos: ['0780123400002'] })] }
    expect(loQueLlega({ producto: conCero, consulta: '780123400002', memoria: sinMemoria }).presentacionId).toBe('caja24')
  })

  it('el código de la lata, sin nada recordado, nace suelta', () => {
    expect(loQueLlega({ producto: CERVEZA, consulta: '7801234000999', memoria: sinMemoria })).toEqual({
      productoId: 'cerveza',
      presentacionId: '',
      enBultos: false,
      descripcion: '',
    })
  })

  it('lo escrito como lo factura este proveedor viene como la última vez y queda como texto del papel', () => {
    const memoria: Emparejamiento[] = [{ textoNormalizado: 'CRISTAL LATA 350 X24', productoId: 'cerveza', presentacionId: 'caja24' }]
    expect(loQueLlega({ producto: CERVEZA, consulta: '  cristal lata 350   x24 ', memoria })).toEqual({
      productoId: 'cerveza',
      presentacionId: 'caja24',
      enBultos: false,
      descripcion: 'cristal lata 350   x24',
    })
  })

  it('si el proveedor siempre lo trajo en caja, escanear la lata propone la caja', () => {
    const memoria: Emparejamiento[] = [{ textoNormalizado: 'CRISTAL 350', productoId: 'cerveza', presentacionId: 'caja24' }]
    expect(loQueLlega({ producto: CERVEZA, consulta: '7801234000999', memoria }).presentacionId).toBe('caja24')
  })

  it('si lo trajo de dos formas, no se adivina: suelta', () => {
    const memoria: Emparejamiento[] = [
      { textoNormalizado: 'CRISTAL 350', productoId: 'cerveza', presentacionId: 'caja24' },
      { textoNormalizado: 'CRISTAL 350 UN', productoId: 'cerveza', presentacionId: null },
    ]
    expect(loQueLlega({ producto: CERVEZA, consulta: 'cerveza', memoria }).presentacionId).toBe('')
  })

  it('la caja recordada que el producto ya no tiene no se propone', () => {
    const memoria: Emparejamiento[] = [{ textoNormalizado: 'CRISTAL 350', productoId: 'cerveza', presentacionId: 'caja-borrada' }]
    expect(loQueLlega({ producto: CERVEZA, consulta: 'cristal 350', memoria }).presentacionId).toBe('')
  })

  it('el bulto del servidor de antes se recuerda si el producto sigue declarando cómo se compra', () => {
    const memoria: Emparejamiento[] = [{ textoNormalizado: 'ARROZ G1', productoId: 'arroz', enBultos: true }]
    expect(loQueLlega({ producto: ARROZ_DE_ANTES, consulta: 'arroz g1', memoria })).toMatchObject({ enBultos: true })
    const sinBulto = { ...ARROZ_DE_ANTES, presentacion: null }
    expect(loQueLlega({ producto: sinBulto, consulta: 'arroz g1', memoria }).enBultos).toBe(false)
  })
})

describe('La memoria del proveedor al escribir', () => {
  const productos = [{ id: 'queso', nombre: 'Queso' }, { id: 'pan', nombre: 'Pan' }]
  const memoria: Emparejamiento[] = [
    { textoNormalizado: 'QUESO GAUDA LAMINADO X 1KG', productoId: 'queso' },
    { textoNormalizado: 'PRODUCTO BORRADO', productoId: 'ya-no-existe' },
  ]

  it('el texto entero de la factura encuentra el producto', () => {
    expect(productoRecordado('queso gauda laminado x 1kg', memoria, productos)?.id).toBe('queso')
  })

  it('un pedazo no es la misma línea de la factura', () => {
    expect(productoRecordado('queso gauda', memoria, productos)).toBeNull()
  })

  it('el producto que se borró no se propone, y lo vacío no busca', () => {
    expect(productoRecordado('producto borrado', memoria, productos)).toBeNull()
    expect(productoRecordado('   ', memoria, productos)).toBeNull()
  })

  it('el recordado va primero en la lista, sin repetirse', () => {
    const lista = [{ id: 'pan' }, { id: 'queso' }]
    expect(opcionesConElRecordado(lista, { id: 'queso' }).map((p) => p.id)).toEqual(['queso', 'pan'])
    expect(opcionesConElRecordado(lista, null).map((p) => p.id)).toEqual(['pan', 'queso'])
  })
})

describe('Escanear de nuevo suma, no duplica', () => {
  const lata = { productoId: 'cerveza', presentacionId: '', enBultos: false, descripcion: '' }
  const caja = { ...lata, presentacionId: 'caja24' }

  it('lo primero nace con uno, arriba, y es el recién escaneado', () => {
    const r = agregarLlegada([], caja, CERVEZA, 'a')
    expect(r.destacado).toBe('a')
    expect(r.renglones).toHaveLength(1)
    expect(r.renglones[0]).toMatchObject({ id: 'a', cantidad: '1', presentacionId: 'caja24', tasaIva: '19', codigoIla: '26', precioUnitario: '' })
  })

  // #117 de la lista del 29-11: el precio partía en $0 en vez del último costo.
  it('con el papel, el precio parte en lo que costó hasta hoy, por caja si viene en caja', () => {
    expect(agregarLlegada([], caja, CERVEZA, 'a', 'boleta').renglones[0].precioUnitario).toBe('14400')
    // Con factura, neto y sin el impuesto a las bebidas, como pide el papel.
    expect(agregarLlegada([], lata, CERVEZA, 'a', 'factura').renglones[0].precioUnitario).toBe('498')
    // Sin costo cargado parte vacío, como antes.
    const sinCosto = { id: 'papas', nombre: 'Papas', unidad: 'un', costo: null }
    expect(agregarLlegada([], { ...lata, productoId: 'papas' }, sinCosto, 'a', 'factura').renglones[0].precioUnitario).toBe('')
  })

  it('la misma caja otra vez suma una en el mismo renglón y lo sube', () => {
    const primero = agregarLlegada([], caja, CERVEZA, 'a')
    const conPapas = agregarLlegada(primero.renglones, { ...lata, productoId: 'papas' }, { id: 'papas', nombre: 'Papas', unidad: 'un' }, 'b')
    const otraVez = agregarLlegada(conPapas.renglones, caja, CERVEZA, 'c')
    expect(otraVez.destacado).toBe('a')
    expect(otraVez.renglones.map((x) => x.id)).toEqual(['a', 'b'])
    expect(otraVez.renglones[0].cantidad).toBe('2')
  })

  it('la lata y la caja del mismo producto son renglones distintos', () => {
    const primero = agregarLlegada([], caja, CERVEZA, 'a')
    const r = agregarLlegada(primero.renglones, lata, CERVEZA, 'b')
    expect(r.renglones.map((x) => [x.id, x.presentacionId])).toEqual([
      ['b', ''],
      ['a', 'caja24'],
    ])
  })

  it('sumar respeta lo que ya se escribió a mano', () => {
    const r = agregarLlegada([renglon({ id: 'a', productoId: 'cerveza', presentacionId: 'caja24', cantidad: '10', precioUnitario: '11900' })], caja, CERVEZA, 'b')
    expect(r.renglones[0]).toMatchObject({ cantidad: '11', precioUnitario: '11900' })
  })

  it('lo que se pesa nace sin cantidad y reescanearlo no le suma un kilo', () => {
    const queso = { productoId: 'queso', presentacionId: '', enBultos: false, descripcion: '' }
    const primero = agregarLlegada([], queso, QUESO, 'a')
    expect(primero.renglones[0].cantidad).toBe('')
    const conPeso = [{ ...primero.renglones[0], cantidad: '2.5' }]
    expect(agregarLlegada(conPeso, queso, QUESO, 'b').renglones[0].cantidad).toBe('2.5')
  })

  it('el producto exento nace exento', () => {
    const r = agregarLlegada([], { ...lata, productoId: 'libro' }, { id: 'libro', nombre: 'Libro', unidad: 'un', tasaIva: '0' }, 'a')
    expect(r.renglones[0].tasaIva).toBe('0')
  })
})

describe('El − y el + del renglón', () => {
  it('suma de a uno, y vacío cuenta como cero', () => {
    expect(cambiarEnUna('10', 1)).toBe('11')
    expect(cambiarEnUna('', 1)).toBe('1')
    expect(cambiarEnUna('2.5', 1)).toBe('3.5')
  })

  it('resta de a uno, pero nunca baja de uno', () => {
    expect(cambiarEnUna('3', -1)).toBe('2')
    expect(cambiarEnUna('1', -1)).toBe('1')
    expect(cambiarEnUna('0.5', -1)).toBe('0.5')
    expect(sePuedeRestarUna('2')).toBe(true)
    expect(sePuedeRestarUna('1')).toBe(false)
    expect(sePuedeRestarUna('')).toBe(false)
  })
})

describe('El subtotal y cuándo el renglón está listo', () => {
  it('cantidad por precio, redondeado al peso', () => {
    expect(subtotalDelRenglon({ cantidad: '10', precioUnitario: '11900' })).toBe(119000)
    expect(subtotalDelRenglon({ cantidad: '0.333', precioUnitario: '1000' })).toBe(333)
  })

  it('sin precio o sin cantidad no hay subtotal', () => {
    expect(subtotalDelRenglon({ cantidad: '10', precioUnitario: '' })).toBeNull()
    expect(subtotalDelRenglon({ cantidad: '', precioUnitario: '100' })).toBeNull()
  })

  it('listo con producto, cantidad mayor que cero y precio', () => {
    expect(renglonListo({ productoId: 'a', cantidad: '1', precioUnitario: '0' })).toBe(true)
    expect(renglonListo({ productoId: 'a', cantidad: '0', precioUnitario: '100' })).toBe(false)
    expect(renglonListo({ productoId: 'a', cantidad: '1', precioUnitario: '' })).toBe(false)
  })
})

describe('Cómo viene', () => {
  it('suelta, y las de compra; la de solo vender no aparece', () => {
    expect(opcionesDeComoViene(CERVEZA).map((o) => o.texto)).toEqual(['Unidad', 'Caja de 24'])
  })

  it('la que trae el renglón aparece aunque sea de vender: se escaneó el six-pack', () => {
    expect(opcionesDeComoViene(CERVEZA, 'six').map((o) => [o.valor, o.texto])).toEqual([
      ['', 'Unidad'],
      ['caja24', 'Caja de 24'],
      ['six', 'Six-pack de 6'],
    ])
  })

  it('el nombre que ya dice lo que trae no se repite', () => {
    const p = { ...CERVEZA, presentaciones: [presentacion({ id: 'x', nombre: 'Caja de 12', equivalencia: 12 })] }
    expect(opcionesDeComoViene(p)[1].texto).toBe('Caja de 12')
  })

  it('lo que se pesa dice por qué unidad va', () => {
    expect(opcionesDeComoViene(QUESO)[0].texto).toBe('Por kg')
  })

  it('el bulto del servidor de antes es una opción más, y se lee y se elige igual', () => {
    const opciones = opcionesDeComoViene(ARROZ_DE_ANTES)
    expect(opciones.map((o) => o.texto)).toEqual(['Unidad', 'Saco de 25'])
    expect(cambiosDeComoViene(COMO_VIENE_EN_BULTOS)).toEqual({ presentacionId: '', enBultos: true })
    expect(comoVieneDelRenglon({ presentacionId: '', enBultos: true })).toBe(COMO_VIENE_EN_BULTOS)
    expect(cuantoTraeUna({ presentacionId: '', enBultos: true }, ARROZ_DE_ANTES)).toBe(25)
  })

  it('elegir una caja saca la marca de bulto', () => {
    expect(cambiosDeComoViene('caja24')).toEqual({ presentacionId: 'caja24', enBultos: false })
    expect(cambiosDeComoViene('')).toEqual({ presentacionId: '', enBultos: false })
  })
})

describe('La línea chica debajo del nombre', () => {
  const papas: ProductoDeLaCompra = { id: 'papas', nombre: 'Papas Lays 230 g', unidad: 'un', costo: 1390 }

  it('sin precio escrito, tu costo de hoy como referencia', () => {
    expect(lineaDelRenglon(renglon({ id: 'a', productoId: 'papas' }), papas, 'factura')).toEqual({
      texto: 'Tu costo de hoy: $1.390',
      tono: 'gris',
    })
  })

  it('si sube, se avisa en ámbar', () => {
    expect(lineaDelRenglon(renglon({ id: 'a', productoId: 'papas', precioUnitario: '1450' }), papas, 'factura')).toEqual({
      texto: 'Más caro que tu costo de hoy: $1.390',
      tono: 'alerta',
    })
  })

  it('si baja también se dice; si es igual, no hay aviso de cambio', () => {
    expect(lineaDelRenglon(renglon({ id: 'a', productoId: 'papas', precioUnitario: '1200' }), papas, 'factura')?.texto).toBe(
      'Más barato que tu costo de hoy: $1.390',
    )
    expect(lineaDelRenglon(renglon({ id: 'a', productoId: 'papas', precioUnitario: '1395' }), papas, 'factura')?.texto).toBe(
      'Tu costo de hoy: $1.390',
    )
  })

  it('en caja, el costo va por la caja', () => {
    const r = renglon({ id: 'a', productoId: 'cerveza', presentacionId: 'caja24' })
    // Con boleta el impuesto a las bebidas viene adentro, como en el costo.
    expect(costoDeReferencia({ ...r, codigoIla: '26' }, CERVEZA, 'boleta')).toBe(14400)
  })

  it('con factura, al costo se le saca el impuesto a las bebidas: el precio del papel va sin él', () => {
    const r = renglon({ id: 'a', productoId: 'cerveza', codigoIla: '26' })
    // 600 de costo con 20,5 % adentro: 498 neto.
    expect(costoDeReferencia(r, CERVEZA, 'factura')).toBe(498)
    expect(lineaDelRenglon({ ...r, precioUnitario: '498' }, CERVEZA, 'factura')?.texto).toBe('Tu costo de hoy: $498')
  })

  it('el texto de la factura se muestra si no es el nombre del catálogo', () => {
    const sinCosto = { ...papas, costo: null }
    expect(lineaDelRenglon(renglon({ id: 'a', productoId: 'papas', descripcion: 'PAPAS LAYS CLASICAS 230G' }), sinCosto, 'factura')).toEqual({
      texto: 'En la factura: PAPAS LAYS CLASICAS 230G',
      tono: 'gris',
    })
    expect(lineaDelRenglon(renglon({ id: 'a', productoId: 'papas', descripcion: 'papas lays 230 g' }), sinCosto, 'factura')).toBeNull()
  })
})

describe('Lo que se manda al servidor', () => {
  const productos = [{ id: 'cerveza', nombre: 'Cerveza Cristal' }, { id: 'queso', nombre: 'Queso' }]
  const renglones = [
    renglon({ id: 'b', productoId: 'queso', cantidad: '2.5', precioUnitario: '7990', descartado: '0.2', descripcion: 'QUESO GAUDA' }),
    renglon({ id: 'a', productoId: 'cerveza', cantidad: '10', precioUnitario: '11900', presentacionId: 'caja24', codigoIla: '26' }),
  ]

  it('en el orden en que se escanearon, con el nombre si no se escribió el del papel', () => {
    const items = articulosParaRegistrar(renglones, productos, 'factura')
    expect(items).toEqual([
      {
        productoId: 'cerveza',
        descripcion: 'Cerveza Cristal',
        cantidad: 10,
        precioUnitario: 11900,
        tasaIva: '19',
        descartado: undefined,
        enBultos: true,
        presentacionId: 'caja24',
        codigoIla: '26',
      },
      {
        productoId: 'queso',
        descripcion: 'QUESO GAUDA',
        cantidad: 2.5,
        precioUnitario: 7990,
        tasaIva: '19',
        descartado: 0.2,
        enBultos: false,
        codigoIla: null,
      },
    ])
  })

  it('con boleta el impuesto a las bebidas no viaja: ya viene en el precio', () => {
    expect(articulosParaRegistrar(renglones, productos, 'boleta')[0].codigoIla).toBeNull()
  })
})

describe('Qué falta para anotar, dicho en palabras', () => {
  const listo = renglon({ id: 'a', productoId: 'p', cantidad: '1', precioUnitario: '100' })
  const base = {
    proveedorId: 'prov',
    tipoDocumento: 'factura',
    numeroDocumento: '123',
    fechaDelPapel: '2026-10-25',
    facturaReferenciaId: '',
    renglones: [listo],
  }

  it('con todo, nada', () => {
    expect(loQueFaltaParaAnotar(base)).toBeNull()
  })

  it('la factura pide número; la boleta y lo sin papel, no', () => {
    expect(loQueFaltaParaAnotar({ ...base, numeroDocumento: ' ' })).toBe('Escribe el número de la factura.')
    expect(loQueFaltaParaAnotar({ ...base, numeroDocumento: '', tipoDocumento: 'boleta' })).toBeNull()
    expect(loQueFaltaParaAnotar({ ...base, numeroDocumento: '', tipoDocumento: 'sin_documento' })).toBeNull()
  })

  it('la nota de crédito pide qué factura corrige', () => {
    expect(loQueFaltaParaAnotar({ ...base, tipoDocumento: 'nota_credito' })).toBe('Elige qué factura corrige la nota.')
    expect(loQueFaltaParaAnotar({ ...base, tipoDocumento: 'nota_credito', facturaReferenciaId: 'f1' })).toBeNull()
  })

  it('cuenta los renglones a los que les falta algo', () => {
    expect(loQueFaltaParaAnotar({ ...base, renglones: [] })).toBe('Escanea o escribe lo que llegó.')
    expect(loQueFaltaParaAnotar({ ...base, renglones: [listo, { ...listo, precioUnitario: '' }, { ...listo, precioUnitario: '' }] })).toBe(
      'Falta el precio de 2 renglones.',
    )
    expect(loQueFaltaParaAnotar({ ...base, renglones: [{ ...listo, cantidad: '' }] })).toBe('Falta cuántos llegaron en un renglón.')
    expect(loQueFaltaParaAnotar({ ...base, proveedorId: '' })).toBe('Elige el proveedor.')
    expect(loQueFaltaParaAnotar({ ...base, fechaDelPapel: '' })).toBe('Pon la fecha del papel.')
  })
})

describe('Un costo que no es una alza sino un cero de más o de menos', () => {
  // La auditoría: $28.000 para un vino que cuesta $2.800 daba el mismo ámbar suave que una alza normal.
  const vino: ProductoDeLaCompra = { id: 'vino', nombre: 'Vino Gato Tinto 750 cc', unidad: 'un', tasaIva: '19', costo: 2800 }
  const papas: ProductoDeLaCompra = { id: 'papas', nombre: 'Papas Lays 230 g', unidad: 'un', costo: 1390 }
  const productoDe = (id: string) => [vino, papas, CERVEZA].find((p) => p.id === id)

  it('diez veces lo de hoy se dice en rojo y con los números', () => {
    expect(lineaDelRenglon(renglon({ id: 'a', productoId: 'vino', precioUnitario: '28000' }), vino, 'factura')).toEqual({
      texto: '10 veces lo de siempre ($2.800): ¿está bien?',
      tono: 'peligro',
    })
  })

  it('un cero de menos también: menos de un tercio', () => {
    expect(lineaDelRenglon(renglon({ id: 'a', productoId: 'vino', precioUnitario: '280' }), vino, 'factura')).toEqual({
      texto: '10 veces menos que lo de siempre ($2.800): ¿está bien?',
      tono: 'peligro',
    })
  })

  it('hasta el doble y desde un tercio sigue siendo una alza o una rebaja, con el aviso de siempre', () => {
    expect(precioRaro(renglon({ id: 'a', productoId: 'vino', precioUnitario: '5600' }), vino, 'factura')).toBeNull()
    expect(lineaDelRenglon(renglon({ id: 'a', productoId: 'vino', precioUnitario: '5600' }), vino, 'factura')).toEqual({
      texto: 'Más caro que tu costo de hoy: $2.800',
      tono: 'alerta',
    })
    expect(precioRaro(renglon({ id: 'a', productoId: 'vino', precioUnitario: '934' }), vino, 'factura')).toBeNull()
    expect(precioRaro(renglon({ id: 'a', productoId: 'vino', precioUnitario: '5601' }), vino, 'factura')?.sentido).toBe('mas')
    expect(precioRaro(renglon({ id: 'a', productoId: 'vino', precioUnitario: '933' }), vino, 'factura')?.sentido).toBe('menos')
  })

  it('las veces se dicen redondas: con un decimal bajo diez', () => {
    expect(lineaDelRenglon(renglon({ id: 'a', productoId: 'vino', precioUnitario: '7000' }), vino, 'factura')?.texto).toBe(
      '2,5 veces lo de siempre ($2.800): ¿está bien?',
    )
    expect(lineaDelRenglon(renglon({ id: 'a', productoId: 'vino', precioUnitario: '8400' }), vino, 'factura')?.texto).toBe(
      '3 veces lo de siempre ($2.800): ¿está bien?',
    )
  })

  it('en caja se compara con lo que cuesta la caja: la caja a precio de caja no es rara', () => {
    const r = renglon({ id: 'a', productoId: 'cerveza', presentacionId: 'caja24', precioUnitario: '14400' })
    expect(precioRaro(r, CERVEZA, 'boleta')).toBeNull()
    // La caja escrita al precio de una lata sí: 24 veces menos.
    expect(precioRaro({ ...r, precioUnitario: '600' }, CERVEZA, 'boleta')).toMatchObject({ sentido: 'menos', veces: 24 })
  })

  it('sin costo de hoy no hay con qué comparar', () => {
    expect(precioRaro(renglon({ id: 'a', productoId: 'vino', precioUnitario: '28000' }), { ...vino, costo: null }, 'factura')).toBeNull()
  })

  it('al anotar se pregunta una vez, con todas las líneas raras', () => {
    expect(
      preguntaPorPreciosRaros(
        [
          renglon({ id: 'a', productoId: 'vino', precioUnitario: '28000' }),
          renglon({ id: 'b', productoId: 'papas', precioUnitario: '1450' }),
          renglon({ id: 'c', productoId: 'papas', precioUnitario: '139' }),
        ],
        productoDe,
        'factura',
      ),
    ).toBe(
      'Vino Gato Tinto 750 cc a $28.000, 10 veces lo de siempre.\n' +
        'Papas Lays 230 g a $139, 10 veces menos que lo de siempre.\n' +
        '¿Anotar igual?',
    )
  })

  it('sin nada raro no se pregunta', () => {
    expect(
      preguntaPorPreciosRaros([renglon({ id: 'a', productoId: 'papas', precioUnitario: '1450' })], productoDe, 'factura'),
    ).toBeNull()
  })
})

describe('El proveedor al abrir la compra', () => {
  const proveedores = [{ id: 'comercial-del-sur' }, { id: 'lacteos-del-biobio' }]
  const listo = renglon({ id: 'a', productoId: 'papas', precioUnitario: '1390' })
  const completo = {
    tipoDocumento: 'boleta',
    numeroDocumento: '',
    fechaDelPapel: '2026-11-03',
    facturaReferenciaId: '',
    renglones: [listo],
  }

  it('viene vacío, no el primero de la lista: la deuda quedaba a nombre de otro', () => {
    expect(proveedorAlAbrir({ proveedores })).toBe('')
    expect(proveedorAlAbrir({ proveedores, conocido: '' })).toBe('')
  })

  it('sin elegirlo no se puede anotar, aunque todo lo demás esté listo', () => {
    expect(loQueFaltaParaAnotar({ ...completo, proveedorId: proveedorAlAbrir({ proveedores }) })).toBe('Elige el proveedor.')
    expect(loQueFaltaParaAnotar({ ...completo, proveedorId: 'lacteos-del-biobio' })).toBeNull()
  })

  it('si ya se sabe de quién es, viene ese; si ya no está en la lista, vacío', () => {
    expect(proveedorAlAbrir({ proveedores, conocido: 'lacteos-del-biobio' })).toBe('lacteos-del-biobio')
    expect(proveedorAlAbrir({ proveedores, conocido: 'uno-que-se-quito' })).toBe('')
  })
})

/** "Anotar compra" sin proveedores: se crea ahí mismo (#117 de la lista del 29-11). */
describe('el proveedor que se crea al anotar', () => {
  it('basta el nombre; el RUT, si va, tiene que calzar', () => {
    expect(faltaParaCrearElProveedor('  ', '')).toBe('Escribe el nombre del proveedor.')
    expect(faltaParaCrearElProveedor('Distribuidora Martes', '')).toBeNull()
    expect(faltaParaCrearElProveedor('Distribuidora Martes', '76.086.428-5')).toBeNull()
    expect(faltaParaCrearElProveedor('Distribuidora Martes', '76.086.428-1')).toMatch(/dígito verificador/)
  })
})

