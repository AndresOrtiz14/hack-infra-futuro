import { describe, expect, it } from 'vitest'
import {
  fichasDelResumen,
  grillaDelResumen,
  puedePreguntarElEmisor,
  puedePreguntarElTurnoDeCaja,
  puedeVerElTableroAvanzado,
  puedeVerLoQueQuedo,
} from './tarjetas-del-resumen'
import type { Me } from '../api/types'

const persona = (modulos: string[], esAdmin = false): Me => ({
  usuarioId: 'u1',
  tenantId: 't1',
  esAdmin,
  modulos,
})

/** Lo que el negocio usa. En estos casos está todo prendido, salvo donde se diga. */
const TODO = [
  'ventas',
  'inventario',
  'gastos',
  'tesoreria',
  'dashboard',
  'clientes',
  'cuenta_corriente',
]

describe('Las fichas del Resumen', () => {
  it('el dueño las ve todas', () => {
    expect(fichasDelResumen(persona([], true), TODO)).toEqual({
      ventas: true,
      stock: true,
      gastos: true,
      caja: true,
      clientes: true,
      loQueQuedo: true,
    })
  })

  /**
   * EL CASO DEL ENCARGO. Con el Resumen dado pero sin Stock ni Gastos, la
   * pantalla decía "Todo con stock. Nada que reponer" y "Gastos del mes $0"
   * porque leía los 403 como listas vacías. Los dos números eran mentira.
   */
  it('con el Resumen pero sin Stock ni Gastos, esas dos fichas no se muestran', () => {
    const fichas = fichasDelResumen(persona(['dashboard', 'ventas']), TODO)

    expect(fichas.stock).toBe(false)
    expect(fichas.gastos).toBe(false)
    // Y no se lleva puesto lo que sí le dieron.
    expect(fichas.ventas).toBe(true)
  })

  it('con Stock, la ficha de reponer vuelve', () => {
    expect(fichasDelResumen(persona(['dashboard', 'inventario']), TODO).stock).toBe(true)
  })

  it('con Gastos, la ficha de los gastos vuelve', () => {
    expect(fichasDelResumen(persona(['dashboard', 'gastos']), TODO).gastos).toBe(true)
  })

  /**
   * "Ventas sin IVA menos gastos" necesita las dos mitades. Con una sola, la
   * resta es el otro número inventado: al que solo tiene Gastos le daría la
   * plata del negocio en negativo, siempre.
   */
  it('la resta del mes solo aparece con las dos mitades', () => {
    expect(fichasDelResumen(persona(['gastos']), TODO).loQueQuedo).toBe(false)
    expect(fichasDelResumen(persona(['ventas']), TODO).loQueQuedo).toBe(false)
    expect(fichasDelResumen(persona(['ventas', 'gastos']), TODO).loQueQuedo).toBe(true)
  })

  /**
   * LO QUE QUEDÓ SIN EL MÓDULO DE GASTOS (28-11-2026). Solo aparecía con Gastos
   * encendido: el negocio que no anota gastos no sabía si ganó, aunque el Excel
   * de Reportes sí lo traía. Misma regla que el servidor.
   */
  describe('Lo que quedó con Gastos apagado en el negocio', () => {
    const SIN_GASTOS = TODO.filter((m) => m !== 'gastos')

    it('el dueño lo ve igual', () => {
      expect(fichasDelResumen(persona([], true), SIN_GASTOS).loQueQuedo).toBe(true)
      expect(puedeVerLoQueQuedo(persona([], true), SIN_GASTOS)).toBe(true)
    })

    it('el que tiene Reportes también', () => {
      expect(puedeVerLoQueQuedo(persona(['ventas', 'reportes']), [...SIN_GASTOS, 'reportes'])).toBe(true)
    })

    it('el que solo vende, no: se llevaría los gastos', () => {
      expect(puedeVerLoQueQuedo(persona(['dashboard', 'ventas']), SIN_GASTOS)).toBe(false)
      expect(puedeVerLoQueQuedo(persona(['ventas', 'tesoreria', 'clientes']), SIN_GASTOS)).toBe(false)
    })

    it('toma el lugar de "Gastos del mes" en la fila de arriba', () => {
      const fichas = fichasDelResumen(persona([], true), SIN_GASTOS)
      expect(fichas.gastos).toBe(false)
      expect(grillaDelResumen(fichas)).toBe('lg:grid-cols-[1.5fr_1fr_1fr_1fr]')
    })
  })

  describe('El saldo en caja', () => {
    it('lo ve el que tiene Caja', () => {
      expect(fichasDelResumen(persona(['tesoreria']), TODO).caja).toBe(true)
    })

    /** El mostrador ya necesita la lista de cuentas para cobrar: no se le saca nada. */
    it('y también el cajero, que ya la tenía', () => {
      expect(fichasDelResumen(persona(['ventas']), TODO).caja).toBe(true)
    })

    /**
     * Pero NO el que solo anota gastos. El servidor le deja leer la lista de
     * cuentas —sin eso no puede decir de cuál sale la plata del gasto—, y esa
     * puerta no tiene por qué convertirse en una ficha con el saldo del cajón.
     */
    it('pero no el que solo anota gastos, aunque pueda nombrar las cuentas', () => {
      expect(fichasDelResumen(persona(['gastos']), TODO).caja).toBe(false)
    })
  })

  describe('El nombre del cliente en las últimas ventas', () => {
    it('lo ve el que tiene Clientes', () => {
      expect(fichasDelResumen(persona(['clientes']), TODO).clientes).toBe(true)
    })

    /**
     * Y TAMBIÉN EL CAJERO. `/clientes` deja entrar con `ventas` porque el
     * mostrador necesita la cartera para elegir a quién le vende: pedir la
     * clave `clientes` a secas le dejaba la columna Cliente en blanco al que
     * hoy la ve llena, que es sacarle algo que ya tenía.
     */
    it('y también el cajero, que ya lo veía', () => {
      expect(fichasDelResumen(persona(['ventas']), TODO).clientes).toBe(true)
    })

    it('pero no el que solo anota gastos', () => {
      expect(fichasDelResumen(persona(['gastos']), TODO).clientes).toBe(false)
    })
  })

  describe('Lo que el negocio apagó', () => {
    it('no lo ve nadie, ni el dueño', () => {
      const sinInventario = TODO.filter((m) => m !== 'inventario')

      expect(fichasDelResumen(persona([], true), sinInventario).stock).toBe(false)
    })

    /** Mientras la configuración no llegó, no se esconde media pantalla. */
    it('y sin la configuración cargada todavía no se filtra por el negocio', () => {
      expect(fichasDelResumen(persona(['inventario']), undefined).stock).toBe(true)
    })
  })

  it('sin sesión no se muestra nada', () => {
    expect(fichasDelResumen(null, TODO)).toEqual({
      ventas: false,
      stock: false,
      gastos: false,
      caja: false,
      clientes: false,
      loQueQuedo: false,
    })
  })
})

/**
 * `GET /emisor` deja entrar con Configuración, Documentos al SII o Ventas. Al
 * que entraba al Resumen con Gastos o Stock le quedaba un 403 en cada carga.
 */
describe('Los datos del emisor, que el Resumen pide por el RUT', () => {
  it('los pregunta el que puede: dueño, Ventas, Configuración o Documentos al SII', () => {
    const conFiscal = [...TODO, 'config', 'fiscal']
    expect(puedePreguntarElEmisor(persona([], true), conFiscal)).toBe(true)
    expect(puedePreguntarElEmisor(persona(['ventas']), conFiscal)).toBe(true)
    expect(puedePreguntarElEmisor(persona(['config']), conFiscal)).toBe(true)
    expect(puedePreguntarElEmisor(persona(['fiscal']), conFiscal)).toBe(true)
  })

  it('y no el que entra con Gastos o Stock', () => {
    expect(puedePreguntarElEmisor(persona(['dashboard', 'gastos']), TODO)).toBe(false)
    expect(puedePreguntarElEmisor(persona(['dashboard', 'inventario']), TODO)).toBe(false)
  })

  it('sin sesión no pregunta', () => {
    expect(puedePreguntarElEmisor(null, TODO)).toBe(false)
  })
})

/**
 * LA FICHA DE CAJA LA VE EL CAJERO; EL TURNO NO.
 *
 * `/cuentas` deja entrar con Ventas, así que el cajero ve la ficha. El turno y
 * su arqueo son del módulo Caja y le contestan 403: preguntarlos igual le
 * dejaba un 403 en la consola en cada carga del Resumen.
 */
describe('Cómo está la caja, que la ficha pregunta para no contar lo no contado', () => {
  it('lo pregunta el que tiene Caja, y el dueño', () => {
    expect(puedePreguntarElTurnoDeCaja(persona(['tesoreria']), TODO)).toBe(true)
    expect(puedePreguntarElTurnoDeCaja(persona([], true), TODO)).toBe(true)
  })

  it('NO lo pregunta el cajero que solo tiene Ventas, aunque sí vea la ficha', () => {
    const cajero = persona(['ventas', 'dashboard'])
    expect(fichasDelResumen(cajero, TODO).caja).toBe(true)
    expect(puedePreguntarElTurnoDeCaja(cajero, TODO)).toBe(false)
  })

  it('tampoco si el negocio tiene la caja apagada, ni sin sesión', () => {
    expect(puedePreguntarElTurnoDeCaja(persona(['tesoreria']), ['ventas', 'dashboard'])).toBe(false)
    expect(puedePreguntarElTurnoDeCaja(null, TODO)).toBe(false)
  })
})

describe('El ancho de la fila de arriba', () => {
  const fichas = (parcial: Partial<ReturnType<typeof fichasDelResumen>>) => ({
    ventas: false,
    stock: false,
    gastos: false,
    caja: false,
    clientes: false,
    loQueQuedo: false,
    ...parcial,
  })

  it('con las cuatro fichas, la primera va más ancha', () => {
    expect(grillaDelResumen(fichas({ ventas: true, caja: true, gastos: true }))).toBe(
      'lg:grid-cols-[1.5fr_1fr_1fr_1fr]',
    )
  })

  it('sin gastos quedan tres', () => {
    expect(grillaDelResumen(fichas({ ventas: true, caja: true }))).toBe('lg:grid-cols-[1.5fr_1fr_1fr]')
  })

  it('el cajero sin Caja ni Gastos no queda con media pantalla en blanco', () => {
    expect(grillaDelResumen(fichas({ ventas: true }))).toBe('lg:grid-cols-[1.5fr_1fr]')
  })

  it('sin las ventas, las que queden van parejas', () => {
    expect(grillaDelResumen(fichas({ caja: true, gastos: true }))).toBe('lg:grid-cols-2')
    expect(grillaDelResumen(fichas({ gastos: true }))).toBe('lg:grid-cols-1')
  })

  /**
   * TAILWIND LEE EL CÓDIGO FUENTE. Una clase armada con `+` en tiempo de
   * ejecución no está escrita en ninguna parte, no entra al CSS del build, y la
   * grilla sale sin columnas. Anda en desarrollo y se rompe en producción, que
   * es el peor orden posible.
   */
  it('todas las que puede devolver están escritas enteras en el código', () => {
    const escritas = new Set([
      'lg:grid-cols-[1.5fr_1fr_1fr_1fr]',
      'lg:grid-cols-[1.5fr_1fr_1fr]',
      'lg:grid-cols-[1.5fr_1fr]',
      'lg:grid-cols-2',
      'lg:grid-cols-1',
    ])
    for (const ventas of [true, false]) {
      for (const caja of [true, false]) {
        for (const gastos of [true, false]) {
          expect(escritas).toContain(grillaDelResumen(fichas({ ventas, caja, gastos })))
        }
      }
    }
  })
})

/**
 * EL TABLERO AVANZADO ES DE QUIEN LO TIENE, no de quien ve el Resumen.
 *
 * Desde el 24-10-2026 `/reportes/avanzado` pide Reportes, que trae el tablero.
 * Antes el Resumen lo mostraba con solo mirar si el negocio lo tenía
 * encendido, y eso le habría dejado al cajero un 403 en cada carga.
 */
describe('El tablero avanzado del Resumen', () => {
  const CON_REPORTES = [...TODO, 'reportes']

  it('el dueño lo ve si el negocio lo tiene', () => {
    expect(puedeVerElTableroAvanzado(persona([], true), CON_REPORTES)).toBe(true)
  })

  it('el cajero con solo el Resumen NO, aunque el negocio lo tenga', () => {
    expect(puedeVerElTableroAvanzado(persona(['dashboard', 'ventas']), CON_REPORTES)).toBe(false)
  })

  it('la persona a la que se lo dieron, sí', () => {
    expect(puedeVerElTableroAvanzado(persona(['dashboard', 'reportes']), CON_REPORTES)).toBe(true)
  })

  it('si el negocio no lo tiene (apagado o fuera del plan), no lo ve ni el dueño', () => {
    expect(puedeVerElTableroAvanzado(persona([], true), TODO)).toBe(false)
  })

  it('mientras no llega la configuración, no se pide', () => {
    expect(puedeVerElTableroAvanzado(persona([], true), undefined)).toBe(false)
  })
})
