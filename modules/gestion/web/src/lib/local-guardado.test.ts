import { describe, expect, it } from 'vitest'
import type { LocalActivo, Sucursal } from '../api/sucursales'
import { ajustarAlLocalActivo } from './local-guardado'

const local = (id: string): Sucursal => ({
  id,
  nombre: id,
  codigoSii: null,
  direccion: null,
  esCasaMatriz: id === 'centro',
  activa: true,
})

const admin = (cambios: Partial<LocalActivo> = {}): LocalActivo => ({
  alcance: 'consolidado',
  sucursalId: null,
  puedeElegir: true,
  disponibles: [local('centro'), local('norte')],
  ...cambios,
})

describe('ajustarAlLocalActivo', () => {
  it('olvida el local guardado cuando el servidor dice que no vale', () => {
    // El caso: quedó guardado el local de otra empresa usada en este navegador,
    // y todas las pantallas salían vacías.
    expect(ajustarAlLocalActivo(admin({ localNoValido: true }))).toEqual({
      local: admin({ localNoValido: true }),
      guardar: null,
    })
  })

  it('con un solo local, aunque el guardado no valiera, se para en ese', () => {
    const activo = admin({ localNoValido: true, disponibles: [local('centro')] })
    expect(ajustarAlLocalActivo(activo)).toEqual({
      local: { ...activo, alcance: 'una', sucursalId: 'centro' },
      guardar: 'centro',
    })
  })

  it('con un local que vale no toca lo guardado', () => {
    const activo = admin({ alcance: 'una', sucursalId: 'norte', localNoValido: false })
    expect(ajustarAlLocalActivo(activo)).toEqual({ local: activo })
  })

  it('un servidor anterior, que no manda el aviso, tampoco toca lo guardado', () => {
    expect(ajustarAlLocalActivo(admin())).toEqual({ local: admin() })
  })

  it('quien tiene su local asignado deja de mandar el suyo', () => {
    const activo = admin({ alcance: 'una', sucursalId: 'centro', puedeElegir: false, disponibles: [local('centro')] })
    expect(ajustarAlLocalActivo(activo)).toEqual({ local: activo, guardar: null })
  })
})
