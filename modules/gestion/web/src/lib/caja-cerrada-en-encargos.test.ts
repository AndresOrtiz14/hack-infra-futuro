import { describe, expect, it } from 'vitest'
import { RespuestaConError } from '../api/errores'
import type { Cuenta, DestinoPorMedio } from '../api/caja'
import { cajaParaAbrir, conLaCajaCerrada, esLaCajaCerrada } from './caja-cerrada-en-encargos'
import codigoDeEncargos from '../pages/Encargos.tsx?raw'

/**
 * TOMAR, ABONAR O ENTREGAR UN ENCARGO CON LA CAJA CERRADA (H6 del 03-12-2026).
 * El servidor contesta 409 `CAJA_CERRADA_AL_VENDER`; sin la pregunta, la
 * pantalla se quedaba en ese error y el encargo no se podía cobrar.
 */
describe('Encargos con la caja cerrada', () => {
  it('reconoce el 409 de la caja cerrada, y nada más', () => {
    const cerrada = new RespuestaConError('La caja está cerrada.', 409, { code: 'CAJA_CERRADA_AL_VENDER' })
    const otro = new RespuestaConError('Ese encargo es de otro local.', 409, { code: 'ENCARGO_DE_OTRO_LOCAL' })
    expect(esLaCajaCerrada(cerrada)).toBe(true)
    expect(esLaCajaCerrada(otro)).toBe(false)
    expect(esLaCajaCerrada(new Error('sin conexión'))).toBe(false)
  })

  it('cobrar sin abrir reenvía el mismo cuerpo con conCajaCerrada; si no, queda como estaba', () => {
    const cuerpo = { monto: 10000, medioPago: 'efectivo' }
    expect(conLaCajaCerrada(cuerpo, true)).toEqual({ monto: 10000, medioPago: 'efectivo', conCajaCerrada: true })
    expect(conLaCajaCerrada(cuerpo, false)).toEqual(cuerpo)
    expect(conLaCajaCerrada(cuerpo, false)).not.toHaveProperty('conCajaCerrada')
  })

  it('ofrece abrir la caja del efectivo, como Vender', () => {
    const caja = (id: string, extra: Partial<Cuenta> = {}) => ({ id, activa: true, tipo: 'caja', nombre: id, ...extra }) as Cuenta
    const cuentas = [caja('banco', { tipo: 'banco' } as Partial<Cuenta>), caja('cajon'), caja('vieja', { activa: false })]
    const destinos = [{ medio: 'efectivo', cuentaId: 'cajon' }] as DestinoPorMedio[]
    expect(cajaParaAbrir(cuentas, destinos)?.id).toBe('cajon')
    expect(cajaParaAbrir([], [])).toBeNull()
  })

  it('los tres cobros del encargo (seña, abono y retiro) mandan la confirmación y preguntan con el 409', () => {
    // Se lee el código: el repositorio no tiene con qué montar la pantalla.
    expect(codigoDeEncargos.match(/useCajaCerradaEnEncargos\(/g)).toHaveLength(3)
    expect(codigoDeEncargos).toContain('encargosApi.tomar(caja.cuerpo(datos)')
    expect(codigoDeEncargos).toContain('encargosApi.abonar(encargo.id, caja.cuerpo(datos)')
    expect(codigoDeEncargos).toMatch(/encargosApi\.retirar\(\s*encargo\.id,\s*caja\.cuerpo\(/)
    expect(codigoDeEncargos.match(/if \(caja\.preguntaSiEsLaCaja\(e\)\) return/g)).toHaveLength(3)
    expect(codigoDeEncargos.match(/\{caja\.dialogo\}/g)).toHaveLength(3)
  })
})
