import { describe, expect, it } from 'vitest'
import {
  EL_EXENTO_NO_LLEVA_IVA,
  EL_MARGEN_ES_SIN_IVA,
  elAvisoDelMargen,
  loQueDeja,
  margenSobreElCosto,
  ordenarPorLoQueDeja,
  precioSinIva,
  tasaSegunElCatalogo,
  type PlatoQueDeja,
} from './que-deja'
import { margen } from './margen-del-producto'

/**
 * UNA SOLA REGLA PARA "CUÁNTO DEJA", EN LAS CUATRO PANTALLAS.
 *
 * El detergente es el caso real del 15-09-2026: $2.205 en góndola, $1.235 de
 * costo. Reportes y Precio del día le restaban el costo al precio CON IVA y
 * decían $970; Productos y La carta sacaban el IVA primero y decían $618. Los
 * $352 de diferencia son el IVA, que se le debe al SII.
 *
 * Cada caso de acá abajo entra por la MISMA puerta que usa su pantalla, con los
 * nombres de campo que tiene cada una, para que el día que una se desvíe el test
 * se ponga rojo en vez de que lo descubra el dueño sacando la cuenta a mano.
 */
const DETERGENTE = { precio: 2205, costo: 1235, tasaIva: '19' }

/** Productos: la columna Margen y el cartel de la ficha, sobre el producto. */
const comoProductos = (p: { precio: number; costo: number | null; tasaIva: string }) =>
  loQueDeja(p)

/**
 * Reportes: una fila de `porProducto`, donde el precio es lo VENDIDO del
 * período y `neto` es lo mismo sin IVA, ya sumado por el servidor con la tasa
 * que llevaba cada línea el día de la venta.
 */
const comoReportes = (
  f: { vendido: number; neto?: number | null; costo: number | null },
  tasaIva: string,
) => loQueDeja({ precio: f.vendido, neto: f.neto, costo: f.costo, tasaIva })

/** Precio del día: el precio que se está tipeando, contra el costo cargado. */
const comoPrecioDelDia = (f: { precio: number; costo: number | null }, tasaIva: string) =>
  loQueDeja({ precio: f.precio, costo: f.costo, tasaIva })

/**
 * La carta: el número llega costeado del servidor
 * (`recetas/application/receta.use-cases`), que hace `round(precio / 1,19) - costo`.
 * Se escribe la cuenta del servidor a mano, a propósito: si la de acá se desvía,
 * la pantalla mostraría un número y el servidor otro.
 */
const comoElServidorCosteaLaCarta = (precio: number, costo: number) =>
  Math.round(precio / 1.19) - costo

describe('cuánto deja, la regla única', () => {
  it('el IVA no es ganancia: el detergente deja $618, no $970', () => {
    expect(loQueDeja(DETERGENTE)).toBe(618)
    // La cuenta vieja, la que inflaba el número en un 57%.
    expect(loQueDeja(DETERGENTE)).not.toBe(DETERGENTE.precio - DETERGENTE.costo)
  })

  it('el mismo producto deja lo mismo en las cuatro pantallas', () => {
    expect([
      comoProductos(DETERGENTE),
      comoReportes({ vendido: 2205, costo: 1235 }, '19'),
      comoPrecioDelDia({ precio: 2205, costo: 1235 }, '19'),
      comoElServidorCosteaLaCarta(2205, 1235),
    ]).toEqual([618, 618, 618, 618])
  })

  it('y el porcentaje también es el mismo: 50% y no 79%', () => {
    expect(margenSobreElCosto(DETERGENTE)).toBe(50)
    // Productos lo pinta como texto, pero es el mismo número.
    expect(margen(DETERGENTE)).toBe('50%')
    expect(margenSobreElCosto(DETERGENTE)).not.toBe(
      Math.round(((DETERGENTE.precio - DETERGENTE.costo) / DETERGENTE.costo) * 100),
    )
  })

  it('el precio sin IVA se redondea al peso, como el backend', () => {
    // 2.205 / 1,19 = 1.852,94... En Chile no hay centavos.
    expect(precioSinIva(DETERGENTE)).toBe(1853)
  })

  it('al exento no se le saca nada: el precio ES el neto', () => {
    expect(loQueDeja({ precio: 1000, costo: 800, tasaIva: '0' })).toBe(200)
    expect(margenSobreElCosto({ precio: 1000, costo: 800, tasaIva: '0' })).toBe(25)
  })

  /**
   * LA TASA YA NO SE PUEDE OMITIR. Antes era opcional y la ausencia se
   * calculaba como gravada en silencio: el campo que decide si se descuenta el
   * 19% se podía olvidar sin que nada se pusiera rojo. Los casos de acá abajo
   * la escriben siempre, y el que no la sabe (Precio del día mientras carga)
   * pasa por `tasaSegunElCatalogo` y no pinta ningún número.
   */
  it('sin costo cargado no inventa un margen', () => {
    // `null` no es "deja cero": cero diría que ese producto no deja nada.
    expect(loQueDeja({ precio: 2205, costo: null, tasaIva: '19' })).toBeNull()
    expect(margenSobreElCosto({ precio: 2205, costo: null, tasaIva: '19' })).toBeNull()
  })

  it('con el costo en cero deja todo el neto, pero el porcentaje no existe', () => {
    expect(loQueDeja({ precio: 2205, costo: 0, tasaIva: '19' })).toBe(1853)
    expect(margenSobreElCosto({ precio: 2205, costo: 0, tasaIva: '19' })).toBeNull()
  })

  it('el que pierde plata lo dice en negativo, no en cero', () => {
    // Precio $1.190 (neto $1.000) con costo $1.200: se vende a pérdida.
    expect(loQueDeja({ precio: 1190, costo: 1200, tasaIva: '19' })).toBe(-200)
  })

  it('la pantalla avisa que el margen es sin IVA, con una sola frase', () => {
    expect(EL_MARGEN_ES_SIN_IVA).toContain('sin IVA')
    expect(EL_MARGEN_ES_SIN_IVA).toContain('SII')
  })

  /**
   * AL EXENTO NO SE LE DESCONTÓ NADA, Y DECIRLE QUE SÍ ES MENTIRLE.
   *
   * El cartel verde de la ficha de producto nuevo habla de UN producto cuya
   * tasa la pantalla ya conoce (el selector de IVA está tres campos más
   * arriba). Si ahí dice "ese 19% se le debe al SII", el que carga un exento
   * cree que el sistema le sacó plata que no le sacó y pone el precio más
   * arriba de lo que corresponde.
   */
  it('al exento la pantalla le dice que no se le descontó nada', () => {
    expect(elAvisoDelMargen('0')).toBe(EL_EXENTO_NO_LLEVA_IVA)
    expect(elAvisoDelMargen('0')).toContain('exento')
    expect(elAvisoDelMargen('0')).not.toContain('19%')
    expect(elAvisoDelMargen('0')).not.toContain('SII')
  })

  it('al gravado le dice la frase de siempre, la misma de las otras pantallas', () => {
    expect(elAvisoDelMargen('19')).toBe(EL_MARGEN_ES_SIN_IVA)
  })
})

/**
 * REPORTES: EL NETO SALE DE LA VENTA, NO DEL CATÁLOGO DE HOY.
 *
 * Un reporte de marzo tiene que dar lo mismo se mire en marzo o en agosto. Si
 * el neto se deriva de la tasa que el producto tiene HOY, corregir una ficha
 * mal marcada mueve el margen de todas las ventas pasadas: las que salieron
 * exentas en la boleta y se informaron en la casilla exenta del SII pasarían a
 * mostrarse un 19% más bajas de lo que fueron.
 */
describe('el neto que manda el servidor', () => {
  it('manda sobre la tasa que el producto tiene hoy', () => {
    // Se vendieron $10.000 EXENTOS (así salió la boleta) y hoy la ficha del
    // producto está en 19%. Derivar la tasa del catálogo diría neto $8.403.
    expect(comoReportes({ vendido: 10000, neto: 10000, costo: 6000 }, '19')).toBe(4000)
  })

  it('y también cuando el producto pasó de gravado a exento', () => {
    // Al revés: la venta salió gravada, la ficha de hoy dice exenta.
    expect(comoReportes({ vendido: 2205, neto: 1853, costo: 1235 }, '0')).toBe(618)
  })

  it('mientras el servidor no lo mande, se deriva de la tasa de hoy', () => {
    // Es lo que hay hasta que despliegue `sum(NETO_DE_LINEA)` en el backend, y
    // la pantalla lo dice en la nota al pie en vez de callarlo.
    expect(comoReportes({ vendido: 2205, costo: 1235 }, '19')).toBe(618)
    expect(comoReportes({ vendido: 2205, neto: null, costo: 1235 }, '19')).toBe(618)
  })

  it('sin costo sigue sin haber margen, aunque el neto venga del servidor', () => {
    expect(comoReportes({ vendido: 10000, neto: 8403, costo: null }, '19')).toBeNull()
  })
})

/**
 * PRECIO DEL DÍA: NO PINTAR UN NÚMERO QUE DESPUÉS SALTA SOLO.
 *
 * La planilla de precios no trae la tasa, así que el catálogo se pide aparte.
 * Mientras ese pedido está en vuelo no se sabe quién es exento, y calcular a
 * todos como gravados mostraba el margen de un exento un 19% más bajo del real
 * hasta que llegaba la respuesta y el número cambiaba sin avisar.
 */
describe('la tasa cuando hay que ir a buscarla al catálogo', () => {
  const CATALOGO = [
    { id: 'detergente', tasaIva: '19' },
    { id: 'pan', tasaIva: '0' },
  ]

  it('mientras el catálogo no llega, no se sabe: null, y la celda queda con el guion', () => {
    const tasaDe = tasaSegunElCatalogo(null)
    expect(tasaDe('pan')).toBeNull()
  })

  it('cuando llega, cada uno lleva la suya', () => {
    const tasaDe = tasaSegunElCatalogo(CATALOGO)
    expect(tasaDe('detergente')).toBe('19')
    expect(tasaDe('pan')).toBe('0')
  })

  it('el que no está en el catálogo va gravado, que es casi toda la góndola', () => {
    expect(tasaSegunElCatalogo(CATALOGO)('recien-creado')).toBe('19')
  })

  it('si el catálogo falló no se espera para siempre: gravado, y la pantalla lo dice', () => {
    // A las seis de la mañana la pantalla tiene que servir igual. Lo que no
    // puede es callarlo: la nota al pie avisa que se les descuenta a todos.
    const tasaDe = tasaSegunElCatalogo(null, true)
    expect(tasaDe('pan')).toBe('19')
  })
})

/**
 * QUE LAS DOS PANTALLAS ORDENEN IGUAL.
 *
 * "Qué deja cada plato" se muestra en La carta y en Recetas, y ahora con el
 * mismo componente. El orden es parte de lo que se muestra: arriba va lo que
 * hay que mirar, que es lo que MENOS deja. Si cada pantalla ordenara a su
 * manera, el mismo dato contestaría distinto según por dónde se entró.
 */
const plato = (nombre: string, deja: number | null): PlatoQueDeja => ({
  id: nombre,
  nombre,
  costo: deja === null ? null : 1000,
  precio: 3000,
  deja,
  margenPct: null,
  insumosSinCosto: deja === null ? 2 : 0,
})

describe('el orden de qué deja cada plato', () => {
  it('del que menos deja al que más', () => {
    const orden = ordenarPorLoQueDeja([
      plato('Lomo', 3000),
      plato('Empanada', 200),
      plato('Pizza', 1500),
    ]).map((p) => p.nombre)
    expect(orden).toEqual(['Empanada', 'Pizza', 'Lomo'])
  })

  it('los que todavía no se pueden costear van al final', () => {
    // `null` no es "deja cero": es "no lo sé". Arriba pondría justo a los que no
    // tienen nada que decir, y taparía al plato que de verdad está perdiendo.
    const orden = ordenarPorLoQueDeja([
      plato('Sin costo', null),
      plato('Pizza', 1500),
      plato('Empanada', 200),
    ]).map((p) => p.nombre)
    expect(orden).toEqual(['Empanada', 'Pizza', 'Sin costo'])
  })

  it('el que pierde plata queda arriba de todo', () => {
    const orden = ordenarPorLoQueDeja([
      plato('Pizza', 1500),
      plato('Menú del día', -800),
    ]).map((p) => p.nombre)
    expect(orden[0]).toBe('Menú del día')
  })

  it('entre los que no se pueden costear, por nombre', () => {
    // Para que la lista no se reordene sola de una carga a la otra.
    const orden = ordenarPorLoQueDeja([
      plato('Zapallo relleno', null),
      plato('Ají de gallina', null),
    ]).map((p) => p.nombre)
    expect(orden).toEqual(['Ají de gallina', 'Zapallo relleno'])
  })

  it('no toca la lista que le pasaron', () => {
    // La lista viene de un `useMemo` de la pantalla: ordenarla en el lugar
    // cambiaría datos que otro render ya está mostrando.
    const original = [plato('Lomo', 3000), plato('Empanada', 200)]
    ordenarPorLoQueDeja(original)
    expect(original.map((p) => p.nombre)).toEqual(['Lomo', 'Empanada'])
  })
})
