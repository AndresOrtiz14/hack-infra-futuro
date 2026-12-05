import { describe, expect, it, vi } from 'vitest'
import type { CobroEnElAgente } from './agente-local'
import type { CobroEnMaquina } from '../api/cobro-integrado'
import {
  EL_AGENTE_NO_CONTESTA_AL_CANCELAR,
  comoCancelarPorElAgente,
  constanciaParaLlevar,
  consultarPorElAgente,
  paraMostrar,
  porElAgente,
} from './cobro-por-el-agente'

/*
 * GETNET Y TRANSBANK EN LA CAJA (29-10-2026): la caja hace de puente entre el
 * agente, que le habla a la máquina, y el servidor, que cree solo lo firmado.
 */

const cobro = (estado: CobroEnMaquina['estado'] = 'sin_respuesta'): CobroEnMaquina =>
  ({
    id: 'k1',
    estado,
    monto: 12_990,
    terminal: { id: 'm1', nombre: 'Caja' },
    motivo: null,
    codigo: null,
    dondeCancelar: 'aqui',
    tarjeta: null,
    autorizacion: null,
    venta: null,
  }) as CobroEnMaquina

const enLaMaquina = (cambios: Partial<CobroEnElAgente> = {}): CobroEnElAgente => ({ idCobro: 'k1', estado: 'en_maquina', monto: 12_990, ...cambios })

describe('El cobro por el agente del computador de la caja', () => {
  it('Getnet con su IP y Transbank con su puerto cobran por el agente; las demás no', () => {
    expect(porElAgente({ proveedor: 'getnet', serial: '192.168.1.50' })).toEqual({ marca: 'getnet', direccion: '192.168.1.50' })
    expect(porElAgente({ proveedor: 'transbank', serial: 'COM3' })).toEqual({ marca: 'transbank', direccion: 'COM3' })
    expect(porElAgente({ proveedor: 'tuu', serial: 'ABC' })).toBeNull()
    expect(porElAgente({ proveedor: 'getnet', serial: ' ' })).toBeNull()
  })

  it('mientras la máquina lo tiene, se muestra en la máquina; Transbank se cancela allá', () => {
    expect(paraMostrar(cobro(), enLaMaquina(), 'getnet')).toMatchObject({ estado: 'en_terminal', dondeCancelar: 'aqui' })
    expect(paraMostrar(cobro(), enLaMaquina(), 'transbank')).toMatchObject({ estado: 'en_terminal', dondeCancelar: 'en_la_maquina' })
  })

  it('si el agente no lo tiene, no sabe, o es de otro cobro, se muestra lo del servidor', () => {
    expect(paraMostrar(cobro(), null, 'getnet').estado).toBe('sin_respuesta')
    expect(paraMostrar(cobro(), enLaMaquina({ estado: 'dudoso' }), 'getnet').estado).toBe('sin_respuesta')
    expect(paraMostrar(cobro(), enLaMaquina({ idCobro: 'otro' }), 'getnet').estado).toBe('sin_respuesta')
    expect(paraMostrar(cobro('aprobado'), enLaMaquina(), 'getnet').estado).toBe('aprobado')
  })

  it('solo se lleva la constancia firmada de un cobro que terminó', () => {
    expect(constanciaParaLlevar(enLaMaquina())).toBeNull()
    expect(constanciaParaLlevar(enLaMaquina({ estado: 'dudoso', firmado: '{}', firma: 'x' }))).toBeNull()
    expect(constanciaParaLlevar(enLaMaquina({ estado: 'aprobado', firmado: '{"v":1}', firma: 'f' }))).toEqual({ firmado: '{"v":1}', firma: 'f' })
  })

  it('cuando el agente terminó, la constancia va al servidor tal cual y vuelve el cobro al día', async () => {
    const llevar = vi.fn(async () => cobro('aprobado'))
    const consultar = vi.fn(async () => cobro())
    const alDia = await consultarPorElAgente('k1', 'transbank', {
      leer: async () => enLaMaquina({ estado: 'aprobado', firmado: '{"v":1}', firma: 'f' }),
      llevar,
      consultar,
    })
    expect(llevar).toHaveBeenCalledWith('k1', { firmado: '{"v":1}', firma: 'f' })
    expect(consultar).not.toHaveBeenCalled()
    expect(alDia?.estado).toBe('aprobado')
  })

  it('si el agente no contesta, vale lo del servidor', async () => {
    const alDia = await consultarPorElAgente('k1', 'getnet', {
      leer: async () => {
        throw new Error('sin agente')
      },
      llevar: vi.fn(),
      consultar: async () => cobro(),
    })
    expect(alDia?.estado).toBe('sin_respuesta')
  })

  describe('cancelar (Pagos #3): en el servidor, solo si ya no hay dinero en juego', () => {
    it('si el agente no contesta, no se cancela en el servidor: se pide mirar la máquina', () => {
      for (const marca of ['getnet', 'transbank'] as const) {
        expect(comoCancelarPorElAgente(marca, null, false)).toEqual({ hacer: 'avisar', mensaje: EL_AGENTE_NO_CONTESTA_AL_CANCELAR })
      }
    })

    it('si la persona ya miró la máquina y dijo que no se pagó, se cancela aunque el agente no conteste', () => {
      expect(comoCancelarPorElAgente('getnet', null, true)).toEqual({ hacer: 'en_el_servidor' })
    })

    it('si la máquina soltó el cobro, o el agente nunca lo tuvo, se cancela en el servidor', () => {
      expect(comoCancelarPorElAgente('getnet', { pudo: true, mensaje: null, loTiene: true }, false)).toEqual({ hacer: 'en_el_servidor' })
      expect(comoCancelarPorElAgente('transbank', { pudo: false, mensaje: null, loTiene: false }, false)).toEqual({ hacer: 'en_el_servidor' })
    })

    it('si la máquina lo tiene y no lo suelta: Transbank se cancela allá, Getnet dice por qué', () => {
      expect(comoCancelarPorElAgente('transbank', { pudo: false, mensaje: 'no', loTiene: true }, false)).toEqual({ hacer: 'en_la_maquina' })
      expect(comoCancelarPorElAgente('getnet', { pudo: false, mensaje: 'Ya ingresó la clave', loTiene: true }, false)).toEqual({
        hacer: 'avisar',
        mensaje: 'Ya ingresó la clave',
      })
    })
  })
})
