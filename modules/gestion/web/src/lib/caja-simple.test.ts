import { describe, expect, it } from 'vitest'
import {
  avisosAntesDeCerrar,
  comoSeAnula,
  conceptoDelMovimiento,
  preguntaAntesDeCerrar,
  sinCodigoInterno,
  declaradosDelCierre,
  desdeCuando,
  lecturaDelConteo,
  mensajeDelCierre,
  montoDelMovimiento,
  montoEscrito,
  montoSugeridoAlAbrir,
  movimientosDelTurno,
  ventasDelTurno,
} from './caja-simple'

const LUNES_14 = new Date(2026, 8, 14, 18, 30)

describe('desde cuándo está abierta la caja', () => {
  it('hoy, ayer, o el día con su nombre', () => {
    expect(desdeCuando(new Date(2026, 8, 14, 9, 15).toISOString(), LUNES_14).texto).toBe('hoy a las 09:15')
    expect(desdeCuando(new Date(2026, 8, 13, 17, 10).toISOString(), LUNES_14).texto).toBe('ayer a las 17:10')
    expect(desdeCuando(new Date(2026, 8, 12, 17, 10).toISOString(), LUNES_14).texto).toBe('el sábado 12-09 a las 17:10')
  })

  it('avisa que se olvidó de cerrar por las horas, no por el cambio de fecha', () => {
    // Don Claudio: abierta desde el sábado. Sí.
    expect(desdeCuando(new Date(2026, 8, 12, 17, 10).toISOString(), LUNES_14).seOlvidoDeCerrar).toBe(true)
    // El bar que abrió a las 18:00 y son las 00:05: un turno normal que cruzó la medianoche. No.
    expect(desdeCuando(new Date(2026, 8, 13, 18, 0).toISOString(), new Date(2026, 8, 14, 0, 5)).seOlvidoDeCerrar).toBe(false)
    // Abierta ayer a las 09:00 y son las 08:00: se olvidó. Sí.
    expect(desdeCuando(new Date(2026, 8, 13, 9, 0).toISOString(), new Date(2026, 8, 14, 8, 0)).seOlvidoDeCerrar).toBe(true)
  })
})

describe('lo vendido en el turno', () => {
  const desde = new Date(2026, 8, 14, 9, 0).toISOString()
  const porMedio = [
    // El "esperado" en efectivo del arqueo es lo del cajón, no lo vendido: no se usa.
    { medio: 'efectivo', esperado: 68350 },
    { medio: 'debito', esperado: 12000 },
    { medio: 'credito', esperado: 5000 },
    { medio: 'transferencia', esperado: 3000 },
  ]

  it('débito y crédito van juntos, como en el cierre de la máquina', () => {
    expect(ventasDelTurno({ porMedio, movimientos: [], desde })).toEqual({ efectivo: 0, maquina: 17000, transferencia: 3000 })
  })

  it('las ventas en efectivo son los cobros en efectivo del turno, no la plata con que se abrió', () => {
    const movimientos = [
      { concepto: 'Ajuste al abrir la caja: había más plata que la anotada', medioPago: 'efectivo', delta: 20000, fecha: new Date(2026, 8, 14, 9, 0).toISOString() },
      { concepto: 'Cobro a9646636', medioPago: 'efectivo', delta: 2450, fecha: new Date(2026, 8, 14, 10, 0).toISOString() },
      { concepto: 'Cobro 31694d95', medioPago: 'debito', delta: 13800, fecha: new Date(2026, 8, 14, 10, 5).toISOString() },
      { concepto: 'Puse plata: sencillo del banco', medioPago: 'efectivo', delta: 5000, fecha: new Date(2026, 8, 14, 11, 0).toISOString() },
      { concepto: 'Cobro 13b7414c', medioPago: 'efectivo', delta: 1600, fecha: new Date(2026, 8, 14, 12, 0).toISOString() },
      // De antes de abrir: no es de este turno.
      { concepto: 'Cobro 62160fdc', medioPago: 'efectivo', delta: 500, fecha: new Date(2026, 8, 13, 21, 0).toISOString() },
    ]
    expect(ventasDelTurno({ porMedio, movimientos, desde }).efectivo).toBe(4050)
  })

  it('una venta en efectivo anulada deja de contar; la anulación de una con débito no toca el efectivo', () => {
    const movimientos = [
      { concepto: 'Cobro aaa', medioPago: 'efectivo', delta: 2450, fecha: new Date(2026, 8, 14, 10, 0).toISOString() },
      { concepto: 'Anulación cobro aaa', medioPago: null, delta: -2450, fecha: new Date(2026, 8, 14, 10, 30).toISOString() },
      { concepto: 'Cobro bbb', medioPago: 'debito', delta: 5000, fecha: new Date(2026, 8, 14, 11, 0).toISOString() },
      { concepto: 'Anulación cobro bbb', medioPago: null, delta: -5000, fecha: new Date(2026, 8, 14, 11, 30).toISOString() },
      { concepto: 'Cobro ccc', medioPago: 'efectivo', delta: 1000, fecha: new Date(2026, 8, 14, 12, 0).toISOString() },
    ]
    expect(ventasDelTurno({ porMedio: [], movimientos, desde }).efectivo).toBe(1000)
  })
})

describe('el conteo contra lo que debería haber', () => {
  it('cuadró, faltó o sobró; sin contar, no dice nada', () => {
    expect(lecturaDelConteo(79750, 79750)).toEqual({ texto: 'Cuadró', tono: 'ok' })
    expect(lecturaDelConteo(79750, 75000)).toEqual({ texto: 'Faltó $4.750', tono: 'alerta' })
    expect(lecturaDelConteo(79750, 80000)).toEqual({ texto: 'Sobró $250', tono: 'alerta' })
    expect(lecturaDelConteo(79750, null)).toEqual({ texto: '', tono: 'neutro' })
  })

  it('un monto se escribe como sea', () => {
    expect(montoEscrito('$12.500')).toBe(12500)
    expect(montoEscrito('12 500')).toBe(12500)
    expect(montoEscrito('')).toBeNull()
    expect(montoEscrito('0')).toBe(0)
  })
})

describe('los movimientos del turno', () => {
  it('los de desde que se abrió, aunque sean de ayer, del más nuevo al más viejo', () => {
    const movs = [
      { id: 'antes', fecha: new Date(2026, 8, 13, 17, 0).toISOString() },
      { id: 'noche', fecha: new Date(2026, 8, 13, 23, 50).toISOString() },
      { id: 'madrugada', fecha: new Date(2026, 8, 14, 0, 20).toISOString() },
    ]
    expect(movimientosDelTurno(movs, new Date(2026, 8, 13, 18, 0).toISOString()).map((m) => m.id)).toEqual(['madrugada', 'noche'])
  })

  it('se leen en palabras', () => {
    expect(conceptoDelMovimiento({ concepto: 'Cobro d5d2679e-0221', medioPago: 'efectivo' })).toBe('Venta en efectivo')
    expect(conceptoDelMovimiento({ concepto: 'Cobro d5d2679e-0221', medioPago: 'debito' })).toBe('Venta con débito')
    expect(conceptoDelMovimiento({ concepto: 'Retiro: pan', medioPago: 'efectivo' })).toBe('Sacó plata: pan')
    expect(conceptoDelMovimiento({ concepto: 'Puse plata: sencillo', medioPago: 'efectivo' })).toBe('Puso plata: sencillo')
    expect(conceptoDelMovimiento({ concepto: 'Puso plata: sencillo', medioPago: 'efectivo' })).toBe('Puso plata: sencillo')
    expect(conceptoDelMovimiento({ concepto: 'Anulación cobro d5d2679e', medioPago: null })).toBe('Venta anulada')
    expect(conceptoDelMovimiento({ concepto: 'Pago compra 91e8', medioPago: null })).toBe('Compra pagada con la caja')
    expect(conceptoDelMovimiento({ concepto: 'Ajuste al abrir la caja', medioPago: 'efectivo' })).toBe('Ajuste al abrir la caja')
  })
})

describe('abrir y cerrar', () => {
  it('propone abrir con lo contado al cerrar, no con el saldo de la cuenta; sin cierre anterior no propone nada', () => {
    expect(montoSugeridoAlAbrir({ resumen: { saldoFinal: 101000 } })).toBe(101000)
    expect(montoSugeridoAlAbrir(null)).toBeNull()
    expect(montoSugeridoAlAbrir({ resumen: null })).toBeNull()
  })

  it('al cerrar dice cómo quedó el cajón y la máquina, sin esconder un faltante de tarjeta', () => {
    const lineas = [
      { medio: 'efectivo', declarado: 79750, descuadre: 0 },
      { medio: 'tarjeta', declarado: 15000, descuadre: -2000 },
    ]
    expect(mensajeDelCierre(lineas, 0)).toEqual({
      texto: 'Caja cerrada: en el cajón cuadró, en la máquina faltó $2.000.',
      todoCuadra: false,
    })
    expect(mensajeDelCierre([{ medio: 'efectivo', declarado: 5000, descuadre: 0 }], 0)).toEqual({
      texto: 'Caja cerrada: en el cajón cuadró.',
      todoCuadra: true,
    })
  })
  it('con la máquina en blanco y ventas con tarjeta NO dice que cuadró', () => {
    const lineas = [
      { medio: 'efectivo', declarado: 30000, descuadre: 0 },
      { medio: 'tarjeta', declarado: null, descuadre: null },
    ]
    expect(mensajeDelCierre(lineas, 0, true)).toEqual({
      texto: 'Caja cerrada: en el cajón cuadró, la máquina de tarjetas quedó sin anotar.',
      todoCuadra: false,
    })
  })

  it('con la máquina anotada en $0 dice cuánto faltó, no que quedó sin anotar', () => {
    const lineas = [
      { medio: 'efectivo', declarado: 30000, descuadre: 0 },
      { medio: 'tarjeta', declarado: 0, descuadre: -45005 },
    ]
    expect(mensajeDelCierre(lineas, 0, true)).toEqual({
      texto: 'Caja cerrada: en el cajón cuadró, en la máquina faltó $45.005.',
      todoCuadra: false,
    })
  })

  it('antes de cerrar pregunta si la máquina quedó en blanco habiendo ventas con tarjeta', () => {
    expect(avisosAntesDeCerrar({ enCajon: 30000, contado: 30000, ventasConTarjeta: 45005, maquina: null })).toEqual([
      'No anotaste el total de la máquina de tarjetas: el cierre queda sin voucher.',
    ])
    expect(avisosAntesDeCerrar({ enCajon: 30000, contado: 29000, ventasConTarjeta: 45005, maquina: 45005 })).toEqual([
      'En el cajón: faltó $1.000.',
    ])
    // Sin ventas con tarjeta, la máquina en blanco es lo normal.
    expect(avisosAntesDeCerrar({ enCajon: 30000, contado: 30000, ventasConTarjeta: 0, maquina: null })).toEqual([])
  })
})

describe('lo que se declara al cerrar', () => {
  it('el cierre de la máquina, si se anotó; sin máquina, nada', () => {
    expect(declaradosDelCierre(17000)).toEqual([{ medio: 'tarjeta', monto: 17000 }])
    expect(declaradosDelCierre(null)).toEqual([])
  })
})

/**
 * A ciegas, con el turno abierto, el servidor manda las ventas del cajón sin
 * monto: sumadas, más lo que se abrió, eran lo que debería haber.
 */
describe('el kardex del cajón a ciegas', () => {
  it('la venta sin monto no se muestra con un $0 inventado', () => {
    expect(montoDelMovimiento(null)).toBe('')
    expect(montoDelMovimiento(-5000)).toBe('−$5.000')
    expect(montoDelMovimiento(12000, true)).toBe('+$12.000')
  })

  it('lo que llega sin monto no se ofrece para anular', () => {
    expect(comoSeAnula({ delta: null, referenciaId: 'retiro:k1' })).toBeNull()
    expect(comoSeAnula({ delta: -2000, referenciaId: 'retiro:k1' })).toBe('retiro')
  })

  it('las ventas sin monto no suman', () => {
    const desde = '2026-10-19T12:00:00.000Z'
    const movimientos = [{ concepto: 'Cobro c1', medioPago: 'efectivo', delta: null, fecha: '2026-10-19T13:00:00.000Z' }]
    expect(ventasDelTurno({ porMedio: [], movimientos, desde }).efectivo).toBe(0)
  })
})

describe('los códigos internos no se muestran en la Caja (#164)', () => {
  it('"Abono de encargo (fa4d7c1f)" se lee "Abono de encargo"', () => {
    expect(conceptoDelMovimiento({ concepto: 'Abono de encargo (fa4d7c1f)', medioPago: 'efectivo' })).toBe('Abono de encargo')
    expect(sinCodigoInterno('Otro abono del encargo (0a1B2c3D)')).toBe('Otro abono del encargo')
  })

  it('lo demás queda tal cual', () => {
    expect(sinCodigoInterno('Retiro: pan (2 bolsas)')).toBe('Retiro: pan (2 bolsas)')
  })
})

describe('la pregunta antes de cerrar va en el cuadro del sistema (#165)', () => {
  it('a ciegas repite lo contado y deja volver a contar como lo seguro', () => {
    const p = preguntaAntesDeCerrar({ aCiegas: true, textoACiegas: 'Vas a cerrar con $36.000. ¿Está bien contado?', avisos: [] })
    expect(p).toMatchObject({ texto: 'Vas a cerrar con $36.000. ¿Está bien contado?', volverEsLoSeguro: true })
  })

  it('si no cuadra, dice qué no cuadra; si cuadra, no pregunta', () => {
    const p = preguntaAntesDeCerrar({ aCiegas: false, textoACiegas: '', avisos: ['En el cajón: faltan $1.000.'] })
    expect(p?.texto).toBe('En el cajón: faltan $1.000. ¿Cerrar la caja igual? Si quieres, vuelve a contar antes.')
    expect(preguntaAntesDeCerrar({ aCiegas: false, textoACiegas: '', avisos: [] })).toBeNull()
  })
})
