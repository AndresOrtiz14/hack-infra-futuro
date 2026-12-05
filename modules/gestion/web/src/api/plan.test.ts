import { describe, expect, it, vi } from 'vitest'
import { http } from './client'
import {
  miPlanApi,
  nombreDelPlan,
  nombreParaMostrar,
  PLANES_EN_VENTA,
  PLANES_QUE_EXISTEN,
  PLAN_UNICO,
  planRetirado,
  precioDelPlan,
  seVende,
} from './plan'

/**
 * LOS PLANES QUE EXISTEN Y LOS QUE SE VENDEN. Desde el 08-11-2026 se ofrece uno
 * solo; un negocio que ya quedó en Pro se sigue leyendo, con su nombre y
 * avisando que ya no se ofrece.
 */
describe('los planes', () => {
  it('se vende uno solo: el código inicio, que se llama HiGestio', () => {
    expect(PLANES_EN_VENTA).toEqual(['inicio'])
    expect(PLAN_UNICO).toBe('inicio')
    expect(nombreDelPlan('inicio')).toBe('HiGestio')
    expect(seVende('inicio')).toBe(true)
    expect(seVende('pyme')).toBe(false)
    expect(seVende('pro')).toBe(false)
    expect(seVende(undefined)).toBe(false)
  })

  it('Pro sigue existiendo, para el negocio que ya está en él', () => {
    expect(PLANES_QUE_EXISTEN).toContain('pro')
    expect(nombreDelPlan('pro')).toBe('Pro')
  })

  it('EL QUE YA ESTÁ EN PRO SE VE COMO "Pro (ya no se ofrece)"', () => {
    expect(nombreParaMostrar('pro')).toBe('Pro (ya no se ofrece)')
    expect(nombreParaMostrar('inicio')).toBe('HiGestio')
    // Lo que todavía diga pyme es el plan único, igual que para el backend.
    expect(nombreParaMostrar('pyme')).toBe('HiGestio')
    expect(planRetirado('pro')).toBe(true)
    expect(planRetirado('pyme')).toBe(false)
    expect(planRetirado('inicio')).toBe(false)
    expect(planRetirado('empresa')).toBe(false)
    // Un código que no conocemos se muestra tal cual, sin inventarle nada.
    expect(nombreParaMostrar('empresa')).toBe('empresa')
  })

  it('sin el precio de Pro en la respuesta, no se inventa un $0', () => {
    const precios = { inicio: 39990 }
    expect(precioDelPlan(precios, 'inicio')).toBe(39990)
    expect(precioDelPlan(precios, 'pro')).toBeNull()
    expect(precioDelPlan(undefined, 'inicio')).toBeNull()
  })
})

describe('comprar adicionales', () => {
  it('manda solo las tres cantidades, nunca un monto', async () => {
    const put = vi.spyOn(http, 'put').mockResolvedValue({})
    const conDeMas = { sucursales: 1, usuarios: 2, packs: 3, monto: 1 }
    await miPlanApi.cambiarAdicionales(conDeMas)
    expect(put).toHaveBeenCalledWith('/suscripcion/adicionales', { sucursales: 1, usuarios: 2, packs: 3 })
    put.mockRestore()
  })
})
