import { describe, expect, it } from 'vitest'
import type { Presentacion } from '../api/productos'
import {
  asiVaAQuedar,
  filaPropuesta,
  filaVacia,
  filasDelGrupo,
  gruposSugeridos,
  leerNombre,
  nombreDeLaPresentacion,
  planDeVinculo,
  resumenDelGrupo,
  vincularUnaPorUna,
  type FilaDeVinculo,
  type ProductoVinculable,
} from './vincular-productos'

let n = 0
function producto(nombre: string, extra: Partial<ProductoVinculable> = {}): ProductoVinculable {
  n += 1
  return { id: `p${n}`, nombre, precio: 1000, activo: true, unidad: 'un', ...extra }
}

const six: Presentacion = {
  id: 'six',
  nombre: 'Six pack',
  equivalencia: 6,
  precio: 5490,
  precioDeVenta: 5490,
  codigo: null,
  codigos: [],
  paraVender: true,
  paraComprar: false,
}

function nombres(grupos: ReturnType<typeof gruposSugeridos>) {
  return grupos.map((g) => [g.suelto.nombre, ...g.packs.map((p) => p.producto.nombre)])
}

describe('leer el nombre', () => {
  it('el suelto no tiene palabra de empaque, y el tamaño queda como una sola palabra', () => {
    expect(leerNombre('Cerveza Cristal lata 350 cc')).toEqual({
      palabras: ['cerveza', 'cristal', 'lata', '350ml'],
      empaque: null,
    })
    expect(leerNombre('Coca-Cola 1.5 Lt').palabras).toEqual(['coca', 'cola', '1,5l'])
    expect(leerNombre('Coca Cola 1,5 L').palabras).toEqual(['coca', 'cola', '1,5l'])
  })

  it('six, six pack y sixpack traen 6', () => {
    for (const nombre of ['Cristal six pack lata', 'Cristal sixpack lata', 'Cristal Six-Pack lata', 'Cristal six lata']) {
      expect(leerNombre(nombre)).toEqual({ palabras: ['cristal', 'lata'], empaque: { clase: 'six', rotulo: 'Six pack', trae: 6 } })
    }
  })

  it('la caja dice cuántas trae de varias formas', () => {
    for (const nombre of ['Cristal caja 24 latas', 'Cristal caja x 24', 'Cristal caja de 24', 'Cristal cj24', 'Cristal CJ 24 un']) {
      expect(leerNombre(nombre)).toEqual({ palabras: ['cristal'], empaque: { clase: 'caja', rotulo: 'Caja', trae: 24 } })
    }
  })

  it('"x 12", "12 un" y "24 latas" sin palabra de empaque son un pack', () => {
    expect(leerNombre('Alfajor Yupanqui x 12').empaque).toEqual({ clase: 'pack', rotulo: 'Pack', trae: 12 })
    expect(leerNombre('Alfajor Yupanqui x12').empaque?.trae).toBe(12)
    expect(leerNombre('Huevos 30 un').empaque?.trae).toBe(30)
    expect(leerNombre('Escudo 24 latas').empaque?.trae).toBe(24)
  })

  it('pack 6, 6 pack y pack de 6', () => {
    for (const nombre of ['Coca Cola 1,5 L pack 6', 'Coca Cola 1,5 L 6 pack', 'Coca Cola 1,5 L pack de 6', 'Coca Cola 1,5 L 6pack']) {
      expect(leerNombre(nombre)).toEqual({ palabras: ['coca', 'cola', '1,5l'], empaque: { clase: 'pack', rotulo: 'Pack', trae: 6 } })
    }
  })

  it('display, fardo, bandeja y docena', () => {
    expect(leerNombre('Chicle Trident display 12').empaque).toEqual({ clase: 'display', rotulo: 'Display', trae: 12 })
    expect(leerNombre('Agua Cachantun 1,6 L fardo 6').empaque?.clase).toBe('fardo')
    expect(leerNombre('Huevos bandeja 30').empaque).toEqual({ clase: 'bandeja', rotulo: 'Bandeja', trae: 30 })
    expect(leerNombre('Empanada docena').empaque?.trae).toBe(12)
    expect(leerNombre('Empanada media docena').empaque?.trae).toBe(6)
  })

  it('el empaque sin número queda sin "trae": se pregunta', () => {
    expect(leerNombre('Cristal pack lata').empaque).toEqual({ clase: 'pack', rotulo: 'Pack', trae: null })
  })

  it('"x 1 kg" es el tamaño, no cuántas trae', () => {
    expect(leerNombre('Arroz x 1 kg')).toEqual({ palabras: ['arroz', '1kg'], empaque: null })
    expect(leerNombre('Arroz x1kg').empaque).toBeNull()
  })

  it('la caja de cartón con tamaño es el envase, no una caja de varias', () => {
    expect(leerNombre('Leche Colún entera caja 1 L')).toEqual({ palabras: ['leche', 'colun', 'entera', 'caja', '1l'], empaque: null })
  })

  it('sin tildes, sin mayúsculas y en singular', () => {
    expect(leerNombre('ALFAJORES Artesanales').palabras).toEqual(['alfajor', 'artesanal'])
    expect(leerNombre('Galletas Tritón').palabras).toEqual(['galleta', 'triton'])
  })
})

describe('los grupos sugeridos', () => {
  it('junta la lata, el six pack y la caja; la Coca Cola y su pack; el alfajor y su caja', () => {
    const grupos = gruposSugeridos([
      producto('Cerveza Cristal lata 350 cc'),
      producto('Cristal caja 24 latas'),
      producto('Cristal six pack lata'),
      producto('Coca Cola 1,5 L'),
      producto('Coca Cola 1,5 L pack 6'),
      producto('Alfajor Yupanqui'),
      producto('Alfajor Yupanqui x 12'),
      producto('Pan amasado'),
    ])
    expect(nombres(grupos)).toEqual([
      ['Alfajor Yupanqui', 'Alfajor Yupanqui x 12'],
      ['Cerveza Cristal lata 350 cc', 'Cristal six pack lata', 'Cristal caja 24 latas'],
      ['Coca Cola 1,5 L', 'Coca Cola 1,5 L pack 6'],
    ])
    expect(resumenDelGrupo(grupos[1])).toBe('Lata suelta · Six pack (trae 6) · Caja (trae 24)')
    expect(resumenDelGrupo(grupos[0])).toBe('Unidad · Pack (trae 12)')
  })

  it('el plural no separa: "Alfajores" con "Alfajor"', () => {
    expect(nombres(gruposSugeridos([producto('Alfajor Yupanqui'), producto('Alfajores Yupanqui caja x 12')]))).toEqual([
      ['Alfajor Yupanqui', 'Alfajores Yupanqui caja x 12'],
    ])
  })

  it('otro tamaño no es el mismo producto', () => {
    expect(gruposSugeridos([producto('Coca Cola 3 L'), producto('Coca Cola 1,5 L pack 6')])).toEqual([])
    expect(gruposSugeridos([producto('Coca Cola Zero 1,5 L'), producto('Coca Cola 1,5 L pack 6')])).toEqual([])
  })

  it('si dos sueltos calzan igual de bien, no se adivina', () => {
    const grupos = gruposSugeridos([
      producto('Cerveza Cristal lata 350 cc'),
      producto('Cerveza Cristal lata 470 cc'),
      producto('Cristal six pack lata'),
      producto('Cristal 350 cc six pack'),
    ])
    expect(nombres(grupos)).toEqual([['Cerveza Cristal lata 350 cc', 'Cristal 350 cc six pack']])
  })

  it('el envase desempata: el pack de latas va con la lata y no con la botella', () => {
    const grupos = gruposSugeridos([
      producto('Cristal lata 350 cc'),
      producto('Cristal botella 350 cc'),
      producto('Cristal 350 cc six pack lata'),
    ])
    expect(nombres(grupos)).toEqual([['Cristal lata 350 cc', 'Cristal 350 cc six pack lata']])
  })

  it('el suelto puede decir de más la primera palabra y el tamaño, pero no el sabor', () => {
    expect(nombres(gruposSugeridos([producto('Cerveza Escudo lata 350'), producto('Escudo six pack')]))).toEqual([
      ['Cerveza Escudo lata 350', 'Escudo six pack'],
    ])
    const grupos = gruposSugeridos([
      producto('Alfajor Yupanqui'),
      producto('Alfajor Yupanqui chocolate blanco'),
      producto('Alfajor Yupanqui x 12'),
    ])
    expect(nombres(grupos)).toEqual([['Alfajor Yupanqui', 'Alfajor Yupanqui x 12']])
    expect(gruposSugeridos([producto('Alfajor Yupanqui chocolate blanco'), producto('Alfajor Yupanqui x 12')])).toEqual([])
  })

  it('deja fuera los inactivos, los que se preparan y los que ya tienen presentaciones', () => {
    expect(gruposSugeridos([producto('Alfajor Yupanqui', { activo: false }), producto('Alfajor Yupanqui x 12')])).toEqual([])
    expect(gruposSugeridos([producto('Alfajor Yupanqui'), producto('Alfajor Yupanqui x 12', { activo: false })])).toEqual([])
    expect(gruposSugeridos([producto('Empanada pino', { sePrepara: true }), producto('Empanada pino docena')])).toEqual([])
    expect(gruposSugeridos([producto('Alfajor Yupanqui', { presentaciones: [six] }), producto('Alfajor Yupanqui x 12')])).toEqual([])
    expect(gruposSugeridos([producto('Alfajor Yupanqui'), producto('Alfajor Yupanqui x 12', { presentaciones: [six] })])).toEqual([])
  })

  it('un pack que solo dice números no se cuelga de cualquiera', () => {
    expect(gruposSugeridos([producto('Cristal lata 350 cc'), producto('Caja 24 latas 350 cc')])).toEqual([])
  })

  it('un servidor de antes sin presentaciones igual sugiere', () => {
    const grupos = gruposSugeridos([producto('Alfajor Yupanqui', { presentaciones: undefined }), producto('Alfajor Yupanqui x 12')])
    expect(grupos).toHaveLength(1)
  })

  it('con 2.000 productos responde en un momento', () => {
    const lista: ProductoVinculable[] = []
    for (let i = 0; i < 500; i++) {
      lista.push(producto(`Cerveza Marca${i} lata 350 cc`))
      lista.push(producto(`Marca${i} six pack lata`))
      lista.push(producto(`Marca${i} caja 24 latas`))
      lista.push(producto(`Galleta Sabor${i} 120 g`))
    }
    const inicio = performance.now()
    const grupos = gruposSugeridos(lista)
    const ms = performance.now() - inicio
    expect(grupos).toHaveLength(500)
    expect(grupos.every((g) => g.packs.length === 2)).toBe(true)
    expect(ms).toBeLessThan(500)
  })
})

describe('la ventana de revisar', () => {
  const lata = producto('Cerveza Cristal lata 350 cc', { precio: 990 })
  const sixPack = producto('Cristal six pack lata', { precio: 5490 })
  const caja = producto('Cristal caja 24 latas', { precio: 19990 })
  const promo = producto('Cristal promo', { precio: 3000 })
  const mapa = new Map([lata, sixPack, caja, promo].map((p) => [p.id, p]))

  it('la fila propone cuántas trae y el precio de la ficha', () => {
    expect(filaPropuesta(sixPack, 'a')).toEqual({ clave: 'a', fichaId: sixPack.id, trae: '6', precio: '5490' })
    expect(filaPropuesta(promo, 'b').trae).toBe('')
    const [g] = gruposSugeridos([lata, sixPack, caja])
    expect(filasDelGrupo(g).map((f) => [f.fichaId, f.trae])).toEqual([
      [sixPack.id, '6'],
      [caja.id, '24'],
    ])
  })

  it('el nombre de la presentación es corto: "Six pack", "Caja de 24"', () => {
    expect(nombreDeLaPresentacion('Cristal six pack lata', 6)).toBe('Six pack')
    expect(nombreDeLaPresentacion('Cristal caja 24 latas', 24)).toBe('Caja de 24')
    expect(nombreDeLaPresentacion('Cristal caja 24 latas', 12)).toBe('Caja de 12')
    expect(nombreDeLaPresentacion('Alfajor Yupanqui x 12', 12)).toBe('Pack de 12')
    expect(nombreDeLaPresentacion('Cristal promo ', 4)).toBe('Cristal promo')
  })

  const filas = (...f: Array<Partial<FilaDeVinculo>>) => f.map((x) => ({ ...filaVacia(), ...x }))

  it('arma un pedido por ficha, con el precio y si se compra así', () => {
    const plan = planDeVinculo({
      base: lata,
      filas: filas({ fichaId: sixPack.id, trae: '6', precio: '5490' }, { fichaId: caja.id, trae: '24', precio: '' }, {}),
      productos: mapa,
      paraComprar: true,
    })
    expect(plan).toEqual({
      ok: true,
      pedidos: [
        {
          ficha: sixPack,
          body: { productoBaseId: lata.id, nombre: 'Six pack', equivalencia: 6, precio: 5490, paraVender: true, paraComprar: true },
        },
        {
          ficha: caja,
          body: { productoBaseId: lata.id, nombre: 'Caja de 24', equivalencia: 24, precio: null, paraVender: true, paraComprar: true },
        },
      ],
    })
  })

  it('dice qué falta, en palabras', () => {
    const plan = (base: ProductoVinculable | null, ...f: Array<Partial<FilaDeVinculo>>) =>
      planDeVinculo({ base, filas: filas(...f), productos: mapa, paraComprar: false })
    expect(plan(null, { fichaId: sixPack.id, trae: '6' })).toEqual({ ok: false, problema: 'Elige el producto suelto, el más chico.' })
    expect(plan(lata, {})).toEqual({ ok: false, problema: 'Elige al menos un pack o una caja de este producto.' })
    expect(plan(lata, { fichaId: promo.id, trae: '' })).toEqual({
      ok: false,
      problema: 'Escribe cuántas latas trae "Cristal promo".',
    })
    expect(plan(lata, { fichaId: promo.id, trae: '0' })).toMatchObject({ ok: false })
    expect(plan(lata, { fichaId: lata.id, trae: '6' })).toMatchObject({ ok: false, problema: expect.stringContaining('es el producto suelto') })
    expect(plan(lata, { fichaId: caja.id, trae: '24' }, { fichaId: caja.id, trae: '24' })).toMatchObject({
      ok: false,
      problema: expect.stringContaining('dos veces'),
    })
    expect(plan(lata, { fichaId: 'borrado', trae: '6' })).toMatchObject({ ok: false, problema: expect.stringContaining('ya no está') })
  })

  it('así va a quedar: las presentaciones con su precio y el stock convertido', () => {
    const plan = planDeVinculo({
      base: lata,
      filas: filas({ fichaId: sixPack.id, trae: '6', precio: '5490' }, { fichaId: caja.id, trae: '24', precio: '19990' }),
      productos: mapa,
      paraComprar: false,
    })
    if (!plan.ok) throw new Error(plan.problema)
    const stock = new Map([
      [lata.id, 36],
      [sixPack.id, 4],
      [caja.id, 2],
    ])
    expect(asiVaAQuedar({ base: lata, pedidos: plan.pedidos, stockDe: (id) => stock.get(id) ?? 0 })).toEqual({
      presentaciones: ['Unidad · $990', 'Six pack de 6 · $5.490', 'Caja de 24 · $19.990'],
      stock: { cuenta: '36 latas + 4 six packs + 2 cajas', total: '108 latas' },
    })
  })

  it('sin permiso de Stock no se inventan ceros; la ficha sin empaque se nombra entera', () => {
    const plan = planDeVinculo({ base: lata, filas: filas({ fichaId: promo.id, trae: '4', precio: '' }), productos: mapa, paraComprar: false })
    if (!plan.ok) throw new Error(plan.problema)
    expect(asiVaAQuedar({ base: lata, pedidos: plan.pedidos, stockDe: null })).toEqual({
      presentaciones: ['Unidad · $990', 'Cristal promo (trae 4) · $3.000'],
      stock: null,
    })
    expect(asiVaAQuedar({ base: lata, pedidos: plan.pedidos, stockDe: (id) => (id === promo.id ? 1 : 0) }).stock).toEqual({
      cuenta: '0 latas + 1 Cristal promo',
      total: '4 latas',
    })
  })

  it('las presentaciones que el suelto ya tenía también se ven', () => {
    const conSix = { ...lata, presentaciones: [six] }
    expect(asiVaAQuedar({ base: conSix, pedidos: [], stockDe: null }).presentaciones).toEqual(['Unidad · $990', 'Six pack · $5.490'])
  })

  it('el suelto por kilo se cuenta en kilos', () => {
    const queso = producto('Queso gauda', { unidad: 'kg', precio: 11990 })
    const horma = producto('Queso gauda horma', { precio: 50000 })
    const plan = planDeVinculo({
      base: queso,
      filas: filas({ fichaId: horma.id, trae: '3.5', precio: '' }),
      productos: new Map([[horma.id, horma]]),
      paraComprar: false,
    })
    if (!plan.ok) throw new Error(plan.problema)
    expect(asiVaAQuedar({ base: queso, pedidos: plan.pedidos, stockDe: (id) => (id === queso.id ? 1.5 : 2) }).stock).toEqual({
      cuenta: '1,5 kg + 2 Queso gauda horma',
      total: '8,5 kg',
    })
  })
})

describe('vincular de a una', () => {
  const a = producto('Cristal six pack lata')
  const b = producto('Cristal caja 24 latas')
  const c = producto('Cristal pack 12')
  const body = { productoBaseId: 'base', nombre: 'x', equivalencia: 6, precio: null, paraVender: true, paraComprar: false }

  it('una detrás de otra, y si una falla sigue con las demás y dice cuál', async () => {
    const orden: string[] = []
    let enVuelo = 0
    const resultado = await vincularUnaPorUna(
      [
        { ficha: a, body },
        { ficha: b, body },
        { ficha: c, body },
      ],
      async (id) => {
        enVuelo += 1
        expect(enVuelo).toBe(1)
        orden.push(id)
        await Promise.resolve()
        enVuelo -= 1
        if (id === b.id) throw new Error('"Cristal caja 24 latas" está en la promoción "Finde"')
      },
    )
    expect(orden).toEqual([a.id, b.id, c.id])
    expect(resultado).toEqual({
      quedaron: [
        { id: a.id, nombre: a.nombre },
        { id: c.id, nombre: c.nombre },
      ],
      noQuedaron: [{ id: b.id, nombre: b.nombre, motivo: '"Cristal caja 24 latas" está en la promoción "Finde"' }],
    })
  })

  it('un error sin mensaje igual se dice', async () => {
    const resultado = await vincularUnaPorUna([{ ficha: a, body }], () => Promise.reject(new Error('')))
    expect(resultado.noQuedaron[0].motivo).toBe('no se pudo juntar')
  })
})
