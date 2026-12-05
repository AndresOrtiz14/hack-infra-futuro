import { describe, expect, it } from 'vitest'
import {
  advertenciaSinCambios,
  avisoDelReenvio,
  clienteParaCorregir,
  devolucionSugerida,
  faltaParaMandar,
  lineaDelReenvio,
  papelDespuesDelReenvio,
  queDijoElSii,
  quedanSinCambios,
  receptorParaMandar,
  resultadoDeReenviarTodas,
} from './boleta-rechazada'

const vacio = { rut: '', razonSocial: '', giro: '', direccion: '', comuna: '', ciudad: '' }

describe('la boleta que el SII no aceptó', () => {
  it('dice qué boleta, con su folio y el motivo del SII, sin punto doble', () => {
    expect(queDijoElSii({ tipoDocumento: 'boleta', folioAsignado: 4567, motivoRechazoSii: 'RUT del receptor inválido.' })).toBe(
      'El SII no aceptó esta boleta (folio N° 4567): RUT del receptor inválido.',
    )
    expect(queDijoElSii({ tipoDocumento: 'factura', motivoRechazoSii: null })).toBe(
      'El SII no aceptó esta factura, sin decir el motivo.',
    )
  })

  it('sin cambios, hasta dos veces: cuenta las que quedan y lo advierte', () => {
    expect(quedanSinCambios({ tipoDocumento: 'boleta' })).toBe(2)
    expect(quedanSinCambios({ tipoDocumento: 'boleta', reenviosSinCambios: 2 })).toBe(0)
    expect(advertenciaSinCambios({ tipoDocumento: 'boleta', reenviosSinCambios: 1 })).toContain('Te queda 1 vez sin cambios.')
    expect(advertenciaSinCambios({ tipoDocumento: 'boleta' })).toContain('con un folio nuevo')
  })

  it('propone devolver por donde se pagó: tarjeta a la tarjeta, fiado se rebaja, lo demás en efectivo', () => {
    expect(devolucionSugerida({ tipoDocumento: 'boleta', medioPago: 'debito' })).toBe('tarjeta')
    expect(devolucionSugerida({ tipoDocumento: 'boleta', medioPago: 'fiado' })).toBe('a_favor')
    expect(devolucionSugerida({ tipoDocumento: 'boleta', formaPago: 'credito', medioPago: null })).toBe('a_favor')
    expect(devolucionSugerida({ tipoDocumento: 'boleta', medioPago: 'efectivo' })).toBe('efectivo')
    expect(devolucionSugerida({ tipoDocumento: 'boleta' })).toBe('efectivo')
  })

  it('el formulario arranca con el cliente de la venta; el consumidor final, vacío', () => {
    expect(clienteParaCorregir({ rut: '66666666-6', razonSocial: null, giro: null, direccion: null, comuna: null, ciudad: null }).rut).toBe('')
    expect(clienteParaCorregir(null)).toEqual(vacio)
    expect(
      clienteParaCorregir({ rut: '12345678-5', razonSocial: 'Juana', giro: null, direccion: null, comuna: null, ciudad: null }),
    ).toMatchObject({ rut: '12.345.678-5', razonSocial: 'Juana' })
  })

  it('dice qué falta antes de mandar: la boleta pide RUT y nombre, la factura además giro, dirección y comuna', () => {
    expect(faltaParaMandar('boleta', vacio)).toBe('Escribe el RUT del cliente.')
    expect(faltaParaMandar('boleta', { ...vacio, rut: '12.345.678-9' })).toContain('dígito verificador')
    expect(faltaParaMandar('boleta', { ...vacio, rut: '12.345.678-5' })).toContain('nombre')
    expect(faltaParaMandar('boleta', { ...vacio, rut: '12.345.678-5', razonSocial: 'Juana' })).toBeNull()
    expect(faltaParaMandar('factura', { ...vacio, rut: '12.345.678-5', razonSocial: 'Juana', giro: 'Almacén' })).toBe(
      'Para una factura falta la dirección, la comuna.',
    )
  })

  it('manda el RUT limpio y los vacíos como null', () => {
    expect(receptorParaMandar({ ...vacio, rut: '12.345.678-5', razonSocial: ' Juana ' })).toEqual({
      rut: '12345678-5',
      razonSocial: 'Juana',
      giro: null,
      direccion: null,
      comuna: null,
      ciudad: null,
    })
  })

  it('después de volver a mandarla: con qué folio salió y cuál quedó anulado', () => {
    expect(avisoDelReenvio({ folioNuevo: 4590, folioAnulado: 4567 })).toBe(
      'Listo: salió de nuevo al SII con el folio 4590. El 4567 quedó anulado.',
    )
    expect(lineaDelReenvio({ folio: 4590, foliosAnulados: [4567] })).toBe('Enviada de nuevo · folio 4590 · el 4567 quedó anulado')
    expect(lineaDelReenvio({ folio: 4601, foliosAnulados: [4567, 4590] })).toBe(
      'Enviada de nuevo · folio 4601 · los 4567, 4590 quedaron anulados',
    )
    expect(lineaDelReenvio({ folio: 4567, foliosAnulados: [] })).toBeNull()
    expect(lineaDelReenvio(null)).toBeNull()
  })

  it('"volver a enviar todas" dice cuántas salieron, y de las que no, cuál y por qué', () => {
    expect(resultadoDeReenviarTodas({ reenviadas: 3, sinReenviar: [] })).toEqual({
      aviso: 'Salieron 3 de nuevo al SII.',
      detalle: [],
    })
    expect(
      resultadoDeReenviarTodas({ reenviadas: 1, sinReenviar: [{ numero: 12, motivo: 'Ya se mandó dos veces sin cambios.' }] }),
    ).toEqual({
      aviso: 'Salió 1 de nuevo al SII. 1 no salió: mira por qué abajo.',
      detalle: ['N° 12: Ya se mandó dos veces sin cambios.'],
    })
  })
})

describe('el papel después de mandarla con folio nuevo', () => {
  it('dice que el papel del cliente quedó con el folio anulado y ofrece el nuevo', () => {
    expect(papelDespuesDelReenvio('boleta')).toMatch(/^La boleta que se llevó el cliente tiene el folio anulado\. Imprime la nueva/)
    expect(papelDespuesDelReenvio('factura')).toMatch(/^La factura /)
  })
})
