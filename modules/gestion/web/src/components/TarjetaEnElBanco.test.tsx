import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../api/caja', () => ({ cajaApi: { conciliacionTarjeta: () => Promise.resolve(null) } }))

/**
 * EL DEPÓSITO DEL BANCO, DIBUJADO: pregunta de qué es (débito, crédito o los
 * dos), y abierto desde un día de la tarjeta día por día viene ya lleno.
 */
async function dibujar(inicial: { desde: string; hasta: string; medio: 'debito' | 'credito' | 'ambos'; vendido: number } | null) {
  const { DepositoDelBancoModal } = await import('./TarjetaEnElBanco')
  const cuenta = (id: string, tipo: string, saldo: number) => ({
    id,
    nombre: id,
    tipo,
    saldo,
    activa: true,
    esPrincipal: false,
    categoria: null,
    fondoFijo: null,
    topeDeEfectivo: null,
  })
  return renderToStaticMarkup(
    createElement(DepositoDelBancoModal, {
      porCobrar: cuenta('Transbank por cobrar', 'billetera_digital', 100000),
      bancos: [cuenta('Banco', 'banco', 0)],
      inicial,
      onClose: () => {},
      onDone: () => {},
    }),
  )
}

describe('El depósito del banco', () => {
  it('pregunta de qué es el depósito, y por defecto son los dos juntos', async () => {
    const html = await dibujar(null)
    expect(html).toContain('¿De qué es el depósito?')
    expect(html).toMatch(/aria-pressed="true"[^>]*>Los dos juntos/)
    // Sin un día tocado, los días no vienen marcados.
    expect(html).not.toContain('value="2026-10-13"')
  })

  it('abierto desde un día, viene con ese día y ese medio', async () => {
    const html = await dibujar({ desde: '2026-10-13', hasta: '2026-10-13', medio: 'credito', vendido: 40000 })
    expect(html).toMatch(/aria-pressed="true"[^>]*>Crédito/)
    expect(html).toContain('value="2026-10-13"')
  })
})
