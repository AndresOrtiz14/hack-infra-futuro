import { describe, expect, it } from 'vitest'
import { CUENTA_DE_LA_CAJA_INSTALADA, DATOS_PARA_ENTRAR, EN_ESPERA_DE_LA_CAJA_INSTALADA, olvidarLoDeLaSesion } from './al-cerrar-sesion'
import { CLAVE_DE_LOS_DATOS_PARA_ENTRAR } from './recorrido'
import { SESION_DE_LA_CAJA } from './sesion-sin-internet'
import { recordado, recordar } from './memoria-de-pantalla'

function almacen(inicial: Record<string, string>) {
  const datos = new Map(Object.entries(inicial))
  return { datos, removeItem: (k: string) => void datos.delete(k) }
}

describe('olvidarLoDeLaSesion', () => {
  it('olvida el stock que la pantalla guardaba en memoria', () => {
    recordar('stock:negocio:persona', [{ productoId: 'p1' }])
    olvidarLoDeLaSesion(almacen({}))
    expect(recordado('stock:negocio:persona')).toBeNull()
  })

  it('borra con la misma clave con que la tarjeta los guarda', () => {
    expect(DATOS_PARA_ENTRAR).toBe(CLAVE_DE_LOS_DATOS_PARA_ENTRAR)
  })

  it('borra el correo y el usuario del dueño que quedaron para anotar', () => {
    const a = almacen({ [DATOS_PARA_ENTRAR]: '{"empresa":"donclaudio","correo":"dueno@ejemplo.cl","usuario":"admin"}' })
    olvidarLoDeLaSesion(a)
    expect(a.datos.has(DATOS_PARA_ENTRAR)).toBe(false)
  })

  it('no toca la plata pendiente ni las preferencias del equipo', () => {
    const quedan = {
      'gestio:cobros-pendientes:Don Claudio': '[{"ventaId":"v-1","monto":5680}]',
      'gestio.ultima.empresa': 'donclaudio',
      'gestio.menu.plegados': '[]',
    }
    const a = almacen({ ...quedan, [DATOS_PARA_ENTRAR]: '{}' })
    olvidarLoDeLaSesion(a)
    expect(Object.fromEntries(a.datos)).toEqual(quedan)
  })

  it('borra la cuenta a medio armar de la caja instalada y las que quedaron en espera', () => {
    const a = almacen({
      [CUENTA_DE_LA_CAJA_INSTALADA]: '{"negocio":"aromos","dato":[]}',
      [EN_ESPERA_DE_LA_CAJA_INSTALADA]: '{"negocio":"aromos","dato":[]}',
      'gestio.caja-instalada.intento': '{"clave":"c"}',
    })
    olvidarLoDeLaSesion(a)
    // El intento de cobro se queda: es plata que todavía no se sabe si entró.
    expect([...a.datos.keys()]).toEqual(['gestio.caja-instalada.intento'])
  })

  it('borra la sesión que la caja instalada guarda para abrir sin internet', () => {
    const a = almacen({ [SESION_DE_LA_CAJA]: '{"tenant":"aromos","me":{}}' })
    olvidarLoDeLaSesion(a)
    expect(a.datos.has(SESION_DE_LA_CAJA)).toBe(false)
  })

  it('sin almacenamiento no revienta', () => {
    expect(() => olvidarLoDeLaSesion(null)).not.toThrow()
  })
})
