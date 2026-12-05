import { describe, expect, it } from 'vitest'
import {
  agregarPesado,
  agregarPresentacion,
  agregarProducto,
  apartar,
  CLAVE_DE_LA_CUENTA,
  CLAVE_DE_LAS_EN_ESPERA,
  cambiarCantidad,
  cantidadEnPalabras,
  conPromociones,
  descuentoPorPorcentaje,
  precioEnPantalla,
  unidadEnPantalla,
  guardarCuenta,
  leerCuenta,
  ponerDescuento,
  quitar,
  resumenDeLaCuenta,
  retomar,
  type Renglon,
} from './carrito'
import { CUENTA_DE_LA_CAJA_INSTALADA, EN_ESPERA_DE_LA_CAJA_INSTALADA } from '../../lib/al-cerrar-sesion'

const leche = { id: 'leche', nombre: 'Leche entera 1 L', categoria: 'Lácteos', precio: 1290, tasaIva: '19' as const, unidad: 'un' }
const platano = { id: 'platano', nombre: 'Plátano a granel', categoria: 'Frutas', precio: 1990, tasaIva: '19' as const, unidad: 'kg' }
const cerveza = { id: 'cerveza', nombre: 'Cristal lata', categoria: 'Bebidas', precio: 1000, tasaIva: '19' as const, unidad: 'un' }
const six = { id: 'six', nombre: 'Six-pack', equivalencia: 6, precioDeVenta: 5990 }
const precioFijo = (p: { precio: number }) => () => p.precio
let n = 0
const idNuevo = () => String((n += 1))

function almacen() {
  const datos = new Map<string, string>()
  return {
    datos,
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => void datos.set(k, v),
    removeItem: (k: string) => void datos.delete(k),
  }
}

describe('la cuenta de la caja instalada', () => {
  it('pasar dos veces la misma leche es un renglón de 2', () => {
    const uno = agregarProducto([], leche, 1, precioFijo(leche), idNuevo)
    const dos = agregarProducto(uno.cuenta, leche, 1, precioFijo(leche), idNuevo)
    expect(dos.cuenta).toHaveLength(1)
    expect(dos.cuenta[0]).toMatchObject({ cantidad: 2, categoria: 'Lácteos' })
    expect(dos.id).toBe('leche')
  })

  it('LO QUE SE PESA NO SE JUNTA: dos bolsas de plátanos son dos renglones', () => {
    const uno = agregarProducto([], platano, 0.842, precioFijo(platano), idNuevo)
    const dos = agregarProducto(uno.cuenta, platano, 0.5, precioFijo(platano), idNuevo)
    expect(dos.cuenta).toHaveLength(2)
    expect(dos.cuenta[0].id).not.toBe(dos.cuenta[1].id)
  })

  it('la lista mayorista: al sumar, el precio es el de la cantidad nueva', () => {
    const mayorista = (c: number) => (c >= 10 ? 1100 : 1290)
    const nueve = agregarProducto([], leche, 9, mayorista, idNuevo)
    const diez = agregarProducto(nueve.cuenta, leche, 1, mayorista, idNuevo)
    expect(diez.cuenta[0]).toMatchObject({ cantidad: 10, precio: 1100 })
  })

  it('la etiqueta de la balanza con peso: esos kilos al precio por kilo', () => {
    const { cuenta } = agregarPesado([], platano, { codigoProducto: '01234', peso: 0.842, precio: null }, idNuevo)
    expect(cuenta[0]).toMatchObject({ cantidad: 0.842, precio: 1990, unidad: 'kg' })
    expect(resumenDeLaCuenta(cuenta).total).toBe(1676)
  })

  it('el six-pack entra en latas y cobra exacto el precio del six-pack', () => {
    const { cuenta } = agregarPresentacion([], cerveza, six, 1, idNuevo)
    expect(cuenta[0]).toMatchObject({ cantidad: 6, descripcion: 'Cristal lata (Six-pack)' })
    expect(resumenDeLaCuenta(cuenta).total).toBe(5990)
  })

  it('el + de un six-pack suma otro six-pack, con el nombre bien dicho', () => {
    const { cuenta, id } = agregarPresentacion([], cerveza, six, 1, idNuevo)
    const mas = cambiarCantidad(cuenta, id, 1, () => null)
    expect(mas[0]).toMatchObject({ cantidad: 12, descripcion: 'Cristal lata (2 Six-pack)' })
    expect(resumenDeLaCuenta(mas).total).toBe(11980)
  })

  it('el − no baja de uno ni toca lo pesado', () => {
    const { cuenta } = agregarProducto([], leche, 1, precioFijo(leche), idNuevo)
    expect(cambiarCantidad(cuenta, 'leche', -1, () => 1290)[0].cantidad).toBe(1)
    const pesado = agregarProducto([], platano, 0.842, precioFijo(platano), idNuevo)
    expect(cambiarCantidad(pesado.cuenta, pesado.id, 1, () => 1990)[0].cantidad).toBe(0.842)
  })

  it('con menos unidades la rebaja no queda más grande que el renglón', () => {
    const { cuenta } = agregarProducto([], leche, 2, precioFijo(leche), idNuevo)
    const rebajado = ponerDescuento(cuenta, 'leche', 2000)
    expect(cambiarCantidad(rebajado, 'leche', -1, () => 1290)[0].descuento).toBe(1290)
  })

  it('la rebaja nunca es negativa ni pasa lo que vale el renglón', () => {
    const { cuenta } = agregarProducto([], leche, 1, precioFijo(leche), idNuevo)
    expect(ponerDescuento(cuenta, 'leche', -50)[0].descuento).toBe(0)
    expect(ponerDescuento(cuenta, 'leche', 99999)[0].descuento).toBe(1290)
    expect(descuentoPorPorcentaje({ precio: 4190, cantidad: 1 }, 10)).toBe(419)
  })

  it('quitar saca solo ese renglón', () => {
    const uno = agregarProducto([], leche, 1, precioFijo(leche), idNuevo)
    const dos = agregarProducto(uno.cuenta, cerveza, 1, precioFijo(cerveza), idNuevo)
    expect(quitar(dos.cuenta, 'leche').map((r) => r.id)).toEqual(['cerveza'])
  })

  it('la promo se ve y se suma, pero no se escribe en la rebaja a mano', () => {
    const { cuenta } = agregarProducto([], leche, 2, precioFijo(leche), idNuevo)
    const vista = conPromociones(cuenta, [{ lineaId: 'leche', descuento: 300, nombre: '2x' }])
    expect(vista[0].descuento).toBe(300)
    expect(cuenta[0].descuento).toBe(0)
    expect(resumenDeLaCuenta(vista)).toEqual({ total: 2280, lineas: 1, descuentos: 300 })
  })

  it('la cantidad se lee como en la caja: "0,842 kg" o "2"', () => {
    expect(cantidadEnPalabras({ cantidad: 0.842, unidad: 'kg' })).toBe('0,842 kg')
    expect(cantidadEnPalabras({ cantidad: 2, unidad: 'un' })).toBe('2')
  })

  it('LA UNIDAD SE LEE EN MINÚSCULA aunque el catálogo diga "KG", y al servidor va la del catálogo', () => {
    expect(cantidadEnPalabras({ cantidad: 0.842, unidad: 'KG' })).toBe('0,842 kg')
    expect(precioEnPantalla('$1.990', 'KG')).toBe('$1.990/kg')
    expect(precioEnPantalla('$1.290', 'un')).toBe('$1.290')
    expect(unidadEnPantalla(' Lt ')).toBe('lt')
    const { cuenta } = agregarProducto([], { ...platano, unidad: 'KG' }, 0.842, precioFijo(platano), idNuevo)
    expect(cuenta[0].unidad).toBe('KG')
  })
})

describe('la cuenta guardada', () => {
  const cuenta: Renglon[] = agregarProducto([], leche, 1, precioFijo(leche), idNuevo).cuenta

  it('sobrevive a un F5, pero no pasa a otro negocio ni dura más de doce horas', () => {
    const a = almacen()
    guardarCuenta('aromos', cuenta, a, 1_000)
    expect(leerCuenta('aromos', a, 2_000)).toEqual(cuenta)
    expect(leerCuenta('otro', a, 2_000)).toEqual([])
    expect(leerCuenta('aromos', a, 1_000 + 13 * 3_600_000)).toEqual([])
  })

  it('la cuenta vacía borra lo guardado', () => {
    const a = almacen()
    guardarCuenta('aromos', cuenta, a, 1_000)
    guardarCuenta('aromos', [], a, 1_000)
    expect(a.datos.size).toBe(0)
  })

  it('se guarda con la clave que el cierre de sesión borra', () => {
    expect(CLAVE_DE_LA_CUENTA).toBe(CUENTA_DE_LA_CAJA_INSTALADA)
    expect(CLAVE_DE_LAS_EN_ESPERA).toBe(EN_ESPERA_DE_LA_CAJA_INSTALADA)
  })
})

describe('en espera', () => {
  const de = (id: string) => agregarProducto([], { ...leche, id }, 1, precioFijo(leche), idNuevo).cuenta

  it('apartar guarda la cuenta; una vacía no se aparta', () => {
    expect(apartar([], de('a'), 'e1', 5)).toHaveLength(1)
    expect(apartar([], [], 'e1', 5)).toHaveLength(0)
  })

  it('RETOMAR NUNCA BOTA RENGLONES: la que estaba a medio armar queda en espera', () => {
    const espera = apartar([], de('a'), 'e1', 5)
    const r = retomar(espera, 'e1', de('b'), 'e2', 6)
    expect(r.cuenta.map((x) => x.id)).toEqual(['a'])
    expect(r.enEspera.map((c) => c.renglones[0].id)).toEqual(['b'])
  })
})
