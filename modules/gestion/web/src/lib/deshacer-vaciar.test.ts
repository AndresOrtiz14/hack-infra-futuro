import { describe, expect, it } from 'vitest'
import { avisoDeNoSePudo, deshacerVaciado, type CuentaVaciada } from './deshacer-vaciar'
import { intentoParaCobrar, intentoTrasCambiarLaCuenta } from './intento-de-cobro'

const cuenta = (vez: number): CuentaVaciada<{ id: string; cantidad: number }, 'boleta' | 'ticket', 'efectivo' | 'debito'> => ({
  vez,
  renglones: [
    { id: 'pan', cantidad: 0.85 },
    { id: 'leche', cantidad: 2 },
  ],
  clienteId: 'cli-1',
  tipoDoc: 'ticket',
  internoAMano: true,
  medioPago: 'debito',
  paga: '5000',
})

const libre = { renglones: 0, cobrando: false }

describe('deshacer el vaciado de la cuenta', () => {
  it('devuelve los mismos renglones, el cliente, el documento y el medio', () => {
    const r = deshacerVaciado(cuenta(1), 1, libre)
    expect(r).toEqual({ ok: true, cuenta: cuenta(1) })
  })

  it('el aviso de un vaciado anterior no devuelve la cuenta del último', () => {
    expect(deshacerVaciado(cuenta(2), 1, libre)).toEqual({ ok: false, motivo: 'ya-no' })
  })

  it('ya devuelta (o fuera de Vender) no hay nada que devolver', () => {
    expect(deshacerVaciado(null, 1, libre)).toEqual({ ok: false, motivo: 'ya-no' })
  })

  it('no pisa la cuenta que el cajero ya empezó a armar', () => {
    expect(deshacerVaciado(cuenta(1), 1, { renglones: 1, cobrando: false })).toEqual({
      ok: false,
      motivo: 'cuenta-armada',
    })
  })

  it('no con un cobro en curso', () => {
    expect(deshacerVaciado(cuenta(1), 1, { renglones: 0, cobrando: true })).toEqual({ ok: false, motivo: 'cobrando' })
  })

  it('cada negativa se dice en palabras, sin guiones', () => {
    for (const m of ['ya-no', 'cuenta-armada', 'cobrando'] as const) {
      expect(avisoDeNoSePudo(m)).not.toMatch(/ - |—/)
    }
  })

  it('LA CUENTA DEVUELTA SE COBRA CON UNA CLAVE NUEVA, no con la que pudo viajar antes de vaciar', () => {
    // Antes de vaciar, un cobro alcanzó a salir con esta clave (y quizás entró).
    const firma = 'misma-cuenta'
    const usada = { clave: 'clave-usada', firma, guardadoEn: 1000 }
    // Vaciar cierra el intento: queda ninguno. Deshacer no lo trae de vuelta.
    const trasVaciar = intentoTrasCambiarLaCuenta(usada, 0)
    expect(trasVaciar).toBeNull()
    expect(deshacerVaciado(cuenta(1), 1, libre).ok).toBe(true)
    // La misma cuenta, cobrada de nuevo: otra clave.
    expect(intentoParaCobrar(trasVaciar, firma, () => 'clave-nueva', 2000).clave).toBe('clave-nueva')
  })
})
