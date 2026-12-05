import { describe, expect, it } from 'vitest'
import { clp } from '../../lib/format'
import {
  declaradosDelCierre,
  fraseDelCierre,
  montoTecleado,
  puedeCerrarElTurno,
  puedeSeguirDeLasMaquinas,
  resultadoDelCierre,
  teclaDelTecladoFisico,
  teclear,
  textoDeLaDiferencia,
  vistaPreviaDelCierre,
} from './cierre'

describe('el teclado del cierre', () => {
  it('"212" y "000" son doscientos doce mil', () => {
    expect(teclear(teclear('', '2'), '1')).toBe('21')
    expect(teclear('212', '000')).toBe('212000')
  })

  it('sin ceros adelante, y borrar saca el último dígito', () => {
    expect(teclear('', '0')).toBe('0')
    expect(teclear('0', '5')).toBe('5')
    expect(teclear('', '000')).toBe('0')
    expect(teclear('2123', 'borrar')).toBe('212')
    expect(teclear('', 'borrar')).toBe('')
  })

  it('un dedo apoyado no pasa de diez dígitos', () => {
    expect(teclear('1234567890', '1')).toBe('1234567890')
  })

  it('el teclado físico escribe lo mismo; otras teclas no', () => {
    expect(teclaDelTecladoFisico('7')).toBe('7')
    expect(teclaDelTecladoFisico('Backspace')).toBe('borrar')
    expect(teclaDelTecladoFisico('a')).toBeNull()
  })

  it('vacío es "no lo escribió", que no es lo mismo que $0', () => {
    expect(montoTecleado('')).toBeNull()
    expect(montoTecleado('0')).toBe(0)
  })
})

describe('lo que se declara', () => {
  it('las máquinas se suman como tarjeta; lo no escrito queda sin anotar', () => {
    expect(declaradosDelCierre({ maquinas: [437000, 64870], transferencia: 64990 })).toEqual([
      { medio: 'tarjeta', monto: 501870 },
      { medio: 'transferencia', monto: 64990 },
    ])
    expect(declaradosDelCierre({ maquinas: [null], transferencia: null })).toEqual([])
    expect(declaradosDelCierre({ maquinas: [0, null], transferencia: null })).toEqual([{ medio: 'tarjeta', monto: 0 }])
  })

  it('con ventas de tarjeta hay que anotar la máquina (aunque sea 0) para seguir', () => {
    expect(puedeSeguirDeLasMaquinas({ huboTarjeta: true, maquinas: [null] })).toBe(false)
    expect(puedeSeguirDeLasMaquinas({ huboTarjeta: true, maquinas: [0] })).toBe(true)
    expect(puedeSeguirDeLasMaquinas({ huboTarjeta: false, maquinas: [null] })).toBe(true)
  })
})

describe('cómo quedó', () => {
  it('la frase del efectivo', () => {
    expect(fraseDelCierre(-150, clp)).toBe('Faltan $150 en el efectivo')
    expect(fraseDelCierre(200, clp)).toBe('Sobran $200 en el efectivo')
    expect(fraseDelCierre(0, clp)).toBe('El efectivo cuadra')
  })

  it('cada fila dice "cuadra", la diferencia con signo, o "sin anotar"', () => {
    expect(textoDeLaDiferencia(0, clp)).toBe('cuadra')
    expect(textoDeLaDiferencia(-150, clp)).toBe('-$150')
    expect(textoDeLaDiferencia(150, clp)).toBe('+$150')
    expect(textoDeLaDiferencia(null, clp)).toBe('sin anotar')
  })

  it('la vista previa compara lo contado con lo esperado, medio por medio', () => {
    const r = vistaPreviaDelCierre({
      enCajon: 212450,
      contado: 212300,
      lineas: [
        { medio: 'efectivo', esperado: 212450 },
        { medio: 'tarjeta', esperado: 501870 },
        { medio: 'transferencia', esperado: 64990 },
        { medio: 'cheque', esperado: 0 },
      ],
      declarados: [
        { medio: 'tarjeta', monto: 501870 },
        { medio: 'transferencia', monto: 64990 },
      ],
    })
    expect(r.diferenciaEfectivo).toBe(-150)
    expect(r.filas.map((f) => [f.medio, f.diferencia])).toEqual([
      ['efectivo', -150],
      ['tarjeta', 0],
      ['transferencia', 0],
    ])
  })

  it('con lo que grabó el servidor: el cajón manda, y lo no anotado queda sin anotar', () => {
    const r = resultadoDelCierre({
      descuadre: -150,
      lineas: [
        { medio: 'efectivo', esperado: 212450, declarado: 212300, descuadre: -150 },
        { medio: 'tarjeta', esperado: 501870, declarado: null, descuadre: null },
        { medio: 'transferencia', esperado: 0, declarado: null, descuadre: null },
      ],
    })
    expect(r.filas).toEqual([
      { medio: 'efectivo', nombre: 'Efectivo', diferencia: -150 },
      { medio: 'tarjeta', nombre: 'Máquinas de tarjetas', diferencia: null },
    ])
  })
})

// Hallazgo K de la revisión del 30-11: la caja web no cerraba con ventas del
// turno sin cobro, y la instalada sí.
describe('cerrar el turno en la caja instalada', () => {
  const sinFreno = { frena: false }

  it('con ventas de este turno sin cobro no se cierra, como en la caja web', () => {
    expect(puedeCerrarElTurno({ cerrando: false, faltaParaCerrar: null, freno: { frena: true } })).toBe(false)
  })

  it('sin ventas sin cobro, con internet y la cola vacía, se cierra', () => {
    expect(puedeCerrarElTurno({ cerrando: false, faltaParaCerrar: null, freno: sinFreno })).toBe(true)
  })

  it('sin internet o con ventas por subir sigue sin cerrar, y tampoco dos veces', () => {
    expect(puedeCerrarElTurno({ cerrando: false, faltaParaCerrar: 'Sin internet', freno: sinFreno })).toBe(false)
    expect(puedeCerrarElTurno({ cerrando: true, faltaParaCerrar: null, freno: sinFreno })).toBe(false)
  })
})
