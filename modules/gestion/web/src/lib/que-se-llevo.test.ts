import { describe, expect, it } from 'vitest'
import { papelDeLaNota, papelDeLaVenta, queSeDevolvio, queSeLlevo } from './que-se-llevo'

const linea = (cantidad: number, descripcion: string, unidadMedida?: string) => ({ cantidad, descripcion, unidadMedida })

describe('qué se llevó el cliente al fiado', () => {
  it('nombra cantidad y producto, separados por punto medio', () => {
    expect(queSeLlevo([linea(2, 'Charlot Vainilla', 'un'), linea(1, 'Guarana')])).toBe('2 Charlot Vainilla · 1 Guarana')
  })

  it('lo que se pesa lleva su unidad y coma decimal', () => {
    expect(queSeLlevo([linea(0.5, 'Queso gauda', 'kg')])).toBe('0,5 kg Queso gauda')
  })

  it('con muchas cosas resume el resto', () => {
    const muchas = ['Pan', 'Leche', 'Huevos', 'Té', 'Azúcar', 'Arroz'].map((d) => linea(1, d))
    expect(queSeLlevo(muchas)).toBe('1 Pan · 1 Leche · 1 Huevos · 1 Té y 2 más')
  })

  it('el papel se nombra por su folio', () => {
    expect(papelDeLaVenta({ tipoDocumento: 'boleta', correlativo: 17, folio: null, folioAsignado: 816 })).toBe('Boleta N° 816')
    expect(papelDeLaVenta({ tipoDocumento: 'ticket', correlativo: 2, folio: null })).toBe('Comprobante interno N° 2')
  })
})

describe('qué devolvió el cliente del fiado', () => {
  it('nombra lo devuelto de la nota de crédito, igual que lo que se llevó', () => {
    const nota = {
      lineas: [
        { descripcion: 'Charlot Vainilla', cantidad: 1, unidadMedida: 'un', tasaIva: 19 },
        { descripcion: 'Queso gauda', cantidad: 0.25, unidadMedida: 'kg', tasaIva: 19 },
      ],
    }
    expect(queSeDevolvio(nota)).toBe('1 Charlot Vainilla · 0,25 kg Queso gauda')
  })

  it('una nota sin líneas no inventa nada', () => {
    expect(queSeDevolvio({ lineas: [] })).toBeNull()
    expect(queSeDevolvio({})).toBeNull()
  })

  it('el papel de la devolución se nombra por su folio', () => {
    expect(papelDeLaNota({ folio: 12, correlativo: 3 })).toBe('Nota de crédito N° 12')
    expect(papelDeLaNota({ folio: null, correlativo: 3 })).toBe('Nota de crédito sin folio · ref. 3')
  })
})
