import { describe, expect, it, vi } from 'vitest'
import { avisoDeLosQueNoSeVen, buscadorDe, camposDeProducto, palabrasDe, paraComparar } from './buscar'

interface P {
  nombre: string
  codigo: string | null
  codigosAlternativos?: string[]
  categoria?: string | null
}

/** Un pedazo del catálogo de un minimarket, en el orden en que llega (alfabético). */
const CATALOGO: P[] = [
  { nombre: 'Azúcar Iansa 1 kg', codigo: '7802000000011', categoria: 'Abarrotes' },
  { nombre: 'Coca-Cola 1,5 L', codigo: '7801610001196', categoria: 'Bebidas' },
  { nombre: 'Empanada de pino', codigo: null, categoria: 'Panadería' },
  { nombre: 'Fideos spaghetti 400 g', codigo: '7802575000123', categoria: 'Abarrotes' },
  { nombre: 'Jamón pierna', codigo: '2000100', categoria: 'Cecinas' },
  { nombre: 'Leche entera Colún 1 L', codigo: '7802920000017', codigosAlternativos: ['7802920999990'], categoria: 'Lácteos' },
  { nombre: 'Pan amasado', codigo: '2000200', categoria: 'Panadería' },
  { nombre: 'Queso Niño', codigo: '2000300', categoria: 'Cecinas' },
]

const nombres = (lista: P[]) => lista.map((p) => p.nombre)
const vender = buscadorDe(CATALOGO, camposDeProducto)

describe('Buscar sin tildes ni mayúsculas', () => {
  it('"azucar", "jamon" y "colun" encuentran lo que el catálogo tiene con tilde', () => {
    expect(nombres(vender.buscar('azucar').primeros)).toEqual(['Azúcar Iansa 1 kg'])
    expect(nombres(vender.buscar('jamon').primeros)).toEqual(['Jamón pierna'])
    expect(nombres(vender.buscar('colun').primeros)).toEqual(['Leche entera Colún 1 L'])
    expect(nombres(vender.buscar('queso nino').primeros)).toEqual(['Queso Niño'])
  })

  it('y al revés: con tilde o en mayúscula encuentra lo que se cargó sin', () => {
    const sinTildes = buscadorDe([{ nombre: 'Jamon pierna', codigo: null }], camposDeProducto)
    expect(sinTildes.buscar('JAMÓN').total).toBe(1)
    expect(vender.buscar('AZÚCAR').total).toBe(1)
  })

  it('también si el nombre se guardó con la tilde como letra aparte (copiado de otro sistema)', () => {
    const copiado = buscadorDe([{ nombre: 'Jamón pierna'.normalize('NFD'), codigo: null }], camposDeProducto)
    expect(copiado.buscar('jamon').total).toBe(1)
    expect(copiado.buscar('jamón').total).toBe(1)
  })

  it('lo que Enter elegiría con "azucar" es el azúcar, no el aviso de que no está cargado', () => {
    expect(vender.buscar('azucar', 6).primeros[0]?.nombre).toBe('Azúcar Iansa 1 kg')
  })
})

describe('Todas las palabras, en cualquier orden', () => {
  it('"fideos 400" encuentra "Fideos spaghetti 400 g", y también escrito al revés', () => {
    expect(nombres(vender.buscar('fideos 400').primeros)).toEqual(['Fideos spaghetti 400 g'])
    expect(nombres(vender.buscar('400 fideos').primeros)).toEqual(['Fideos spaghetti 400 g'])
    expect(nombres(vender.buscar('  spaghetti   FIDEOS ').primeros)).toEqual(['Fideos spaghetti 400 g'])
  })

  it('si una palabra no está, no aparece', () => {
    expect(vender.buscar('fideos 500').total).toBe(0)
    expect(vender.buscar('leche soprole').total).toBe(0)
  })
})

describe('Por código de barras', () => {
  it('el código entero, un pedazo, o cualquiera de sus códigos', () => {
    expect(nombres(vender.buscar('7802575000123').primeros)).toEqual(['Fideos spaghetti 400 g'])
    expect(nombres(vender.buscar('2000100').primeros)).toEqual(['Jamón pierna'])
    expect(nombres(vender.buscar('7802920999990').primeros)).toEqual(['Leche entera Colún 1 L'])
  })

  it('un número escrito junto al nombre no calza con un pedazo del código', () => {
    // El código de los fideos de 400 g, 7802575000123, tiene un "500" adentro:
    // con "fideos 500" Enter vendería los de 400.
    expect(vender.buscar('500').total).toBe(1)
    expect(vender.buscar('fideos 500').total).toBe(0)
  })

  it('una palabra no calza pegando el nombre con la categoría', () => {
    const productos = buscadorDe(CATALOGO, (p) => ({ ...camposDeProducto(p), otros: [p.categoria] }))
    // "Pan amasado" y "Panadería" pegados serían "pan amasado panaderia".
    expect(CATALOGO.filter(productos.filtro('amasadopan'))).toHaveLength(0)
    expect(CATALOGO.filter(productos.filtro('amasado panaderia'))).toHaveLength(1)
  })
})

describe('Lo más probable primero', () => {
  it('con "pan" sale "Pan amasado" antes que "Empanada", aunque la lista venga alfabética', () => {
    expect(nombres(vender.buscar('pan').primeros)).toEqual(['Pan amasado', 'Empanada de pino'])
  })

  it('el código escrito entero va antes que los nombres que lo contienen', () => {
    const lista: P[] = [
      { nombre: 'Bolsa 2000200 unidades', codigo: null },
      { nombre: 'Pan amasado', codigo: '2000200' },
    ]
    expect(nombres(buscadorDe(lista, camposDeProducto).buscar('2000200').primeros)).toEqual([
      'Pan amasado',
      'Bolsa 2000200 unidades',
    ])
  })

  it('las palabras que empiezan una palabra del nombre van antes que las que están en medio', () => {
    const lista: P[] = [
      { nombre: 'Galletas 1400 g', codigo: null },
      { nombre: 'Galletas 400 g', codigo: null },
    ]
    expect(nombres(buscadorDe(lista, camposDeProducto).buscar('galletas 400').primeros)).toEqual([
      'Galletas 400 g',
      'Galletas 1400 g',
    ])
  })
})

describe('Cuántos hay y cuántos se ven', () => {
  const galletas: P[] = Array.from({ length: 20 }, (_, i) => ({ nombre: `Galletas surtido ${i + 1}`, codigo: null }))
  const buscador = buscadorDe(galletas, camposDeProducto)

  it('corta en el tope pero cuenta todos los que calzan', () => {
    const { primeros, total } = buscador.buscar('galletas', 6)
    expect(primeros).toHaveLength(6)
    expect(total).toBe(20)
  })

  it('avisa los que quedaron fuera, con punto de miles', () => {
    expect(avisoDeLosQueNoSeVen(20, 6)).toBe('y 14 más, sigue escribiendo')
    expect(avisoDeLosQueNoSeVen(3000, 6)).toBe('y 2.994 más, sigue escribiendo')
  })

  it('y no dice nada si se ven todos', () => {
    expect(avisoDeLosQueNoSeVen(6, 6)).toBeNull()
    expect(avisoDeLosQueNoSeVen(2, 6)).toBeNull()
  })

  it('en "¿Es algo que ya vendes?" el tope es 5 y también avisa', () => {
    // Ese cuadro es el que evita la ficha duplicada: se abre cuando la pistola
    // leyó un código que no está, y ofrece sumárselo a algo que ya se vende. Si
    // el producto que ya existe queda fuera de los 5 y nadie lo dice, el cajero
    // cree que no está cargado, lo carga de nuevo y el stock queda partido.
    const { primeros, total } = buscador.buscar('galletas', 5)
    expect(primeros).toHaveLength(5)
    expect(avisoDeLosQueNoSeVen(total, primeros.length)).toBe('y 15 más, sigue escribiendo')
  })

  it('sin nada escrito no busca', () => {
    expect(buscador.buscar('   ')).toEqual({ primeros: [], total: 0 })
  })
})

describe('Como filtro de una lista', () => {
  it('sin nada escrito deja pasar todo', () => {
    expect(CATALOGO.filter(vender.filtro(''))).toHaveLength(CATALOGO.length)
  })

  it('en Productos también se encuentra por categoría, sin tilde', () => {
    const productos = buscadorDe(CATALOGO, (p) => ({ ...camposDeProducto(p), otros: [p.categoria] }))
    expect(nombres(CATALOGO.filter(productos.filtro('lacteos')))).toEqual(['Leche entera Colún 1 L'])
    expect(CATALOGO.filter(vender.filtro('lacteos'))).toHaveLength(0)
  })

  it('lo que no venía en la lista preparada no calza', () => {
    const otro: P = { nombre: 'Azúcar Iansa 1 kg', codigo: null }
    expect(vender.filtro('azucar')(otro)).toBe(false)
  })
})

describe('El catálogo se prepara una vez, no en cada tecla', () => {
  it('buscar muchas veces no vuelve a leer los productos', () => {
    const campos = vi.fn(camposDeProducto)
    const buscador = buscadorDe(CATALOGO, campos)
    for (const tecla of ['a', 'az', 'azu', 'azuc', 'azuca', 'azucar']) {
      buscador.buscar(tecla, 6)
      CATALOGO.filter(buscador.filtro(tecla))
    }
    expect(campos).toHaveBeenCalledTimes(CATALOGO.length)
  })
})

describe('La forma en que se compara', () => {
  it('quita tildes y diéresis, baja a minúscula y junta los espacios', () => {
    expect(paraComparar('  Pingüino   AZÚCAR ñandú ')).toBe('pinguino azucar nandu')
    expect(palabrasDe(' fideos   400 ')).toEqual(['fideos', '400'])
    expect(palabrasDe('   ')).toEqual([])
  })
})

describe('el SKU y las presentaciones también se buscan', () => {
  const cristal = {
    nombre: 'Cristal lata 470',
    codigo: '7802100000005',
    sku: 'CR-470',
    presentaciones: [{ nombre: 'Six-pack', codigos: ['7802100000012'] }],
  }
  const otra = { nombre: 'Escudo lata 350', codigo: null, sku: null, presentaciones: [] }
  const b = buscadorDe([otra, cristal], camposDeProducto)

  it('por el SKU, sin importar mayúsculas, y primero', () => {
    expect(b.buscar('cr-470').primeros.map((p) => p.nombre)).toEqual(['Cristal lata 470'])
  })

  it('"six-pack" encuentra la cerveza que se vende en six-pack, y su código también', () => {
    expect(b.buscar('six-pack').primeros.map((p) => p.nombre)).toEqual(['Cristal lata 470'])
    expect(b.buscar('7802100000012').primeros.map((p) => p.nombre)).toEqual(['Cristal lata 470'])
  })
})
