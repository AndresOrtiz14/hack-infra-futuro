import { describe, expect, it } from 'vitest'
import type { Emisor } from '../api/emisor'
import type { Sucursal } from '../api/sucursales'
import { direccionParaDocumentos, emisorDelLocal, localesSinDireccion, localParaElPapel } from './direccion-del-local'

const EMISOR: Emisor = {
  rut: '76086428-5',
  razonSocial: 'COMERCIAL EL SOL SPA',
  giro: 'MINIMARKET',
  actividadEconomica: [472101],
  direccionOrigen: 'Barros Arana 1068',
  comunaOrigen: 'Concepción',
  fechaResolucion: '2014-08-22',
  numeroResolucion: 80,
}
const local = (cambios: Partial<Sucursal> = {}): Sucursal => ({
  id: 'playa',
  nombre: 'Local Playa',
  codigoSii: '81234567',
  direccion: 'Av. Costanera 450',
  comuna: 'Talcahuano',
  esCasaMatriz: false,
  activa: true,
  ...cambios,
})

/** La boleta del local de Talcahuano decía Concepción (24-10-2026). */
describe('La dirección del local en el papel', () => {
  it('el papel lleva la dirección y la comuna del local que vende', () => {
    expect(emisorDelLocal(EMISOR, local())).toMatchObject({
      direccionOrigen: 'Av. Costanera 450',
      comunaOrigen: 'Talcahuano',
      rut: EMISOR.rut,
    })
  })

  it('sin comuna, sin dirección o en el local principal, va la del negocio', () => {
    expect(emisorDelLocal(EMISOR, local({ comuna: null }))?.direccionOrigen).toBe('Barros Arana 1068')
    expect(emisorDelLocal(EMISOR, local({ direccion: '  ' }))?.comunaOrigen).toBe('Concepción')
    expect(direccionParaDocumentos(local({ esCasaMatriz: true }))).toBeNull()
    expect(emisorDelLocal(EMISOR, null)).toBe(EMISOR)
    expect(emisorDelLocal(null, local())).toBeNull()
  })

  it('en una reimpresión manda el local de la venta, no el de la sesión', () => {
    const activo = { sucursalId: 'centro', disponibles: [local(), local({ id: 'centro', nombre: 'Centro' })] }
    expect(localParaElPapel(activo, 'playa')?.id).toBe('playa')
    expect(localParaElPapel(activo)?.id).toBe('centro')
    expect(localParaElPapel({ sucursalId: null, disponibles: [] })).toBeNull()
    expect(localParaElPapel(null, 'playa')).toBeNull()
  })

  it('la pantalla de locales pide completar los abiertos a los que les falta algo', () => {
    const lista = [
      local({ id: 'a', nombre: 'Principal', esCasaMatriz: true, direccion: null, comuna: null }),
      local({ id: 'b', nombre: 'Playa' }),
      local({ id: 'c', nombre: 'Centro', comuna: null }),
      local({ id: 'd', nombre: 'Cerrado', activa: false, direccion: null }),
    ]
    expect(localesSinDireccion(lista).map((l) => l.nombre)).toEqual(['Centro'])
  })
})
