import { describe, expect, it } from 'vitest'
import type { ComoQuedoLaPasarela } from '../api/plataforma'
import { comoSalioLaPrueba } from './probar-la-pasarela'

const respuesta = (cambios: Partial<ComoQuedoLaPasarela> = {}): ComoQuedoLaPasarela => ({
  pasarela: 'flow',
  llavesFirman: true,
  ambiente: 'produccion',
  detalle: 'Flow aceptó la firma.',
  ...cambios,
})

describe('probar la pasarela', () => {
  it('con Flow y las llaves buenas en producción, dice que puede cobrar', () => {
    const salida = comoSalioLaPrueba(respuesta())

    expect(salida.titulo).toBe('Las llaves de Flow están bien')
    expect(salida.tono).toBe('green')
    expect(salida.detalles).toEqual([
      'Flow aceptó la firma.',
      'Flow: ambiente de producción.',
      'Flow puede cobrar los planes.',
    ])
  })

  /**
   * Lo peor sería creer que ya está: en sandbox nadie paga de verdad, el negocio
   * queda pagado y la plata no llega nunca. Por eso no es verde, que es la
   * señal de "puede cobrar" que Danilo va a mirar el día del encendido.
   */
  it('con las llaves buenas pero apuntando al sandbox, avisa que los cobros no son de verdad', () => {
    const salida = comoSalioLaPrueba(respuesta({ ambiente: 'sandbox' }))

    expect(salida.tono).toBe('amber')
    expect(salida.detalles.join(' ')).toContain('sandbox')
    expect(salida.detalles.join(' ')).toContain('FLOW_AMBIENTE=produccion')
  })

  it('las llaves rechazadas son rojo y dicen qué revisar', () => {
    const salida = comoSalioLaPrueba(respuesta({ llavesFirman: false, detalle: 'Flow rechazó el llamado.' }))

    expect(salida.titulo).toBe('Flow no aceptó las llaves')
    expect(salida.tono).toBe('red')
    expect(salida.detalles.join(' ')).toContain('FLOW_API_KEY')
  })

  /** Flow caído no es lo mismo que llaves malas: cambiarlas sería empeorar las cosas. */
  it('sin respuesta de Flow no dice que las llaves estén mal', () => {
    const salida = comoSalioLaPrueba(respuesta({ llavesFirman: null, detalle: 'Flow no contestó.' }))

    expect(salida.titulo).toBe('No pudimos comprobar las llaves')
    expect(salida.tono).toBe('amber')
    expect(salida.detalles.join(' ')).toContain('no dice que las llaves estén mal')
  })

  it('apagada y simulada se distinguen de un Flow que anda', () => {
    const apagada = comoSalioLaPrueba(respuesta({ pasarela: 'apagada', llavesFirman: null, ambiente: null, detalle: 'Apagada.' }))
    const simulada = comoSalioLaPrueba(
      respuesta({ pasarela: 'simulada', llavesFirman: null, ambiente: null, detalle: 'Simulada.' }),
    )

    expect(apagada.titulo).toBe('La pasarela está apagada')
    expect(apagada.tono).toBe('gray')
    expect(apagada.detalles.join(' ')).toContain('PASARELA_MODO=flow')
    expect(simulada.titulo).toBe('La pasarela es la simulada')
    expect(simulada.tono).toBe('amber')
    // Sin ambiente no se inventa una línea de Flow.
    expect(simulada.detalles.some((d) => d.startsWith('Flow:'))).toBe(false)
  })
})
