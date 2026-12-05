import { describe, expect, it } from 'vitest'
import { papelProvisorio, type RenglonDelPapel, type VentaDelPapel } from './papel-provisorio'

/* EL COMPROBANTE PROVISORIO DE LA VENTA SIN INTERNET (30-10-2026). */

const VENTA: VentaDelPapel = {
  negocio: { nombre: 'Minimarket Los Aromos', razonSocial: 'Los Aromos SpA', rut: '76.123.456-7', giro: 'Almacén', direccion: 'Los Aromos 123, Concepción' },
  emiteConSii: true,
  tipoDocumento: 'boleta',
  cuando: '2026-10-30T14:42:00.000Z',
  lineas: [
    { descripcion: 'Pan amasado', cantidad: 0.755, unidad: 'kg', precioUnitario: 3000, total: 2265 },
    { descripcion: 'Coca-Cola 1,5 L', cantidad: 2, unidad: 'UN', precioUnitario: 1890, total: 3780 },
  ],
  total: 6045,
  medio: 'efectivo',
  aCobrar: 6050,
  paga: 10000,
  cliente: null,
}

const textos = (r: RenglonDelPapel[]) =>
  r.map((x) => (x.tipo === 'par' ? `${x.izquierda} ${x.derecha}` : x.tipo === 'separador' ? '---' : x.texto)).join('\n')

describe('papelProvisorio', () => {
  it('dice lo que es: provisorio y no válido como boleta', () => {
    const papel = textos(papelProvisorio(VENTA))
    expect(papel).toContain('COMPROBANTE PROVISORIO')
    expect(papel).toContain('No válido como boleta')
    expect(papel).toContain('La boleta se emite al volver la conexión.')
  })

  it('sin folio, sin la leyenda del SII, sin timbre ni IVA: no puede pasar por una boleta', () => {
    const papel = textos(papelProvisorio(VENTA))
    expect(papel).not.toMatch(/folio/i)
    expect(papel).not.toMatch(/sii\.cl|Verifique/i)
    expect(papel).not.toMatch(/Timbre|IVA|Neto|BOLETA ELECTR/i)
  })

  it('el negocio, la hora, lo vendido, el total, el pago y el vuelto', () => {
    const papel = textos(papelProvisorio(VENTA))
    expect(papel).toContain('Minimarket Los Aromos')
    expect(papel).toContain('RUT 76.123.456-7')
    expect(papel).toMatch(/30-10-2026|30\/10\/2026/)
    expect(papel).toContain('Pan amasado')
    expect(papel).toMatch(/0,755 kg x \$3\.000/)
    expect(papel).toMatch(/^2 x \$1\.890 \$3\.780$/m)
    expect(papel).toMatch(/TOTAL \$6\.045/)
    expect(papel).toMatch(/Efectivo \$6\.050/)
    expect(papel).toMatch(/Redondeo del efectivo \+\$5/)
    expect(papel).toMatch(/Paga con \$10\.000/)
    expect(papel).toMatch(/Vuelto \$3\.950/)
  })

  it('con débito no hay vuelto; con cliente, su nombre; sin SII promete el comprobante', () => {
    const papel = textos(papelProvisorio({ ...VENTA, medio: 'debito', aCobrar: 6045, paga: null, cliente: 'María Soto', emiteConSii: false }))
    expect(papel).not.toMatch(/Vuelto|Redondeo/)
    expect(papel).toContain('Cliente María Soto')
    expect(papel).toContain('El comprobante se emite al volver la conexión.')
  })
})
