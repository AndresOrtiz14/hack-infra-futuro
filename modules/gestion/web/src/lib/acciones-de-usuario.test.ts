import { describe, expect, it } from 'vitest'
import { accionesDeUsuario, porQueNoSeDesactiva } from './acciones-de-usuario'

describe('Lo que se puede hacer con un usuario', () => {
  it('al único administrador: editar y cambiar la clave, nada que lo deje sin administradores', () => {
    expect(accionesDeUsuario({ esAdmin: true, activo: true }, 1)).toEqual(['editar', 'clave'])
  })

  it('a un cajero: todo, con permisos', () => {
    expect(accionesDeUsuario({ esAdmin: false, activo: true }, 1)).toEqual([
      'editar',
      'clave',
      'rol',
      'permisos',
      'activar',
    ])
  })

  it('a un administrador que no es el último: sin permisos, porque ya ve todo', () => {
    expect(accionesDeUsuario({ esAdmin: true, activo: true }, 2)).toEqual(['editar', 'clave', 'rol', 'activar'])
  })

  it('en la fila de uno mismo, la clave se cambia como "Mi clave": el reseteo lo sacaría del sistema', () => {
    expect(accionesDeUsuario({ esAdmin: true, activo: true }, 1, true)).toEqual(['editar', 'mi-clave'])
    expect(accionesDeUsuario({ esAdmin: true, activo: true }, 2, true)).toEqual(['editar', 'mi-clave', 'rol', 'activar'])
    expect(accionesDeUsuario({ esAdmin: false, activo: true }, 1)).toContain('clave')
  })

  // Auditoría 19-10: cualquier administrador le cambiaba la clave al dueño.
  it('al dueño, los demás solo le corrigen el nombre; él mismo puede todo lo suyo', () => {
    expect(accionesDeUsuario({ esAdmin: true, activo: true, esDueno: true }, 2)).toEqual(['editar'])
    expect(accionesDeUsuario({ esAdmin: true, activo: true, esDueno: true }, 2, true)).toEqual([
      'editar',
      'mi-clave',
      'rol',
      'activar',
    ])
    expect(porQueNoSeDesactiva({ esDueno: true }, false)).toMatch(/Dueño del negocio/)
    expect(porQueNoSeDesactiva({ esDueno: false }, false)).toMatch(/Único administrador/)
  })
})
