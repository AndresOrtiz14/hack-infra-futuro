import { describe, expect, it } from 'vitest'
import { alertasDelNegocio, boletasPorDia, enumerar, type DatosParaLasAlertas } from './alertas-del-negocio'

const AHORA = new Date(2026, 10, 4, 10, 30) // miércoles 4 de noviembre, 10:30
const nombres = new Map([
  ['marra', 'Marraqueta'],
  ['omo', 'Detergente Omo'],
  ['leche', 'Leche entera'],
  ['vino', 'Vino tinto'],
])
const base = (extra: Partial<DatosParaLasAlertas> = {}): DatosParaLasAlertas => ({ ahora: AHORA, nombres, ...extra })
const stock = (productoId: string, cantidad: number, stockMinimo: number) => ({ productoId, cantidad, stockMinimo, bajoMinimo: cantidad <= stockMinimo })
const ids = (d: DatosParaLasAlertas) => alertasDelNegocio(d).map((a) => a.id)

describe('las alertas del negocio', () => {
  it('sin datos no inventa nada', () => {
    expect(alertasDelNegocio(base())).toEqual([])
    expect(alertasDelNegocio(base({ stocks: [], porVencer: [], deudores: { deudores: [], totalPorCobrar: 0 } }))).toEqual([])
  })

  it('todo con stock y sobre su mínimo: ninguna alerta', () => {
    expect(alertasDelNegocio(base({ stocks: [stock('marra', 30, 10), stock('omo', 20, 12)] }))).toEqual([])
  })

  it('falta reponer: lo que está bajo su mínimo, con lo que queda, lo más corto primero', () => {
    const [a] = alertasDelNegocio(base({ stocks: [stock('omo', 9, 12), stock('marra', 3, 10), stock('leche', 40, 10)] }))
    expect(a.id).toBe('stock-bajo')
    expect(a.nivel).toBe('atencion')
    expect(a.titulo).toBe('Falta reponer 2 productos')
    expect(a.detalle).toBe('Marraqueta: quedan 3 de un mínimo de 10. Detergente Omo: quedan 9 de un mínimo de 12.')
    expect(a.accion).toEqual({ texto: 'Ver qué reponer', a: '/inventario?ver=para-reponer' })
  })

  it('uno solo bajo el mínimo lleva su nombre en el título', () => {
    expect(alertasDelNegocio(base({ stocks: [stock('marra', 3, 10)] }))[0].titulo).toBe('Falta reponer Marraqueta')
  })

  it('se acabó es urgente, pero solo lo que tiene mínimo: lo que está en cero sin mínimo ya no se trae', () => {
    const alertas = alertasDelNegocio(base({ stocks: [stock('leche', 0, 12), stock('vino', 0, 0)] }))
    expect(alertas.map((a) => a.id)).toEqual(['stock-agotado'])
    expect(alertas[0].nivel).toBe('urgente')
    expect(alertas[0].titulo).toBe('Se acabó Leche entera')
  })

  it('el stock negativo pide recontar', () => {
    const [a] = alertasDelNegocio(base({ stocks: [stock('vino', -2, 0)] }))
    expect(a.id).toBe('stock-negativo')
    expect(a.accion.a).toBe('/inventario?ver=con-faltante')
  })

  it('la caja abierta de otro día es urgente; la de hoy no avisa nada', () => {
    const ayer = { id: 't', cuentaId: 'c', cuentaNombre: 'Caja', fecha: new Date(2026, 10, 3, 21, 37).toISOString(), saldoAlAbrir: 20000 }
    const hoy = { ...ayer, fecha: new Date(2026, 10, 4, 8, 0).toISOString() }
    const [a] = alertasDelNegocio(base({ cajaAbierta: ayer }))
    expect(a.id).toBe('caja-abierta')
    expect(a.nivel).toBe('urgente')
    expect(a.titulo).toBe('La caja quedó abierta desde el martes 3')
    expect(a.detalle).toContain('21:37')
    expect(alertasDelNegocio(base({ cajaAbierta: hoy }))).toEqual([])
  })

  it('con el día que termina a las 3 de la mañana, la caja abierta a las 23:00 sigue siendo de hoy a la 1:00', () => {
    const anoche = { id: 't', cuentaId: 'c', cuentaNombre: 'Caja', fecha: new Date(2026, 10, 3, 23, 0).toISOString(), saldoAlAbrir: 0 }
    const madrugada = new Date(2026, 10, 4, 1, 0)
    expect(alertasDelNegocio({ ahora: madrugada, finDelDia: '03:00', cajaAbierta: anoche })).toEqual([])
    expect(alertasDelNegocio({ ahora: madrugada, finDelDia: '00:00', cajaAbierta: anoche }).map((a) => a.id)).toEqual(['caja-abierta'])
  })

  it('los vencidos son urgentes y lo que vence en tres días avisa; lo que vence en una semana todavía no', () => {
    const lote = (nombre: string, diasRestantes: number) => ({
      id: nombre,
      productoId: nombre,
      nombre,
      cantidad: 5,
      enRiesgo: 5,
      fecha: '',
      diasRestantes,
      unidad: 'unidad',
      costo: null,
    })
    expect(ids(base({ porVencer: [lote('Yogur', -1), lote('Queso', 1), lote('Jamón', 6)] }))).toEqual(['vencidos', 'por-vencer'])
    expect(alertasDelNegocio(base({ porVencer: [lote('Queso', 1)] }))[0].titulo).toBe('Queso vence mañana')
    expect(alertasDelNegocio(base({ porVencer: [lote('Jamón', 6)] }))).toEqual([])
  })

  describe('los folios de boleta', () => {
    const preparacion = (folios: number, certificado: 'vigente' | 'vencido' = 'vigente') => ({
      emisorCompleto: true,
      certificado,
      folios: { '39': folios },
      listoParaEmitir: true,
      faltantes: [],
    })
    // Diez boletas al día durante la última semana.
    const ventas = Array.from({ length: 70 }, (_, i) => ({ tipoDocumento: 'boleta', fecha: new Date(AHORA.getTime() - i * 2.4 * 3600_000).toISOString() }))

    it('sin emitir al SII no se mira nada de folios', () => {
      expect(alertasDelNegocio(base({ emiteConSii: false, preparacion: preparacion(0) }))).toEqual([])
    })

    it('sin folios es urgente', () => {
      expect(alertasDelNegocio(base({ emiteConSii: true, preparacion: preparacion(0) }))[0]).toMatchObject({ id: 'folios-agotados', nivel: 'urgente' })
    })

    it('se avisa según el ritmo de venta: 40 folios a 10 boletas por día alcanzan para 4 días', () => {
      const [a] = alertasDelNegocio(base({ emiteConSii: true, preparacion: preparacion(40), ventas }))
      expect(a.id).toBe('folios-pocos')
      expect(a.titulo).toBe('Te quedan folios de boleta para unos 4 días')
      expect(a.accion.a).toBe('/configuracion?pestana=sii')
    })

    it('con folios para varios días no molesta', () => {
      expect(alertasDelNegocio(base({ emiteConSii: true, preparacion: preparacion(300), ventas }))).toEqual([])
    })

    it('sin ventas para medir, avisa desde los 20', () => {
      expect(ids(base({ emiteConSii: true, preparacion: preparacion(15), ventas: [] }))).toEqual(['folios-pocos'])
      expect(alertasDelNegocio(base({ emiteConSii: true, preparacion: preparacion(25), ventas: [] }))).toEqual([])
    })

    it('el certificado vencido es urgente', () => {
      expect(ids(base({ emiteConSii: true, preparacion: preparacion(300, 'vencido') }))).toEqual(['certificado-vencido'])
    })

    it('el ritmo cuenta solo boletas de los últimos 7 días, sin las anuladas', () => {
      const viejas = [{ tipoDocumento: 'boleta', fecha: new Date(2026, 9, 1).toISOString() }]
      const anuladas = [{ tipoDocumento: 'boleta', fecha: AHORA.toISOString(), estado: 'anulada' }]
      const facturas = [{ tipoDocumento: 'factura', fecha: AHORA.toISOString() }]
      expect(boletasPorDia([...viejas, ...anuladas, ...facturas], AHORA)).toBeNull()
      expect(boletasPorDia([{ tipoDocumento: 'boleta', fecha: AHORA.toISOString() }], AHORA)).toBeCloseTo(1 / 7)
    })
  })

  describe('el fiado', () => {
    const clientes = [
      { id: 'rosa', nombre: 'Rosa Pérez', topeFiado: 30000 },
      { id: 'luis', nombre: 'Luis Contreras', topeFiado: 20000 },
      { id: 'pedro', nombre: 'Pedro Rojas', topeFiado: null },
    ]
    const deudor = (clienteId: string, saldoDeudor: number, diasSinPagar = 2) => ({ clienteId, saldoDeudor, diasSinPagar })

    it('pasar el tope avisa con lo que debe y su tope; sin tope nunca se pasa', () => {
      const [a] = alertasDelNegocio(base({ clientes, deudores: { deudores: [deudor('luis', 24500), deudor('pedro', 90000)], totalPorCobrar: 0 } }))
      expect(a.id).toBe('fiado-tope')
      expect(a.titulo).toBe('Luis Contreras pasó su tope de fiado')
      expect(a.detalle).toBe('Debe $24.500 y su tope es $20.000. Cóbrale antes de fiarle más.')
    })

    it('más de un mes sin pagar avisa, el más antiguo primero', () => {
      const [a] = alertasDelNegocio(
        base({ clientes, deudores: { deudores: [deudor('rosa', 7500, 31), deudor('luis', 8300, 45)], totalPorCobrar: 0 } }),
      )
      expect(a.id).toBe('fiado-viejo')
      expect(a.titulo).toBe('2 fiados llevan más de un mes sin pago')
      expect(a.detalle).toContain('Luis Contreras debe $8.300 hace 45 días')
    })

    it('al día y bajo el tope: nada', () => {
      expect(alertasDelNegocio(base({ clientes, deudores: { deudores: [deudor('rosa', 7500, 3)], totalPorCobrar: 7500 } }))).toEqual([])
    })
  })

  it('las urgentes van primero, sin importar de dónde vienen', () => {
    const cajaDeAyer = { id: 't', cuentaId: 'c', cuentaNombre: 'Caja', fecha: new Date(2026, 10, 3, 9, 0).toISOString(), saldoAlAbrir: 0 }
    const alertas = alertasDelNegocio(
      base({ stocks: [stock('marra', 3, 10), stock('leche', 0, 12)], cajaAbierta: cajaDeAyer }),
    )
    expect(alertas.map((a) => [a.id, a.nivel])).toEqual([
      ['caja-abierta', 'urgente'],
      ['stock-agotado', 'urgente'],
      ['stock-bajo', 'atencion'],
    ])
  })

  it('enumera como se dice: con "y" al final y "y N más" si son muchos', () => {
    expect(enumerar(['A'])).toBe('A')
    expect(enumerar(['A', 'B'])).toBe('A y B')
    expect(enumerar(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C y 2 más')
  })
})
