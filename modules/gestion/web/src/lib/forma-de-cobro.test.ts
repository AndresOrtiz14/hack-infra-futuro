import { describe, expect, it } from 'vitest'
import {
  MEDIOS_DE_HOY,
  medioAlCambiarLaMaquina,
  mediosDelMostrador,
  tarjetaCobraAlTocar,
  vaALaMaquina,
  type FormaDeCobro,
} from './forma-de-cobro'
import { leerMaquina } from '../api/cobro-integrado'
import { maquinaQueCobra, maquinasOSinMaquina } from './maquina-del-equipo'

/**
 * DON CLAUDIO NO SE TOCA (NF-2 del PRD del cobro integrado).
 *
 * Es el único negocio real y no tiene máquina integrada. Mientras no conecte
 * una, el punto de venta cobra exactamente como hoy: los mismos cinco medios, en
 * el mismo orden y con las mismas palabras, y ningún cobro va a una máquina.
 */
describe('sin máquina configurada, el mostrador de siempre', () => {
  it('los cinco medios de hoy, en el mismo orden y con las mismas palabras', () => {
    expect(mediosDelMostrador(false)).toEqual([
      { id: 'efectivo', label: 'Efectivo', boton: 'Efectivo', corto: 'Efect.' },
      { id: 'debito', label: 'Débito', boton: 'Débito', corto: 'Débito' },
      { id: 'credito', label: 'Crédito', boton: 'Crédito', corto: 'Crédito' },
      // El nombre entero, pero el botón sigue diciendo "Transf.": no cabe en cinco.
      { id: 'transferencia', label: 'Transferencia', boton: 'Transf.', corto: 'Transf.' },
      { id: 'fiado', label: 'Fiado', boton: 'Fiado', corto: 'Fiado' },
    ])
    expect(mediosDelMostrador(false)).toBe(MEDIOS_DE_HOY)
  })

  it('ningún medio manda el cobro a una máquina, ni tocándolo ni con Cobrar', () => {
    for (const medio of mediosDelMostrador(false)) {
      expect(vaALaMaquina(medio.id, false)).toBe(false)
      expect(
        tarjetaCobraAlTocar({ medio: medio.id, conMaquina: false, documento: 'boleta', renglones: 3, ocupado: false }),
      ).toBe(false)
    }
  })

  it('elegir Débito o Crédito sigue siendo Débito o Crédito', () => {
    for (const medio of ['efectivo', 'debito', 'credito', 'transferencia', 'fiado'] as FormaDeCobro[]) {
      expect(medioAlCambiarLaMaquina(medio, false)).toBe(medio)
    }
  })

  it('sin máquinas en el negocio, el equipo no tiene máquina aunque haya quedado una guardada', () => {
    expect(maquinaQueCobra([], 'local-1', null)).toBeNull()
    expect(maquinaQueCobra([], 'local-1', 'una-que-quedo-guardada')).toBeNull()
  })

  it('SIN EL BACKEND DEL COBRO INTEGRADO no aparece nada: 404, 403 o sin conexión son "sin máquina"', async () => {
    const { RespuestaConError, SinConexionError } = await import('../api/errores')
    const fallas = [
      new RespuestaConError('Cannot GET /api/pagos-pos/terminales', 404, {
        statusCode: 404,
        message: 'Cannot GET /api/pagos-pos/terminales',
        error: 'Not Found',
      }),
      new RespuestaConError('Tu usuario no tiene permiso para hacer esto.', 403, null),
      new SinConexionError(),
    ]
    for (const falla of fallas) {
      const maquinas = await maquinasOSinMaquina(async () => {
        throw falla
      })
      expect(maquinas).toEqual([])
      // Ni con una máquina guardada de antes en este equipo.
      const maquina = maquinaQueCobra(maquinas, 'local-1', 'm1')
      expect(maquina).toBeNull()
      expect(mediosDelMostrador(maquina !== null)).toBe(MEDIOS_DE_HOY)
    }
  })

  it('CON LA API DE HOY (las terminales sin local) tampoco: el mostrador de siempre', async () => {
    // Así contesta hoy /pagos-pos/terminales, antes del cobro integrado.
    const deHoy = [{ id: 'm1', nombre: 'Caja', proveedor: 'tuu', serial: 'S1', activa: true, conCredencial: true }]
    const maquinas = await maquinasOSinMaquina(async () =>
      deHoy.map(leerMaquina).filter((m): m is NonNullable<typeof m> => m !== null),
    )
    const maquina = maquinaQueCobra(maquinas, 'local-1', 'm1')
    expect(maquina).toBeNull()
    expect(mediosDelMostrador(maquina !== null)).toBe(MEDIOS_DE_HOY)
  })
})

describe('con máquina en el equipo', () => {
  it('débito y crédito son un solo botón "Tarjeta", entre Efectivo y Transferencia', () => {
    expect(mediosDelMostrador(true).map((m) => m.label)).toEqual(['Efectivo', 'Tarjeta', 'Transferencia', 'Fiado'])
  })

  it('solo "Tarjeta" va a la máquina', () => {
    expect(vaALaMaquina('tarjeta', true)).toBe(true)
    for (const medio of ['efectivo', 'transferencia', 'fiado'] as FormaDeCobro[]) expect(vaALaMaquina(medio, true)).toBe(false)
  })

  it('lo elegido se acomoda cuando aparece la máquina y cuando se vuelve a mano', () => {
    expect(medioAlCambiarLaMaquina('debito', true)).toBe('tarjeta')
    expect(medioAlCambiarLaMaquina('credito', true)).toBe('tarjeta')
    expect(medioAlCambiarLaMaquina('efectivo', true)).toBe('efectivo')
    // A mano, lo que más se pasa en el mostrador es débito.
    expect(medioAlCambiarLaMaquina('tarjeta', false)).toBe('debito')
  })
})

describe('un toque en "Tarjeta" (M1-RF2)', () => {
  const base = { medio: 'tarjeta' as FormaDeCobro, conMaquina: true, documento: 'boleta' as const, renglones: 2, ocupado: false }

  it('con boleta y la cuenta armada, cobra al tocar', () => {
    expect(tarjetaCobraAlTocar(base)).toBe(true)
    expect(tarjetaCobraAlTocar({ ...base, documento: 'ticket' })).toBe(true)
  })

  it('con factura solo elige: el receptor se mira antes de cobrar', () => {
    expect(tarjetaCobraAlTocar({ ...base, documento: 'factura' })).toBe(false)
  })

  it('con la cuenta vacía o con otro cobro en curso, no cobra', () => {
    expect(tarjetaCobraAlTocar({ ...base, renglones: 0 })).toBe(false)
    expect(tarjetaCobraAlTocar({ ...base, ocupado: true })).toBe(false)
  })
})
