import { describe, expect, it } from 'vitest'
import codigoDeVender from '../pages/POS.tsx?raw'
import codigoDelTicket from '../components/Ticket.tsx?raw'

/**
 * VENDER SIN FOLIOS (H7 del 03-12-2026), leído del código: el repositorio no
 * tiene con qué montar la pantalla. Lo que se cuida es que la boleta sin folios
 * ya no frene el cobro, que el aviso amarillo esté a la vista y que el papel
 * sepa que la boleta queda pendiente.
 */
describe('Vender sin folios de boleta', () => {
  it('frena solo lo que avisosDeFolios dice que frena (la factura)', () => {
    expect(codigoDeVender).toContain('const avisoDeFolios = foliosAlCobrar.frena')
    expect(codigoDeVender).toContain('sinFolios: foliosAlCobrar.sinFolios,')
  })

  it('muestra el aviso amarillo de la boleta pendiente', () => {
    expect(codigoDeVender).toMatch(/foliosAlCobrar\.boletaPendiente !== null \? \([\s\S]{0,300}border-alertalinea bg-alertabg/)
  })

  it('el papel de la venta lleva la boleta pendiente, y el ticket la dice', () => {
    expect(codigoDeVender).toContain("boletaPendiente: tipo === 'boleta' && foliosAlCobrar.boletaPendiente !== null,")
    expect(codigoDelTicket).toContain('{piezas.queFaltaDelFolio}')
  })
})
