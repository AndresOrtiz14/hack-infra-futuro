import { describe, expect, it } from 'vitest'
import {
  armarDeclarados,
  avanzar,
  cuadreDeLinea,
  declarar,
  esElUltimoPaso,
  estadoInicial,
  pasoActual,
  pasosDelCierre,
  puedeAvanzar,
  resumenDeVeredictos,
  veredicto,
  veredictoEnPalabras,
  volver,
  type LineaEsperada,
} from './cierre-por-medio'

/** El día de C2-CA1: $50.000 efectivo, $120.000 tarjeta, $30.000 transferencia. */
const DIA_COMPLETO: LineaEsperada[] = [
  { medio: 'efectivo', esperado: 50000, cantidadDeCobros: 3 },
  { medio: 'tarjeta', esperado: 120000, cantidadDeCobros: 6 },
  { medio: 'transferencia', esperado: 30000, cantidadDeCobros: 2 },
]

const SOLO_EFECTIVO: LineaEsperada[] = [{ medio: 'efectivo', esperado: 15000, cantidadDeCobros: 2 }]

const clp = (n: number) => `$${n}`

describe('el paso a paso del cierre por medio (C2)', () => {
  it('los pasos 2 y 3 solo aparecen si hubo cobros de ese medio: un turno solo de efectivo cierra en una pantalla', () => {
    expect(pasosDelCierre(SOLO_EFECTIVO)).toEqual(['efectivo'])
    expect(pasosDelCierre(DIA_COMPLETO)).toEqual(['efectivo', 'tarjeta', 'transferencia'])
    // Una línea de tarjeta en cero (vino en el arqueo pero sin cobros) tampoco abre paso.
    expect(pasosDelCierre([...SOLO_EFECTIVO, { medio: 'tarjeta', esperado: 0, cantidadDeCobros: 0 }])).toEqual([
      'efectivo',
    ])
    // Y el orden es fijo aunque el arqueo venga desordenado.
    expect(pasosDelCierre([DIA_COMPLETO[2], DIA_COMPLETO[0], DIA_COMPLETO[1]])).toEqual([
      'efectivo',
      'tarjeta',
      'transferencia',
    ])
  })

  it('el efectivo siempre está, aunque no haya entrado nada: el cajón se cuenta igual', () => {
    expect(pasosDelCierre([])).toEqual(['efectivo'])
  })

  it('se avanza y se vuelve sin perder lo declarado', () => {
    let estado = estadoInicial(DIA_COMPLETO)
    expect(pasoActual(estado)).toBe('efectivo')
    estado = avanzar(estado)
    expect(pasoActual(estado)).toBe('tarjeta')
    estado = declarar(estado, 'tarjeta', '115000')
    estado = avanzar(estado)
    expect(pasoActual(estado)).toBe('transferencia')
    expect(esElUltimoPaso(estado)).toBe(true)
    // Vuelve al paso de tarjeta y lo tipeado sigue ahí.
    estado = volver(estado)
    expect(pasoActual(estado)).toBe('tarjeta')
    expect(estado.declarado.tarjeta).toBe('115000')
    // No se pasa de los bordes.
    expect(volver(volver(volver(estado))).indice).toBe(0)
    expect(avanzar(avanzar(avanzar(estado))).indice).toBe(2)
  })

  it('C2-CA2: hasta el último paso NO hay nada que mandar; lo declarado vive solo en el estado', () => {
    let estado = estadoInicial(DIA_COMPLETO)
    estado = avanzar(estado) // paso 2, el cajero cierra el navegador acá
    estado = declarar(estado, 'tarjeta', '115000')
    // El estado es un objeto plano: no dispara nada por sí solo. Lo único que
    // sale al servidor es lo que arma `armarDeclarados`, y solo se llama al
    // confirmar. Acá se verifica que sea una función pura del estado.
    const antes = JSON.stringify(estado)
    const payload = armarDeclarados(estado)
    expect(JSON.stringify(estado)).toBe(antes)
    expect(payload).toEqual([
      { medio: 'tarjeta', monto: 115000 },
      { medio: 'transferencia', monto: 30000 }, // prellenada con lo esperado
    ])
  })

  it('las transferencias vienen prellenadas con lo esperado; la tarjeta vacía', () => {
    const estado = estadoInicial(DIA_COMPLETO)
    expect(estado.declarado.transferencia).toBe('30000')
    expect(estado.declarado.tarjeta).toBeUndefined()
  })

  it('no se avanza sin dato: el efectivo exige contado, la tarjeta un número (aunque sea 0)', () => {
    let estado = estadoInicial(DIA_COMPLETO)
    expect(puedeAvanzar(estado, null)).toBe(false)
    expect(puedeAvanzar(estado, 50000)).toBe(true)
    estado = avanzar(estado)
    expect(puedeAvanzar(estado, 50000)).toBe(false)
    estado = declarar(estado, 'tarjeta', '0')
    expect(puedeAvanzar(estado, 50000)).toBe(true) // se cierra igual: queda marcado sin voucher
    estado = declarar(estado, 'tarjeta', '-5')
    expect(puedeAvanzar(estado, 50000)).toBe(false)
  })

  it('un medio en los pasos que quedó sin número no se manda: "no se declaró" no es "cero"', () => {
    let estado = estadoInicial(DIA_COMPLETO)
    estado = declarar(estado, 'transferencia', '')
    expect(armarDeclarados(estado)).toEqual([])
    estado = declarar(estado, 'tarjeta', '120000')
    expect(armarDeclarados(estado)).toEqual([{ medio: 'tarjeta', monto: 120000 }])
  })

  it('el veredicto: 0 cuadró, negativo faltó, positivo sobró, null sin declarar', () => {
    expect(veredicto(120000, 115000)).toBe(-5000)
    expect(veredicto(120000, 120000)).toBe(0)
    expect(veredicto(120000, 125000)).toBe(5000)
    expect(veredicto(120000, null)).toBeNull()
    expect(veredictoEnPalabras(-5000, clp)).toBe('faltó $5000')
    expect(veredictoEnPalabras(0, clp)).toBe('cuadró')
    expect(veredictoEnPalabras(5000, clp)).toBe('sobró $5000')
    expect(veredictoEnPalabras(null, clp)).toBe('sin declarar')
  })

  it('el resumen antes de confirmar tiene un renglón por medio con su veredicto (C2-CA1)', () => {
    let estado = estadoInicial(DIA_COMPLETO)
    estado = declarar(estado, 'tarjeta', '115000')
    expect(resumenDeVeredictos(estado, DIA_COMPLETO, 50000)).toEqual([
      { medio: 'efectivo', esperado: 50000, declarado: 50000, diferencia: 0 },
      { medio: 'tarjeta', esperado: 120000, declarado: 115000, diferencia: -5000 },
      { medio: 'transferencia', esperado: 30000, declarado: 30000, diferencia: 0 },
    ])
  })
})

describe('una línea del cuadre grabado', () => {
  const pesos = (n: number) => `$${n}`
  it('dice lo del sistema sin veredicto si no se anotó nada, en vez de "sin declarar (sin declarar)"', () => {
    expect(cuadreDeLinea({ esperado: 45005, declarado: null, descuadre: null }, pesos)).toBe('$45005, sin comparar')
  })
  it('con lo anotado, el sistema, lo anotado y el veredicto', () => {
    expect(cuadreDeLinea({ esperado: 45005, declarado: 44005, descuadre: -1000 }, pesos)).toBe('$45005 → $44005 (faltó $1000)')
  })
})
