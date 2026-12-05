import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { CobroEnMaquina } from '../api/cobro-integrado'
import { PANTALLA_CERRADA, cobroEnMaquina, type EstadoDeLaPantalla, type Evento } from '../lib/cobro-en-maquina'
import { MaquinaDelEquipo } from './MaquinaDelEquipo'
import { PantallaDeCobro } from './PantallaDeCobro'

/**
 * LO QUE SE DIBUJA, sin navegador. Qué dice cada momento se prueba en
 * `lib/cobro-en-maquina.test.ts`; acá, que la pantalla lo muestra entero y que
 * sin cobro no tapa nada.
 */

function cobro(parcial: Partial<CobroEnMaquina>): CobroEnMaquina {
  return {
    id: 'i1',
    estado: 'pendiente',
    monto: 12990,
    terminal: { id: 'm1', nombre: 'Caja 1' },
    motivo: null,
    codigo: null,
    dondeCancelar: null,
    tarjeta: null,
    autorizacion: null,
    venta: { id: 'v1', estado: 'borrador', tipoDocumento: 'boleta', folio: null },
    ...parcial,
  }
}

function pantalla(...eventos: Evento[]): string {
  const estado: EstadoDeLaPantalla = eventos.reduce(cobroEnMaquina, PANTALLA_CERRADA)
  return renderToStaticMarkup(createElement(PantallaDeCobro, { estado, onAccion: () => {} }))
}

const empezar: Evento = { tipo: 'empezar', intentoId: 'i1', ventaId: 'v1', maquinaId: 'm1', maquina: 'Caja 1', monto: 12990, documento: 'boleta' }

describe('PantallaDeCobro', () => {
  it('sin cobro con la máquina no dibuja nada: el mostrador queda como siempre', () => {
    expect(pantalla()).toBe('')
  })

  it('mandando: el monto grande, la máquina, lo que pasa y Cancelar', () => {
    const html = pantalla(empezar)
    expect(html).toContain('$12.990')
    expect(html).toContain('Cobro en Caja 1')
    expect(html).toContain('Mandando a la máquina')
    expect(html).toContain('>Cancelar</button>')
    expect(html).toContain('role="dialog"')
  })

  it('aprobado: la tarjeta y la autorización a la vista', () => {
    const html = pantalla(empezar, {
      tipo: 'respuesta',
      cobro: cobro({
        estado: 'aprobado',
        tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'debito' },
        autorizacion: '123456',
        venta: { id: 'v1', estado: 'emitida', tipoDocumento: 'boleta', folio: 5 },
      }),
    })
    expect(html).toContain('Aprobado')
    expect(html).toContain('Débito · Visa terminada en 4242 · Autorización 123456')
    expect(html).toContain('Boleta emitida')
  })

  it('rechazado: el motivo, las dos salidas grandes y la de cobrar a mano', () => {
    const html = pantalla(empezar, { tipo: 'respuesta', cobro: cobro({ estado: 'rechazado', motivo: 'Fondos insuficientes' }) })
    expect(html).toContain('Fondos insuficientes')
    expect(html).toContain('Intentar de nuevo')
    expect(html).toContain('Cobrar de otra forma')
    expect(html).toContain('Cobrar con la máquina a mano')
  })
})

describe('MaquinaDelEquipo', () => {
  const maquina = {
    id: 'm1',
    nombre: 'Caja 1',
    proveedor: 'mercadopago',
    serial: 'S1',
    conexionId: 'c1',
    sucursalId: 'l1',
    cuentaId: 'k1',
    activa: true,
  }
  const props = {
    elegidaId: null,
    aManoEstaVenta: false,
    monto: 12990,
    deshabilitado: false,
    onElegir: () => {},
    onVolverALaMaquina: () => {},
  }

  it('sin máquinas en el local no aparece', () => {
    expect(renderToStaticMarkup(createElement(MaquinaDelEquipo, { ...props, maquinas: [] }))).toBe('')
  })

  it('con máquinas: "Este equipo cobra con", cada máquina y "A mano"', () => {
    const html = renderToStaticMarkup(createElement(MaquinaDelEquipo, { ...props, maquinas: [maquina] }))
    expect(html).toContain('Este equipo cobra con')
    expect(html).toContain('Caja 1')
    expect(html).toContain('A mano')
  })

  it('una venta que va a mano porque falló la máquina lo dice, con el monto y la vuelta', () => {
    const html = renderToStaticMarkup(
      createElement(MaquinaDelEquipo, { ...props, maquinas: [maquina], elegidaId: 'm1', aManoEstaVenta: true }),
    )
    expect(html).toContain('Esta venta va a mano: marca $12.990 en la máquina y cobra con Débito o Crédito.')
    expect(html).toContain('Volver a la máquina')
  })
})
