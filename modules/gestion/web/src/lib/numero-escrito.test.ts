import { describe, expect, it } from 'vitest'
import {
  cantidadParaEscribir,
  leerCantidad,
  leerPesos,
  pesosMientrasSeEscriben,
  pesosParaEscribir,
  teclearCantidad,
  teclearPesos,
  type Tecleado,
} from './numero-escrito'

/** Escribe tecla por tecla, como en el mostrador: cada tecla cae sobre lo que quedó a la vista. */
function tecleando(teclas: string, teclear: (escrito: string) => Tecleado): Tecleado {
  let campo: Tecleado = { texto: '', valor: '' }
  for (const tecla of teclas) campo = teclear(campo.texto + tecla)
  return campo
}

describe('una cantidad escrita a mano', () => {
  it('con coma es decimal: medio kilo de pan es 0,5 y no 5 ni 105', () => {
    expect(leerCantidad('0,5')).toBe(0.5)
    expect(leerCantidad('3,5')).toBe(3.5)
    expect(leerCantidad('1,75')).toBe(1.75)
  })

  it('con punto también, que es como lo pone la balanza y el teclado del celular', () => {
    expect(leerCantidad('0.5')).toBe(0.5)
    expect(leerCantidad('1.5')).toBe(1.5)
  })

  it('con punto de miles y coma decimal, como se escribe en Chile', () => {
    expect(leerCantidad('1.250,5')).toBe(1250.5)
    expect(leerCantidad('12.500.000')).toBe(12500000)
    expect(leerCantidad('1,250.5')).toBe(1250.5)
  })

  it('lo que se cuenta de a uno: "1.500" son mil quinientas', () => {
    expect(leerCantidad('1.500', { porUnidad: true })).toBe(1500)
    // Lo que se pesa, en cambio, es kilo y medio.
    expect(leerCantidad('1.500')).toBe(1.5)
    // La coma sigue siendo decimal, y lo que no tiene tres cifras detrás no son miles.
    expect(leerCantidad('1,5', { porUnidad: true })).toBe(1.5)
    expect(leerCantidad('1.5', { porUnidad: true })).toBe(1.5)
    expect(leerCantidad('0.500', { porUnidad: true })).toBe(0.5)
  })

  it('vacío es "todavía no se escribió", y cero es cero', () => {
    expect(leerCantidad('')).toBeNull()
    expect(leerCantidad('   ')).toBeNull()
    expect(leerCantidad('0')).toBe(0)
  })

  it('negativos no: lo que baja el stock tiene su propio botón', () => {
    expect(leerCantidad('-2')).toBeNull()
    expect(leerCantidad('-0,5')).toBeNull()
  })

  it('lo que no se entiende no se adivina', () => {
    expect(leerCantidad('1,2,3')).toBeNull()
    expect(leerCantidad('1.2.3')).toBeNull()
    expect(leerCantidad(',')).toBeNull()
    expect(leerCantidad('.')).toBeNull()
    expect(leerCantidad('dos')).toBeNull()
  })

  it('a medio escribir se lee lo que ya hay', () => {
    expect(leerCantidad('5,')).toBe(5)
    expect(leerCantidad(',5')).toBe(0.5)
  })

  it('se deja escrita con coma y se vuelve a leer igual', () => {
    expect(cantidadParaEscribir(0.5)).toBe('0,5')
    expect(cantidadParaEscribir('0.5')).toBe('0,5')
    expect(cantidadParaEscribir('1250.5')).toBe('1250,5')
    expect(cantidadParaEscribir('3')).toBe('3')
    expect(cantidadParaEscribir(0.1234)).toBe('0,123')
    expect(cantidadParaEscribir('')).toBe('')
    for (const n of [0.5, 1.75, 1250.5, 3, 0.125, 1500]) {
      expect(leerCantidad(cantidadParaEscribir(n))).toBe(n)
      expect(leerCantidad(cantidadParaEscribir(n), { porUnidad: true })).toBe(n)
    }
  })

  it('tecla por tecla, "0,5" entrega medio kilo', () => {
    expect(tecleando('0,5', (t) => teclearCantidad(t))).toEqual({ texto: '0,5', valor: '0.5' })
    expect(tecleando('3,5', (t) => teclearCantidad(t))).toEqual({ texto: '3,5', valor: '3.5' })
    // Letras y espacios no entran al campo.
    expect(teclearCantidad('1 kg')).toEqual({ texto: '1', valor: '1' })
  })
})

describe('la plata escrita a mano', () => {
  it('el punto son los miles: "1.500" son mil quinientos y no $2', () => {
    expect(leerPesos('1.500')).toBe(1500)
    expect(leerPesos('2.000')).toBe(2000)
    expect(leerPesos('1.000.000')).toBe(1000000)
    expect(leerPesos('$ 1.500')).toBe(1500)
    expect(leerPesos('1500')).toBe(1500)
  })

  it('los miles escritos con coma también son miles', () => {
    expect(leerPesos('1,500')).toBe(1500)
  })

  it('los centavos de una factura se redondean al peso', () => {
    expect(leerPesos('1.500,00')).toBe(1500)
    expect(leerPesos('1.250,5')).toBe(1251)
    expect(leerPesos('1.234,56')).toBe(1235)
    expect(leerPesos('1.234,4')).toBe(1234)
  })

  it('el neto con TRES o más decimales sigue siendo pesos, no un millón', () => {
    // El proveedor cotiza el kilo con tres decimales. Leído como miles, un neto
    // de $1.235 entraba como $1.234.567 y el costo del producto quedaba mil
    // veces más caro.
    expect(leerPesos('1234,567')).toBe(1235)
    expect(leerPesos('1.234,567')).toBe(1235)
    expect(leerPesos('1234,5678')).toBe(1235)
    // Y lo que vale menos de un peso vale cero, no cuatrocientos diecisiete.
    expect(leerPesos('0,417')).toBe(0)
  })

  it('tecla por tecla, el neto con tres decimales no se convierte en millones', () => {
    expect(tecleando('1234,567', teclearPesos)).toEqual({ texto: '1.234,567', valor: '1235' })
    expect(tecleando('1.234,56', teclearPesos)).toEqual({ texto: '1.234,56', valor: '1235' })
  })

  it('tecla por tecla, los miles al modo inglés siguen siendo miles', () => {
    expect(tecleando('1,500', teclearPesos)).toEqual({ texto: '1.500', valor: '1500' })
    expect(tecleando('12,500', teclearPesos)).toEqual({ texto: '12.500', valor: '12500' })
    expect(leerPesos('1,234,568')).toBe(1234568)
  })

  it('vacío, negativo o con letras no es un monto', () => {
    expect(leerPesos('')).toBeNull()
    expect(leerPesos('-1.000')).toBeNull()
    expect(leerPesos('mil')).toBeNull()
    expect(leerPesos(',')).toBeNull()
    expect(leerPesos('0')).toBe(0)
  })

  it('mientras se escribe se ven los puntos, y la coma no se borra', () => {
    expect(pesosMientrasSeEscriben('1500')).toBe('1.500')
    expect(pesosMientrasSeEscriben('1500,')).toBe('1.500,')
    expect(pesosMientrasSeEscriben('1.500,5')).toBe('1.500,5')
    expect(pesosMientrasSeEscriben('1,500')).toBe('1.500')
    expect(pesosMientrasSeEscriben('$ 20000')).toBe('20.000')
  })

  it('tecla por tecla, con los puntos puestos a mano, llega el monto entero', () => {
    expect(tecleando('1.500', teclearPesos)).toEqual({ texto: '1.500', valor: '1500' })
    expect(tecleando('2.000', teclearPesos)).toEqual({ texto: '2.000', valor: '2000' })
  })

  it('tecla por tecla, la coma de los centavos no multiplica el monto por diez', () => {
    // Antes la coma se borraba al tipearla y el 5 se pegaba: $15.005.
    expect(tecleando('1500,5', teclearPesos)).toEqual({ texto: '1.500,5', valor: '1501' })
    expect(tecleando('1.234,56', teclearPesos)).toEqual({ texto: '1.234,56', valor: '1235' })
  })

  it('se deja escrita con los puntos, y un costo con decimales se ve redondeado', () => {
    expect(pesosParaEscribir('1500')).toBe('1.500')
    expect(pesosParaEscribir('1234.56')).toBe('1.235')
    expect(pesosParaEscribir(20000)).toBe('20.000')
    expect(pesosParaEscribir('')).toBe('')
  })
})
