import { describe, expect, it } from 'vitest'
import type { MaquinaDeCobro } from '../api/cobro-integrado'
import {
  anotarCobro,
  borrarCobroAnotado,
  claveDeLaMaquina,
  cobroAnotado,
  guardarMaquina,
  maquinaGuardada,
  maquinaQueCobra,
  maquinasDelLocal,
  maquinasOSinMaquina,
  type Almacen,
} from './maquina-del-equipo'

/** Un localStorage de mentira. */
function almacen(inicial: Record<string, string> = {}): Almacen & { datos: Map<string, string> } {
  const datos = new Map(Object.entries(inicial))
  return {
    datos,
    getItem: (k) => datos.get(k) ?? null,
    setItem: (k, v) => void datos.set(k, v),
    removeItem: (k) => void datos.delete(k),
  }
}

/** El navegador en modo privado: tocar el almacenamiento lanza. */
const bloqueado: Almacen = {
  getItem: () => {
    throw new Error('SecurityError')
  },
  setItem: () => {
    throw new Error('QuotaExceededError')
  },
  removeItem: () => {
    throw new Error('SecurityError')
  },
}

function maquina(parcial: Partial<MaquinaDeCobro> & { id: string }): MaquinaDeCobro {
  return {
    nombre: 'Caja 1',
    proveedor: 'mercadopago',
    serial: 'PAX1',
    conexionId: 'c1',
    sucursalId: 'local-1',
    cuentaId: 'cuenta-mp',
    activa: true,
    ...parcial,
  }
}

describe('la máquina de este equipo, elegida una vez por local', () => {
  it('se guarda con la clave del PRD, gestio.maquina.{sucursalId}', () => {
    const a = almacen()
    guardarMaquina('local-1', 'maquina-1', a)
    expect(claveDeLaMaquina('local-1')).toBe('gestio.maquina.local-1')
    expect(a.datos.get('gestio.maquina.local-1')).toBe('maquina-1')
    expect(maquinaGuardada('local-1', a)).toBe('maquina-1')
  })

  it('cada local tiene la suya', () => {
    const a = almacen()
    guardarMaquina('local-1', 'maquina-1', a)
    expect(maquinaGuardada('local-2', a)).toBeNull()
  })

  it('"A mano" borra la elección', () => {
    const a = almacen({ 'gestio.maquina.local-1': 'maquina-1' })
    guardarMaquina('local-1', null, a)
    expect(maquinaGuardada('local-1', a)).toBeNull()
  })

  it('entiende también un objeto con terminalId o id, por si la configuración lo guarda así', () => {
    expect(maquinaGuardada('local-1', almacen({ 'gestio.maquina.local-1': '{"terminalId":"maquina-9"}' }))).toBe('maquina-9')
    expect(maquinaGuardada('local-1', almacen({ 'gestio.maquina.local-1': '{"id":"maquina-8"}' }))).toBe('maquina-8')
    expect(maquinaGuardada('local-1', almacen({ 'gestio.maquina.local-1': '{roto' }))).toBeNull()
  })

  it('sin local, o con el almacenamiento bloqueado, no hay máquina y nada se rompe', () => {
    expect(maquinaGuardada(null, almacen({ 'gestio.maquina.null': 'x' }))).toBeNull()
    expect(maquinaGuardada('local-1', bloqueado)).toBeNull()
    expect(() => guardarMaquina('local-1', 'maquina-1', bloqueado)).not.toThrow()
    expect(maquinaGuardada('local-1', null)).toBeNull()
  })
})

describe('las máquinas del negocio, o ninguna', () => {
  it('la lista tal como viene', async () => {
    expect(await maquinasOSinMaquina(async () => [maquina({ id: 'm1' })])).toEqual([maquina({ id: 'm1' })])
  })

  it('cualquier falla es "ninguna", sin lanzar', async () => {
    await expect(
      maquinasOSinMaquina(async () => {
        throw new Error('Cannot GET /api/pagos-pos/terminales')
      }),
    ).resolves.toEqual([])
  })

  it('una respuesta que no es lista también es "ninguna"', async () => {
    expect(await maquinasOSinMaquina(async () => ({}) as unknown as MaquinaDeCobro[])).toEqual([])
  })
})

describe('qué máquinas se ofrecen', () => {
  const maquinas = [
    maquina({ id: 'm1' }),
    maquina({ id: 'm2', activa: false }),
    maquina({ id: 'm3', sucursalId: 'local-2' }),
    // Registrada con la API anterior al cobro integrado: sin local.
    maquina({ id: 'm4', sucursalId: null }),
  ]

  it('solo las activas de este local', () => {
    expect(maquinasDelLocal(maquinas, 'local-1').map((m) => m.id)).toEqual(['m1'])
    expect(maquinasDelLocal(maquinas, null)).toEqual([])
  })

  it('la guardada, si sigue activa y en este local', () => {
    expect(maquinaQueCobra(maquinas, 'local-1', 'm1')?.id).toBe('m1')
  })

  it('apagada, movida a otro local o de la API anterior: el equipo vuelve a cobrar a mano', () => {
    expect(maquinaQueCobra(maquinas, 'local-1', 'm2')).toBeNull()
    expect(maquinaQueCobra(maquinas, 'local-1', 'm3')).toBeNull()
    expect(maquinaQueCobra(maquinas, 'local-1', 'm4')).toBeNull()
  })

  it('nada guardado es "a mano", aunque el local tenga máquinas', () => {
    expect(maquinaQueCobra(maquinas, 'local-1', null)).toBeNull()
  })
})

describe('el cobro que este equipo tiene en la máquina, para retomarlo al recargar', () => {
  const anotado = {
    intentoId: 'i1',
    ventaId: 'v1',
    maquinaId: 'm1',
    maquinaNombre: 'Caja 1',
    monto: 12990,
    anotadoEn: 1_000_000,
  }

  it('se anota y se lee por local', () => {
    const a = almacen()
    anotarCobro('local-1', anotado, a)
    expect(cobroAnotado('local-1', 1_000_000, a)).toEqual(anotado)
    expect(cobroAnotado('local-2', 1_000_000, a)).toBeNull()
  })

  it('una anotación de hace más de medio día no es el cobro que está pasando, y se borra', () => {
    const a = almacen()
    anotarCobro('local-1', anotado, a)
    expect(cobroAnotado('local-1', 1_000_000 + 13 * 60 * 60 * 1000, a)).toBeNull()
    expect(a.datos.size).toBe(0)
  })

  it('una anotación rota no se retoma', () => {
    const a = almacen({ 'gestio.cobro-en-maquina.local-1': '{"intentoId":"i1"}' })
    expect(cobroAnotado('local-1', 0, a)).toBeNull()
  })

  it('se borra al terminar', () => {
    const a = almacen()
    anotarCobro('local-1', anotado, a)
    borrarCobroAnotado('local-1', a)
    expect(cobroAnotado('local-1', 1_000_000, a)).toBeNull()
  })

  it('con el almacenamiento bloqueado no se anota nada y el cobro sigue igual', () => {
    expect(() => anotarCobro('local-1', anotado, bloqueado)).not.toThrow()
    expect(cobroAnotado('local-1', 0, bloqueado)).toBeNull()
    expect(() => borrarCobroAnotado('local-1', bloqueado)).not.toThrow()
  })
})
