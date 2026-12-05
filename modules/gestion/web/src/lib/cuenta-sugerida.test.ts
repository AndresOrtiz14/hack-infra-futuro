import { describe, expect, it } from 'vitest'
import type { Cuenta, DestinoPorMedio } from '../api/caja'
import { cuentaParaLevantar, cuentaParaMedio, cuentasParaPagar, ordenarCuentas, saldoNegativoTrasPagar } from './cuenta-sugerida'

function cuenta(id: string, nombre: string, tipo: string, extra: Partial<Cuenta> = {}): Cuenta {
  return {
    id,
    nombre,
    tipo,
    saldo: 0,
    activa: true,
    esPrincipal: false,
    categoria: null,
    fondoFijo: null,
    topeDeEfectivo: null,
    ...extra,
  }
}

// Las tres cuentas con que nace un negocio, en el orden en que el servidor las
// devolvía un día cualquiera: Transbank primero.
const transbank = cuenta('c-tbk', 'Transbank por cobrar', 'billetera_digital', { saldo: 18000 })
const banco = cuenta('c-banco', 'Banco', 'banco', { saldo: 20000 })
const caja = cuenta('c-caja', 'Caja', 'caja', { esPrincipal: true, saldo: 45000 })
const llegaron = [transbank, banco, caja]

const configuracion: DestinoPorMedio[] = [
  { medio: 'efectivo', cuentaId: 'c-caja', cuentaNombre: 'Caja', cuentaTipo: 'caja' },
  { medio: 'debito', cuentaId: 'c-tbk', cuentaNombre: 'Transbank por cobrar', cuentaTipo: 'billetera_digital' },
  { medio: 'credito', cuentaId: 'c-tbk', cuentaNombre: 'Transbank por cobrar', cuentaTipo: 'billetera_digital' },
  { medio: 'transferencia', cuentaId: 'c-banco', cuentaNombre: 'Banco', cuentaTipo: 'banco' },
  { medio: 'cheque', cuentaId: 'c-banco', cuentaNombre: 'Banco', cuentaTipo: 'banco' },
]

describe('la cuenta que se propone no depende del orden en que llegan', () => {
  it('ordena la principal primero y después por nombre', () => {
    expect(ordenarCuentas(llegaron).map((c) => c.nombre)).toEqual(['Caja', 'Banco', 'Transbank por cobrar'])
    expect(ordenarCuentas([caja, banco, transbank]).map((c) => c.nombre)).toEqual([
      'Caja',
      'Banco',
      'Transbank por cobrar',
    ])
  })

  it('pagar una factura por transferencia propone el Banco, no la primera que llegó', () => {
    expect(cuentaParaMedio(llegaron, configuracion, 'transferencia', 'sale')?.nombre).toBe('Banco')
  })

  it('pagar una factura en efectivo propone la Caja', () => {
    expect(cuentaParaMedio(llegaron, configuracion, 'efectivo', 'sale')?.nombre).toBe('Caja')
  })

  it('pagar con tarjeta sale del Banco: Transbank por cobrar es plata que te deben, no se paga desde ahí', () => {
    expect(cuentaParaMedio(llegaron, configuracion, 'tarjeta', 'sale')?.nombre).toBe('Banco')
  })

  it('un gasto pagado por transferencia sale del Banco, no del cajón', () => {
    // Gastos anota la cuenta de la luz o el arriendo. Salía siempre de la
    // caja: el saldo del cajón bajaba por plata que se fue del banco, y a la
    // mañana siguiente el turno abría con menos de lo que había en el cajón.
    expect(cuentaParaMedio(llegaron, configuracion, 'transferencia', 'sale')?.nombre).toBe('Banco')
    expect(cuentaParaMedio(llegaron, configuracion, 'efectivo', 'sale')?.nombre).toBe('Caja')
  })

  it('con una sola cuenta, esa: nadie se queda sin poder pagar', () => {
    const unica = [caja]
    expect(cuentaParaMedio(unica, configuracion, 'transferencia', 'sale')?.nombre).toBe('Caja')
    expect(cuentaParaMedio(unica, null, 'tarjeta', 'sale')?.nombre).toBe('Caja')
  })

  it('una recarga pagada en efectivo entra a la Caja, nunca al Banco', () => {
    expect(cuentaParaMedio(llegaron, configuracion, 'efectivo', 'entra')?.nombre).toBe('Caja')
  })

  it('una recarga pagada con débito entra a Transbank por cobrar, como el resto de lo cobrado con tarjeta', () => {
    expect(cuentaParaMedio(llegaron, configuracion, 'debito', 'entra')?.nombre).toBe('Transbank por cobrar')
  })

  it('respeta lo que el negocio configuró aunque no sea lo típico', () => {
    const cajaFuerte = cuenta('c-fuerte', 'Caja fuerte', 'caja')
    const propia: DestinoPorMedio[] = [
      { medio: 'efectivo', cuentaId: 'c-fuerte', cuentaNombre: 'Caja fuerte', cuentaTipo: 'caja' },
    ]
    expect(cuentaParaMedio([...llegaron, cajaFuerte], propia, 'efectivo', 'entra')?.nombre).toBe('Caja fuerte')
  })

  it('sin configuración (o sin permiso para leerla) va por el tipo de cuenta', () => {
    expect(cuentaParaMedio(llegaron, null, 'transferencia', 'sale')?.nombre).toBe('Banco')
    expect(cuentaParaMedio(llegaron, [], 'efectivo', 'entra')?.nombre).toBe('Caja')
  })

  it('si la cuenta configurada se desactivó, no la propone', () => {
    const bancoApagado = { ...banco, activa: false }
    expect(cuentaParaMedio([transbank, bancoApagado, caja], configuracion, 'transferencia', 'sale')?.nombre).toBe(
      'Caja',
    )
  })

  it('sin nada que calce, la principal; y sin cuentas, ninguna', () => {
    const soloOtras = [cuenta('c-mp', 'Mercado Pago', 'billetera_digital'), { ...caja, tipo: 'banco', nombre: 'Cuenta RUT' }]
    expect(cuentaParaMedio(soloOtras, null, 'efectivo', 'sale')?.nombre).toBe('Cuenta RUT')
    expect(cuentaParaMedio([], configuracion, 'efectivo', 'sale')).toBeNull()
  })
})

describe('levantar plata del cajón', () => {
  it('propone el Banco y no Transbank por cobrar, aunque Transbank llegue primero', () => {
    expect(cuentaParaLevantar([transbank, banco], configuracion)?.nombre).toBe('Banco')
  })

  it('sin banco, propone otra caja (la caja fuerte)', () => {
    const cajaFuerte = cuenta('c-fuerte', 'Caja fuerte', 'caja')
    expect(cuentaParaLevantar([transbank, cajaFuerte], null)?.nombre).toBe('Caja fuerte')
  })

  it('si lo único que hay es Transbank, igual lo ofrece: la persona decide', () => {
    expect(cuentaParaLevantar([transbank], null)?.nombre).toBe('Transbank por cobrar')
    expect(cuentaParaLevantar([], null)).toBeNull()
  })
})

describe('avisar antes de dejar una cuenta en negativo', () => {
  it('dice con cuánto queda cuando no alcanza', () => {
    expect(saldoNegativoTrasPagar(banco, 52945)).toBe(-32945)
  })

  it('no avisa si alcanza justo', () => {
    expect(saldoNegativoTrasPagar(banco, 20000)).toBeNull()
  })

  it('sin cuenta o sin monto no hay nada que avisar', () => {
    expect(saldoNegativoTrasPagar(null, 5000)).toBeNull()
    expect(saldoNegativoTrasPagar(banco, 0)).toBeNull()
  })
})

describe('cuentasParaPagar', () => {
  it('deja fuera la plata por cobrar: con eso no se paga la luz', () => {
    const mp = cuenta('c-mp', 'Mercado Pago por cobrar', 'billetera_digital', { saldo: 2000 })
    expect(cuentasParaPagar([...llegaron, mp]).map((c) => c.id)).toEqual(['c-banco', 'c-caja'])
  })

  it('si no hay caja ni banco activos, muestra lo que haya para no dejar la ventana vacía', () => {
    expect(cuentasParaPagar([transbank])).toEqual([transbank])
  })
})
