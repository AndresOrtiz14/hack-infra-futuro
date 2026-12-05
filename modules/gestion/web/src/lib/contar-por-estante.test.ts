import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  avanceDelConteo,
  borradorAntesDeMandar,
  borradorDespuesDeMandar,
  cambiosDelConteo,
  pideConfirmar,
  textoDeLosCambios,
  enIntentos,
  claveDelEstante,
  contadoVencido,
  cuentasDeLasPestanas,
  enQueSeCuenta,
  estadoDeLaFila,
  estantesDelLocal,
  filasDeLaPestana,
  loQueSeManda,
  moverElContado,
  pareceUnCodigo,
  notaDePresentaciones,
  olvidarGuardadosViejos,
  seEsconde,
  SIN_CATEGORIA,
  type FilaParaContar,
} from './contar-por-estante'
import { guardarBorrador, leerBorrador, lecturaDelConteo, type BorradorDelConteo } from './conteo-de-inventario'
import type { Presentacion } from '../api/productos'

const AHORA = new Date('2026-10-25T15:00:00.000Z')
const HACE_UN_RATO = '2026-10-25T14:00:00.000Z'

function presentacion(nombre: string, equivalencia: number, codigo: string | null = null): Presentacion {
  return {
    id: nombre,
    nombre,
    equivalencia,
    precio: null,
    precioDeVenta: 0,
    codigo,
    codigos: codigo ? [codigo] : [],
    paraVender: true,
    paraComprar: true,
  }
}

function fila(id: string, categoria: string | null, sistema: number, extra: Partial<FilaParaContar['producto']> = {}): FilaParaContar {
  return { producto: { id, nombre: id, categoria, unidad: 'un', ...extra }, sistema }
}

const vacio: BorradorDelConteo = { clave: 'k1', contados: {}, guardados: {} }

function con(contados: Record<string, string>, guardados: string[] = []): BorradorDelConteo {
  return {
    clave: 'k1',
    contados: Object.fromEntries(Object.entries(contados).map(([id, valor]) => [id, { valor, momento: HACE_UN_RATO }])),
    guardados: Object.fromEntries(guardados.map((id) => [id, { contado: 1, momento: HACE_UN_RATO }])),
  }
}

describe('los estantes del local', () => {
  const filas = [
    fila('cristal', 'Cervezas', 108),
    fila('escudo', 'cervezas ', 30),
    fila('heineken', 'Cervezas', 24),
    fila('coca', 'Bebidas', 10),
    fila('suelto', null, 3),
    fila('sin-nombre', '   ', 0),
  ]

  it('junta por categoría sin importar mayúsculas ni espacios, y deja "Sin categoría" al final', () => {
    const estantes = estantesDelLocal(filas, vacio)
    expect(estantes.map((e) => [e.nombre, e.total])).toEqual([
      ['Bebidas', 1],
      ['Cervezas', 3],
      [SIN_CATEGORIA, 2],
    ])
    expect(claveDelEstante(' Cervezas')).toBe(claveDelEstante('cervezas'))
    expect(claveDelEstante(null)).toBe('')
  })

  it('cuenta lo escrito y lo guardado, y dice "Listo" solo con todo guardado', () => {
    const [bebidas, cervezas] = estantesDelLocal(filas, con({ cristal: '108', escudo: '' }, ['coca']))
    expect(bebidas).toMatchObject({ contados: 1, total: 1, porGuardar: 0, listo: true })
    // El vacío no es un cero: escudo sigue sin contar.
    expect(cervezas).toMatchObject({ contados: 1, total: 3, porGuardar: 1, listo: false })
    const todo = estantesDelLocal(filas, con({ cristal: '1', escudo: '2', heineken: '3' }))[1]
    // Todo contado pero sin terminar: todavía no es "Listo".
    expect(todo).toMatchObject({ contados: 3, porGuardar: 3, listo: false })
  })

  it('el avance redondea, pero no dice 100% si falta uno ni 0% si ya se contó algo', () => {
    expect(avanceDelConteo([{ total: 2150, contados: 186 }])).toEqual({ contados: 186, total: 2150, porcentaje: 9 })
    expect(avanceDelConteo([{ total: 2150, contados: 2149 }]).porcentaje).toBe(99)
    expect(avanceDelConteo([{ total: 2150, contados: 1 }]).porcentaje).toBe(1)
    expect(avanceDelConteo([{ total: 10, contados: 10 }]).porcentaje).toBe(100)
    expect(avanceDelConteo([]).porcentaje).toBe(0)
  })
})

describe('lo que se esconde', () => {
  it('con las ventas a mano: el sistema dice 0 y no se vendió en tres meses', () => {
    const vendidos = new Set(['se-vende'])
    expect(seEsconde(fila('parado', 'X', 0), vendidos, vacio)).toBe(true)
    expect(seEsconde(fila('se-vende', 'X', 0), vendidos, vacio)).toBe(false)
    expect(seEsconde(fila('con-stock', 'X', 4), vendidos, vacio)).toBe(false)
    // El negativo no es "nada": es el sistema equivocado, y es justo lo que hay que contar.
    expect(seEsconde(fila('negativo', 'X', -2), vendidos, vacio)).toBe(false)
  })

  it('sin las ventas, se esconde todo lo que el sistema dice 0', () => {
    expect(seEsconde(fila('parado', 'X', 0), null, vacio)).toBe(true)
  })

  it('lo que ya se contó nunca se esconde', () => {
    expect(seEsconde(fila('parado', 'X', 0), null, con({ parado: '0' }))).toBe(false)
    expect(seEsconde(fila('parado', 'X', 0), null, con({}, ['parado']))).toBe(false)
  })
})

describe('el estado de cada fila', () => {
  it('calza, faltan, sobran, sin contar y guardado', () => {
    const b = con({ a: '108', b: '27', c: '26', d: '' }, ['e'])
    expect(estadoDeLaFila('a', 108, b, AHORA)).toEqual({ tipo: 'calza' })
    expect(estadoDeLaFila('b', 30, b, AHORA)).toEqual({ tipo: 'faltan', cuanto: 3 })
    expect(estadoDeLaFila('c', 24, b, AHORA)).toEqual({ tipo: 'sobran', cuanto: 2 })
    expect(estadoDeLaFila('d', 12, b, AHORA)).toEqual({ tipo: 'sin-contar' })
    expect(estadoDeLaFila('e', 5, b, AHORA)).toEqual({ tipo: 'guardado' })
    expect(estadoDeLaFila('x', 5, b, AHORA)).toEqual({ tipo: 'sin-contar' })
  })

  it('lo decimal se compara sin el error de la coma flotante', () => {
    expect(estadoDeLaFila('k', 0.3, con({ k: String(0.1 + 0.2) }), AHORA)).toEqual({ tipo: 'calza' })
  })

  it('lo escrito hace más de siete días está vencido: el servidor no lo acepta', () => {
    const viejo: BorradorDelConteo = { clave: 'k', contados: { a: { valor: '3', momento: '2026-10-17T15:00:00.000Z' } } }
    expect(estadoDeLaFila('a', 3, viejo, AHORA)).toEqual({ tipo: 'vencido' })
    expect(contadoVencido('2026-10-19T15:00:00.000Z', AHORA)).toBe(false)
    expect(contadoVencido('no es fecha', AHORA)).toBe(true)
  })
})

describe('las pestañas del estante', () => {
  const filas = [fila('a', 'C', 10), fila('b', 'C', 5), fila('c', 'C', 1), fila('d', 'C', 2)]
  const b = con({ a: '10', b: '4' }, ['d'])

  it('cuenta Faltan, Contados y No calzan', () => {
    expect(cuentasDeLasPestanas(filas, b, AHORA)).toEqual({ faltan: 1, contados: 3, 'no-calzan': 1 })
  })

  it('filtra por pestaña', () => {
    expect(filasDeLaPestana(filas, 'faltan', b, AHORA).map((f) => f.producto.id)).toEqual(['c'])
    expect(filasDeLaPestana(filas, 'no-calzan', b, AHORA).map((f) => f.producto.id)).toEqual(['b'])
    expect(filasDeLaPestana(filas, 'contados', b, AHORA).map((f) => f.producto.id)).toEqual(['a', 'b', 'd'])
  })

  it('la fila que se empezó a contar no se escapa de "Faltan" hasta cambiar de pestaña', () => {
    expect(filasDeLaPestana(filas, 'faltan', b, AHORA, new Set(['a'])).map((f) => f.producto.id)).toEqual(['a', 'c'])
  })
})

describe('los botones y el escáner', () => {
  it('suma y resta sin bajar de cero, y lo que no se entiende empieza en cero', () => {
    expect(moverElContado(undefined, 1)).toBe('1')
    expect(moverElContado('', 1)).toBe('1')
    expect(moverElContado('27', -1)).toBe('26')
    expect(moverElContado('0', -1)).toBe('0')
    expect(moverElContado('abc', 6)).toBe('6')
    expect(moverElContado('0.1', 0.2)).toBe('0.3')
  })

  it('un código escaneado en el campo de la cantidad se reconoce como lectura', () => {
    expect(pareceUnCodigo('7800000000028')).toBe(true)
    expect(pareceUnCodigo('78020011')).toBe(true)
    expect(pareceUnCodigo('7802')).toBe(false)
    expect(pareceUnCodigo('1.500')).toBe(false)
    expect(pareceUnCodigo('12,5')).toBe(false)
  })

  it('el código del six-pack suma las seis latas', () => {
    const cristal = {
      id: 'cristal',
      nombre: 'Cristal lata 350',
      codigo: '7802100000017',
      presentaciones: [presentacion('Six-pack', 6, '7802100000604')],
    }
    const lectura = lecturaDelConteo('7802100000604', [cristal])
    expect(lectura?.producto.id).toBe('cristal')
    expect(lectura?.suma).toBe(6)
    expect(moverElContado('12', lectura?.suma ?? 1)).toBe('18')
    expect(lecturaDelConteo('7802100000017', [cristal])?.suma).toBe(1)
  })
})

describe('la línea de las presentaciones', () => {
  it('dice en qué se cuenta y cuánto trae cada una', () => {
    expect(
      notaDePresentaciones({ unidad: 'un', presentaciones: [presentacion('Lata', 1), presentacion('Six-pack', 6)] }),
    ).toBe('Cuenta en latas: un six-pack son 6')
    expect(
      notaDePresentaciones({ unidad: 'un', presentaciones: [presentacion('Six-pack', 6), presentacion('Caja', 24)] }),
    ).toBe('Cuenta en unidades: un six-pack son 6, una caja son 24')
    expect(notaDePresentaciones({ unidad: 'kg', presentaciones: [presentacion('Palta', 0.25)] })).toBe(
      'Cuenta en kilos: una palta son 0,25',
    )
  })

  it('sin otra presentación que la de a uno no dice nada', () => {
    expect(notaDePresentaciones({ unidad: 'un', presentaciones: [presentacion('Unidad', 1)] })).toBeNull()
    expect(notaDePresentaciones({ unidad: 'un' })).toBeNull()
  })

  it('nombra la unidad como se dice', () => {
    expect(enQueSeCuenta({ unidad: 'Botella' })).toBe('botellas')
    expect(enQueSeCuenta({ unidad: 'lt' })).toBe('litros')
    expect(enQueSeCuenta({ unidad: 'pan' })).toBe('panes')
  })
})

describe('lo que se manda al terminar', () => {
  const contados = {
    a: { valor: '10', momento: '2026-10-25T14:10:00.000Z' },
    b: { valor: '4', momento: '2026-10-25T14:05:00.000Z' },
    c: { valor: '', momento: '2026-10-25T14:00:00.000Z' },
    otro: { valor: '7', momento: '2026-10-25T13:00:00.000Z' },
    viejo: { valor: '2', momento: '2026-10-10T13:00:00.000Z' },
  }

  it('solo lo escrito de ese estante, con la hora de la primera fila contada', () => {
    const r = loQueSeManda(contados, new Set(['a', 'b', 'c']), AHORA)
    expect(r.lineas.map((l) => l.productoId)).toEqual(['a', 'b'])
    expect(r.momento).toBe('2026-10-25T14:05:00.000Z')
    // Cada línea lleva su propia hora: lo vendido después de contarla se respeta.
    expect(r.lineas[0].momento).toBe('2026-10-25T14:10:00.000Z')
  })

  it('"Guardar todo" manda todo, y lo vencido se aparta en vez de hacer fallar el envío', () => {
    const r = loQueSeManda(contados, null, AHORA)
    expect(r.lineas.map((l) => l.productoId).sort()).toEqual(['a', 'b', 'otro'])
    expect(r.vencidas).toBe(1)
  })

  it('sin nada escrito no hay momento', () => {
    expect(loQueSeManda({}, null, AHORA)).toEqual({ lineas: [], vencidas: 0, momento: null })
  })
})

describe('el borrador después de mandar', () => {
  const borrador = con({ a: '10', b: '4', otro: '7' })
  const mandadas = [
    { productoId: 'a', contado: 10, momento: HACE_UN_RATO, clave: 'k1' },
    { productoId: 'b', contado: 4, momento: HACE_UN_RATO, clave: 'k1' },
  ]

  it('lo que entró pasa a guardado, lo del otro estante sigue escrito, y la clave se renueva', () => {
    const r = borradorDespuesDeMandar(
      borrador,
      { lineas: [{ productoId: 'a', contado: 10, estado: 'corregido' }, { productoId: 'b', contado: 4, estado: 'ya-estaba' }] },
      mandadas,
      () => 'k2',
      AHORA,
    )
    expect(Object.keys(r.contados)).toEqual(['otro'])
    expect(r.guardados).toEqual({
      a: { contado: 10, momento: AHORA.toISOString() },
      b: { contado: 4, momento: AHORA.toISOString() },
    })
    expect(r.clave).toBe('k2')
  })

  it('lo que no se pudo se queda escrito, con la clave con que se mandó', () => {
    const r = borradorDespuesDeMandar(
      borradorAntesDeMandar(borrador, mandadas),
      { lineas: [{ productoId: 'a', contado: 10, estado: 'corregido' }, { productoId: 'b', contado: 4, estado: 'no-se-pudo' }] },
      mandadas,
      () => 'k2',
      AHORA,
    )
    expect(Object.keys(r.contados).sort()).toEqual(['b', 'otro'])
    expect(r.contados.b?.clave).toBe('k1')
    expect(Object.keys(r.guardados ?? {})).toEqual(['a'])
    // Lo que se escriba después va con otra.
    expect(r.clave).toBe('k2')
  })

  it('lo que se corrigió mientras se guardaba se queda escrito', () => {
    const corregido = { ...borrador, contados: { ...borrador.contados, a: { valor: '11', momento: '2026-10-25T14:59:00.000Z' } } }
    const r = borradorDespuesDeMandar(
      corregido,
      { lineas: [{ productoId: 'a', contado: 10, estado: 'corregido' }, { productoId: 'b', contado: 4, estado: 'corregido' }] },
      mandadas,
      () => 'k2',
      AHORA,
    )
    expect(r.contados.a?.valor).toBe('11')
    expect(r.contados.b).toBeUndefined()
  })

  /**
   * EL GUARDADO A MEDIAS (revisión del 28-11-2026, #109). La primera tanda
   * entró y la segunda se cortó: antes nada quedaba anotado, y corregir un
   * producto de la primera iba con la misma clave, el servidor contestaba "ya
   * estaba" y la fila decía "guardado" con un número que no quedó.
   */
  it('lo que no tuvo respuesta no dice guardado: sigue escrito con su clave', () => {
    const r = borradorDespuesDeMandar(
      borradorAntesDeMandar(borrador, mandadas),
      { lineas: [{ productoId: 'a', contado: 10, estado: 'corregido' }] },
      mandadas,
      () => 'k2',
      AHORA,
    )
    expect(Object.keys(r.guardados ?? {})).toEqual(['a'])
    expect(r.contados.b).toEqual({ valor: '4', momento: HACE_UN_RATO, clave: 'k1' })
  })

  it('la corrección después de un guardado a medias va con una clave nueva y no se pierde', () => {
    const aMedias = borradorDespuesDeMandar(
      borradorAntesDeMandar(borrador, mandadas),
      { lineas: [{ productoId: 'a', contado: 10, estado: 'corregido' }] },
      mandadas,
      () => 'k2',
      AHORA,
    )
    // Se corrige la a, que ya había entrado: el número nuevo no trae clave.
    const corregido = { ...aMedias, contados: { ...aMedias.contados, a: { valor: '9', momento: AHORA.toISOString() } } }

    const { lineas } = loQueSeManda(corregido.contados, new Set(['a', 'b']), AHORA, corregido.clave)

    expect(lineas.map((l) => [l.productoId, l.clave])).toEqual([
      ['b', 'k1'],
      ['a', 'k2'],
    ])
    expect(enIntentos(lineas).map((i) => [i.clave, i.lineas.map((l) => l.productoId)])).toEqual([
      ['k1', ['b']],
      ['k2', ['a']],
    ])
  })

  it('"ya estaba" del reintento con la misma clave sí confirma: había entrado', () => {
    const r = borradorDespuesDeMandar(
      borrador,
      { lineas: [{ productoId: 'a', contado: 10, estado: 'ya-estaba' }, { productoId: 'b', contado: 4, estado: 'coincide' }] },
      mandadas,
      () => 'k2',
      AHORA,
    )
    expect(Object.keys(r.guardados ?? {}).sort()).toEqual(['a', 'b'])
  })

  it('lo guardado hace más de siete días se olvida: es de otra toma', () => {
    const b: BorradorDelConteo = {
      clave: 'k',
      contados: {},
      guardados: { nuevo: { contado: 1, momento: HACE_UN_RATO }, viejo: { contado: 1, momento: '2026-09-30T00:00:00.000Z' } },
    }
    expect(Object.keys(olvidarGuardadosViejos(b, AHORA).guardados ?? {})).toEqual(['nuevo'])
  })
})

describe('el borrador en el navegador', () => {
  afterEach(() => vi.unstubAllGlobals())

  function conAlmacen(setItem?: () => void) {
    const guardado = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: setItem ?? ((k: string, v: string) => guardado.set(k, v)),
      removeItem: (k: string) => guardado.delete(k),
    })
    return guardado
  }

  it('un borrador de antes, sin guardados, se sigue leyendo', () => {
    conAlmacen().set('x', JSON.stringify({ clave: 'k', contados: { a: { valor: '3', momento: HACE_UN_RATO } } }))
    expect(leerBorrador('x')).toEqual({ clave: 'k', contados: { a: { valor: '3', momento: HACE_UN_RATO } }, guardados: {} })
  })

  it('lo guardado vuelve igual al abrir mañana', () => {
    conAlmacen()
    const b = con({ a: '3' }, ['z'])
    expect(guardarBorrador('x', b)).toBe(true)
    expect(leerBorrador('x')).toEqual(b)
  })

  it('si el navegador no deja guardar, no se rompe y lo dice', () => {
    conAlmacen(() => {
      throw new Error('QuotaExceededError')
    })
    expect(guardarBorrador('x', vacio)).toBe(false)
  })

  it('sin almacenamiento del todo (ventana privada estricta), tampoco se rompe', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(guardarBorrador('x', vacio)).toBe(false)
    expect(leerBorrador('x')).toBeNull()
  })

  it('lo ilegible se toma como que no hay borrador', () => {
    const almacen = conAlmacen()
    almacen.set('x', '{roto')
    expect(leerBorrador('x')).toBeNull()
    almacen.set('x', JSON.stringify({ clave: 'k', contados: null }))
    expect(leerBorrador('x')).toBeNull()
  })
})

/**
 * TERMINAR Y AJUSTAR MUESTRA LO QUE VA A CAMBIAR (revisión del 28-11-2026, #108).
 * En la prueba, una fila de cerveza que se abrió y quedó en 0 dejó el producto
 * en 0: -48 unidades, $33.600, sin que nadie lo viera antes.
 */
describe('lo que va a cambiar al terminar un estante', () => {
  const filas = new Map([
    ['cerveza', { producto: { nombre: 'Cerveza lata', unidad: 'un', costo: 700 }, sistema: 48 }],
    ['mani', { producto: { nombre: 'Maní', unidad: 'un', costo: 300 }, sistema: 10 }],
    ['queso', { producto: { nombre: 'Queso', unidad: 'kg', costo: null }, sistema: 2.5 }],
    ['pan', { producto: { nombre: 'Pan', unidad: 'un', costo: 150 }, sistema: 20 }],
  ])

  it('lista lo que cambia, del que más dinero mueve al que menos, sin lo que calza', () => {
    const cambios = cambiosDelConteo(
      [
        { productoId: 'mani', contado: 8 },
        { productoId: 'cerveza', contado: 0 },
        { productoId: 'pan', contado: 20 },
        { productoId: 'queso', contado: 2 },
      ],
      filas,
    )

    expect(cambios.map((c) => [c.nombre, c.sistema, c.contado, c.pesos])).toEqual([
      ['Cerveza lata', 48, 0, 33600],
      ['Maní', 10, 8, 600],
      ['Queso', 2.5, 2, null],
    ])
    expect(textoDeLosCambios(cambios)).toBe('Cerveza lata: 48 → 0 (faltan $33.600)\nManí: 10 → 8 (faltan $600)\nQueso: 2,5 kg → 2 kg')
  })

  it('pide confirmar si algo con stock queda en 0, aunque no tenga costo', () => {
    expect(pideConfirmar(cambiosDelConteo([{ productoId: 'queso', contado: 0 }], filas))).toBe(true)
  })

  it('pide confirmar si lo que se mueve pasa de $20.000 a costo', () => {
    expect(pideConfirmar(cambiosDelConteo([{ productoId: 'cerveza', contado: 10 }], filas))).toBe(true)
  })

  it('lo chico va de una, como decidió Danilo el 25-10', () => {
    expect(pideConfirmar(cambiosDelConteo([{ productoId: 'mani', contado: 8 }, { productoId: 'pan', contado: 21 }], filas))).toBe(false)
    expect(pideConfirmar([])).toBe(false)
  })

  it('con muchos cambios dice cuántos más hay', () => {
    const muchos = Array.from({ length: 10 }, (_, i) => ({
      productoId: `p${i}`,
      nombre: `Producto ${i}`,
      unidad: 'un',
      sistema: 5,
      contado: 4,
      pesos: 100,
    }))
    expect(textoDeLosCambios(muchos, 8).split('\n').at(-1)).toBe('y 2 productos más')
  })
})
