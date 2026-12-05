import { describe, expect, it } from 'vitest'
import type { Sucursal } from '../api/sucursales'
import {
  TODOS_LOS_LOCALES,
  avisoAlAbrirOtroLocal,
  avisoDeLocalPorAsignar,
  dondeTrabaja,
  eligeLocalAlEntrar,
  hayQueElegirLocal,
  otrosLocalesIniciales,
  otrosLocalesPosibles,
  localInicial,
  opcionesDeLocal,
  sinLocalAsignado,
  sucursalParaGuardar,
} from './local-de-la-persona'

const local = (id: string, nombre: string, extra: Partial<Sucursal> = {}): Sucursal => ({
  id,
  nombre,
  codigoSii: null,
  direccion: null,
  esCasaMatriz: false,
  activa: true,
  ...extra,
})

const principal = local('p', 'Local principal', { esCasaMatriz: true })
const norte = local('n', 'Norte')
const cerrado = local('c', 'Sur', { activa: false })

describe('El local donde trabaja cada persona', () => {
  it('con un solo local abierto no se pregunta nada', () => {
    expect(hayQueElegirLocal([principal, cerrado])).toBe(false)
    expect(hayQueElegirLocal([principal, norte])).toBe(true)
  })

  it('«Todos los locales» se ofrece solo al administrador, y nunca un local cerrado', () => {
    expect(opcionesDeLocal([principal, norte, cerrado], false).map((o) => o.etiqueta)).toEqual([
      'Local principal',
      'Norte',
    ])
    expect(opcionesDeLocal([principal, norte, cerrado], true).map((o) => o.etiqueta)).toEqual([
      'Todos los locales',
      'Local principal',
      'Norte',
    ])
  })

  it('el selector arranca en su local, o vacío para que el dueño elija a conciencia', () => {
    const locales = [principal, norte, cerrado]
    expect(localInicial(locales, { esAdmin: false, sucursalId: 'n' })).toBe('n')
    expect(localInicial(locales, { esAdmin: false, sucursalId: 'c' })).toBe('')
    expect(localInicial(locales, { esAdmin: false, sucursalId: null })).toBe('')
    expect(localInicial(locales, { esAdmin: true, sucursalId: null })).toBe(TODOS_LOS_LOCALES)
  })

  it('«Todos» viaja como null solo para el administrador', () => {
    expect(sucursalParaGuardar('n', false)).toBe('n')
    expect(sucursalParaGuardar(TODOS_LOS_LOCALES, true)).toBeNull()
    expect(sucursalParaGuardar(TODOS_LOS_LOCALES, false)).toBeUndefined()
  })

  it('la lista dice dónde trabaja cada uno, y nada si hay un solo local', () => {
    const locales = [principal, norte, cerrado]
    expect(dondeTrabaja(locales, { esAdmin: false, activo: true, sucursalId: 'n' })).toBe('Norte')
    expect(dondeTrabaja(locales, { esAdmin: false, activo: true, sucursalId: null })).toBe('Sin local asignado')
    expect(dondeTrabaja(locales, { esAdmin: true, activo: true, sucursalId: null })).toBe('Todos los locales')
    expect(dondeTrabaja(locales, { esAdmin: false, activo: false, sucursalId: 'c' })).toBe('Sur (cerrado)')
    expect(dondeTrabaja([principal], { esAdmin: false, activo: true, sucursalId: null })).toBe('')
  })

  it('a quién le falta su local: activos, no administradores, sin local que opere', () => {
    const personas = [
      { nombre: 'sin local', esAdmin: false, activo: true, sucursalId: null },
      { nombre: 'en uno cerrado', esAdmin: false, activo: true, sucursalId: 'c' },
      { nombre: 'en el norte', esAdmin: false, activo: true, sucursalId: 'n' },
      { nombre: 'la dueña', esAdmin: true, activo: true, sucursalId: null },
      { nombre: 'ya no trabaja', esAdmin: false, activo: false, sucursalId: null },
    ]
    expect(sinLocalAsignado([principal, norte, cerrado], personas).map((p) => p.nombre)).toEqual([
      'sin local',
      'en uno cerrado',
    ])
    expect(sinLocalAsignado([principal], personas)).toEqual([])
  })

  it('al abrir el segundo local se avisa que hay que asignar a cada persona, y con uno no', () => {
    expect(avisoAlAbrirOtroLocal(1, [principal])).toBeNull()
    expect(avisoAlAbrirOtroLocal(2, [principal])).toBe(
      'Ahora tienes 2 locales. En Usuarios elige en cuál trabaja cada persona: mientras no lo hagas, quien no es administrador vende, cobra y mueve stock en Local principal.',
    )
  })

  it('a quien no tiene local asignado se le dice dónde queda lo que hace y a quién pedírselo', () => {
    const base = { alcance: 'una' as const, sucursalId: 'p', puedeElegir: false, disponibles: [principal] }
    expect(avisoDeLocalPorAsignar({ ...base, localPorAsignar: true })).toBe(
      'Todavía no tienes un local asignado. Mientras tanto, lo que vendas y cobres queda en Local principal. Pídele a tu administrador que te asigne el tuyo en Usuarios.',
    )
    expect(avisoDeLocalPorAsignar({ ...base, localPorAsignar: false })).toBeNull()
    expect(avisoDeLocalPorAsignar(base)).toBeNull()
    expect(avisoDeLocalPorAsignar(null)).toBeNull()
  })
})

describe('Una persona en varios locales (24-10-2026)', () => {
  const sur = local('s', 'Sur')

  it('la lista de Usuarios dice todos sus locales', () => {
    expect(
      dondeTrabaja([principal, norte, sur], { esAdmin: false, activo: true, sucursalId: 'p', otrosLocales: ['n', 's'] }),
    ).toBe('Local principal, Norte y Sur')
    expect(dondeTrabaja([principal, norte], { esAdmin: false, activo: true, sucursalId: 'n', otrosLocales: ['p'] })).toBe(
      'Norte y Local principal',
    )
  })

  it('los otros locales que se le pueden sumar: los abiertos, menos el principal; con «Todos», ninguno', () => {
    expect(otrosLocalesPosibles([principal, norte, cerrado], 'p').map((l) => l.id)).toEqual(['n'])
    expect(otrosLocalesPosibles([principal, norte], TODOS_LOS_LOCALES)).toEqual([])
    expect(otrosLocalesIniciales([principal, norte, cerrado], { sucursalId: 'p', otrosLocales: ['n', 'c', 'p'] })).toEqual(['n'])
  })

  it('elige el local al entrar solo quien trabaja en varios y todavía no eligió', () => {
    const suyo = {
      alcance: 'una' as const,
      sucursalId: 'p',
      puedeElegir: true,
      puedeVerTodos: false,
      disponibles: [principal, norte],
    }
    expect(eligeLocalAlEntrar(suyo, null)).toBe(true)
    expect(eligeLocalAlEntrar(suyo, 'n')).toBe(false)
    // El administrador entra a «Todos los locales», como siempre.
    expect(eligeLocalAlEntrar({ ...suyo, puedeVerTodos: true }, null)).toBe(false)
    // Un servidor de antes no manda `puedeVerTodos`: nadie elige al entrar.
    expect(eligeLocalAlEntrar({ ...suyo, puedeVerTodos: undefined }, null)).toBe(false)
    expect(eligeLocalAlEntrar({ ...suyo, disponibles: [principal] }, null)).toBe(false)
  })
})
