import { describe, expect, it } from 'vitest'
import {
  avisoAlEliminar,
  configuraLasCuentas,
  cuentaEnCero,
  montoEscritoAlAbrir,
  preguntaAntesDeCerrarACiegas,
  saldoALaVista,
  veLoQueDeberiaHaber,
} from './caja-a-ciegas'

describe('veLoQueDeberiaHaber', () => {
  it('solo el administrador ve lo que debería haber en el cajón', () => {
    expect(veLoQueDeberiaHaber({ esAdmin: true })).toBe(true)
    expect(veLoQueDeberiaHaber({ esAdmin: false })).toBe(false)
    expect(veLoQueDeberiaHaber(null)).toBe(false)
  })
})

describe('preguntaAntesDeCerrarACiegas', () => {
  it('repite lo contado sin decir cuánto debería haber', () => {
    const p = preguntaAntesDeCerrarACiegas(149500, null)
    expect(p).toBe('Vas a cerrar con $149.500 contados en el cajón. ¿Está bien contado?')
    expect(p).not.toMatch(/debería|falt|sobr|cuadr/i)
  })

  it('suma lo de la máquina cuando se escribió', () => {
    expect(preguntaAntesDeCerrarACiegas(20000, 35000)).toContain('y $35.000 del cierre de la máquina de tarjetas')
  })
})

describe('el saldo de una caja, a ciegas', () => {
  it('al cajero no se le muestra el de una caja; el del banco sí', () => {
    expect(saldoALaVista({ tipo: 'caja' }, true)).toBe(false)
    expect(saldoALaVista({ tipo: 'banco' }, true)).toBe(true)
    expect(saldoALaVista({ tipo: 'caja' }, false)).toBe(true)
  })
})

/**
 * Eliminar una cuenta exige $0. Con el saldo de la caja escondido al cajero,
 * el botón quedaba apagado para siempre aunque la caja estuviera vacía.
 */
describe('eliminar una caja a ciegas', () => {
  it('con el saldo escondido manda lo que dice el servidor (sí o no, no cuánto)', () => {
    expect(cuentaEnCero({ saldo: null, enCero: true })).toBe(true)
    expect(cuentaEnCero({ saldo: null, enCero: false })).toBe(false)
    expect(cuentaEnCero({ saldo: 0 })).toBe(true)
    expect(cuentaEnCero({ saldo: 1500 })).toBe(false)
  })

  it('con un servidor que no lo dice, no se sabe: se deja intentar', () => {
    expect(cuentaEnCero({ saldo: null })).toBeNull()
  })

  it('el aviso nunca dice cuánto hay en un cajón a ciegas', () => {
    const aviso = avisoAlEliminar({ tipo: 'caja', saldo: null, enCero: false }, true)
    expect(aviso).toBe('Esta cuenta todavía tiene plata: saca o transfiere la plata antes de eliminarla.')
    expect(avisoAlEliminar({ tipo: 'banco', saldo: 2500 }, true)).toContain('$2.500')
    expect(avisoAlEliminar({ tipo: 'caja', saldo: null, enCero: true }, true)).toMatch(/desaparece/)
  })
})

// Revisión del 28-11: el campo de abrir venía con lo contado ayer y la cajera
// apretaba "Abrir" sin contar.
describe('el monto con que viene el campo al abrir', () => {
  it('a ciegas viene vacío: hay que escribir lo que se contó', () => {
    expect(montoEscritoAlAbrir(30000, true)).toBe('')
  })

  it('el administrador lo ve escrito; sin cierre anterior, vacío para todos', () => {
    expect(montoEscritoAlAbrir(30000, false)).toBe('30000')
    expect(montoEscritoAlAbrir(null, false)).toBe('')
  })
})

// Auditoría del 12-11: con Caja, el cajero mandaba el efectivo a otra cuenta o
// creaba una con saldo. Ahora es del administrador, y la pantalla no lo ofrece.
describe('quién configura las cuentas', () => {
  it('solo el administrador', () => {
    expect(configuraLasCuentas({ esAdmin: true })).toBe(true)
    expect(configuraLasCuentas({ esAdmin: false })).toBe(false)
    expect(configuraLasCuentas(null)).toBe(false)
  })
})

