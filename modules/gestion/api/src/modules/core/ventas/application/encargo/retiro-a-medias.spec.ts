import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Encargo } from '../../domain/entities/encargo.entity';
import { EncargoRepository } from '../../domain/repositories/encargo.repository';
import { EstadoComprobante } from '../../domain/value-objects/estado-comprobante.vo';
import { CajaDeEncargoPort } from '../ports/caja-de-encargo.port';
import {
  AnularEncargoUseCase,
  EncargoConBoletaEmitidaException,
  EncargoDeOtroLocalException,
  RetirarEncargoUseCase,
} from './encargo.use-cases';

/**
 * EL RETIRO QUE FALLA A MEDIAS (hallazgos H1, H2 y H12 del 03-12-2026).
 *
 * Encargo de $30.000 con $10.000 de abono en efectivo. La cajera elige
 * Transferencia sin cuenta: antes la boleta salía, el abono se imputaba y el
 * saldo fallaba; al cambiar a Efectivo, el cobro excedía lo pendiente para
 * siempre. Y anular después dejaba la boleta emitida sin cobrar.
 */
class EncargosEnMemoria extends EncargoRepository {
  readonly filas = new Map<string, Encargo>();
  guardar(encargo: Encargo): Promise<void> {
    this.filas.set(encargo.id.toString(), encargo);
    return Promise.resolve();
  }
  buscarPorId(id: UniqueEntityId): Promise<Encargo | null> {
    return Promise.resolve(this.filas.get(id.toString()) ?? null);
  }
  listarAbiertos(): Promise<Encargo[]> {
    return Promise.resolve([...this.filas.values()]);
  }
}

class SinCuentaException extends Error {}

const CUENTA_QUE_EXISTE = UniqueEntityId.crear().toString();

/**
 * Una caja que se porta como tesorería: el cobro es idempotente por su clave
 * y no deja imputar más de lo que vale la venta; la transferencia no tiene
 * cuenta en este local.
 */
function cajaDeVerdad(totalDeLaVenta: number) {
  const cobros = new Map<string, number>();
  const sinCuenta = new Set(['transferencia']);
  const cuentasQueExisten = new Set([CUENTA_QUE_EXISTE]);
  const caja = {
    cobros,
    registrarCobro: jest.fn((c: Parameters<CajaDeEncargoPort['registrarCobro']>[0]) => {
      if (c.claveIdempotencia !== undefined && cobros.has(c.claveIdempotencia)) return Promise.resolve();
      if (c.cuentaId !== undefined && !cuentasQueExisten.has(c.cuentaId)) {
        return Promise.reject(new SinCuentaException('CUENTA_NO_ENCONTRADA'));
      }
      if (sinCuenta.has(c.medioPago) && c.cuentaId === undefined) {
        return Promise.reject(new SinCuentaException(`${c.medioPago} no tiene cuenta`));
      }
      const imputado = [...cobros.values()].reduce((s, m) => s + m, 0);
      if (imputado + c.monto > totalDeLaVenta) {
        return Promise.reject(new Error('El cobro excede su saldo pendiente'));
      }
      cobros.set(c.claveIdempotencia ?? UniqueEntityId.crear().toString(), c.monto);
      return Promise.resolve();
    }),
    registrarMovimiento: jest.fn((_: Parameters<CajaDeEncargoPort['registrarMovimiento']>[0]) => Promise.resolve()),
    comprobarCuentas: jest.fn((medios: string[], _sucursalId?: string, cuentaIds: string[] = []) => {
      const falta = medios.find((m) => sinCuenta.has(m)) ?? cuentaIds.find((c) => !cuentasQueExisten.has(c));
      return falta === undefined ? Promise.resolve() : Promise.reject(new SinCuentaException(`${falta} no tiene cuenta`));
    }),
  };
  return caja;
}

function encargoDeTreintaMil(datos: { sucursalId?: string | null } = {}) {
  return Encargo.desdePersistencia(
    {
      clienteId: UniqueEntityId.crear(),
      fechaRetiro: new Date(2026, 11, 3),
      items: [{ productoId: null, descripcion: 'Torta', cantidad: 1, precioUnitario: Money.desdePesos(30000) }],
      senia: Money.desdePesos(10000),
      estado: 'pendiente',
      notas: null,
      documentoId: null,
      abonoPorMedio: { efectivo: 10000 },
      sucursalId: datos.sucursalId ?? null,
    },
    UniqueEntityId.crear(),
  );
}

function armarRetiro(caja: ReturnType<typeof cajaDeVerdad>, encargo = encargoDeTreintaMil()) {
  const encargos = new EncargosEnMemoria();
  void encargos.guardar(encargo);
  const ventaId = UniqueEntityId.crear().toString();
  const crearBorrador = { execute: jest.fn(() => Promise.resolve({ id: ventaId })) };
  const emitir = { execute: jest.fn(() => Promise.resolve({ correlativo: 1 })) };
  const consultar = { execute: jest.fn(() => Promise.resolve({ totales: { total: 30000 } })) };
  const caso = new RetirarEncargoUseCase(encargos, crearBorrador as never, emitir as never, consultar as never, caja);
  return { encargos, encargo, caso, crearBorrador, emitir, ventaId };
}

describe('RetirarEncargoUseCase · un medio sin cuenta (H1)', () => {
  it('con un medio sin cuenta no se emite nada, y el encargo queda como estaba', async () => {
    const caja = cajaDeVerdad(30000);
    const { encargo, caso, crearBorrador, emitir } = armarRetiro(caja);

    await expect(caso.execute({ id: encargo.id.toString(), medioPago: 'transferencia' })).rejects.toThrow(
      SinCuentaException,
    );

    expect(crearBorrador.execute).not.toHaveBeenCalled();
    expect(emitir.execute).not.toHaveBeenCalled();
    expect(caja.registrarCobro).not.toHaveBeenCalled();
    expect(encargo.estado).toBe('pendiente');
    expect(encargo.entregandoDesde).toBeNull();
  });

  it('el reintento con otro medio entrega, aunque el primer intento alcanzó a imputar el abono', async () => {
    // El primer intento pasa la revisión (la cuenta existía) y el cobro del
    // saldo falla igual (se borró la cuenta, se cortó la señal): el abono en
    // efectivo ya quedó imputado a la venta.
    const caja = cajaDeVerdad(30000);
    caja.comprobarCuentas.mockResolvedValueOnce(undefined);
    const { encargo, caso } = armarRetiro(caja);
    await expect(caso.execute({ id: encargo.id.toString(), medioPago: 'transferencia' })).rejects.toThrow(
      SinCuentaException,
    );

    const segundo = await caso.execute({ id: encargo.id.toString(), medioPago: 'efectivo' });

    expect(segundo.cobrado).toBe(20000);
    expect([...caja.cobros.values()].reduce((s, m) => s + m, 0)).toBe(30000);
    expect(encargo.estado).toBe('retirado');
  });

  it('el abono del mismo medio que el retiro se imputa con su clave, y el saldo es el total menos el abono', async () => {
    const caja = cajaDeVerdad(30000);
    const { encargo, caso } = armarRetiro(caja);

    await caso.execute({ id: encargo.id.toString(), medioPago: 'efectivo' });

    const id = encargo.id.toString();
    expect(Object.fromEntries(caja.cobros)).toEqual({
      [`encargo:${id}:cobro:efectivo`]: 10000,
      [`encargo:${id}:cobro`]: 20000,
    });
    expect(caja.registrarMovimiento.mock.calls.map(([m]) => [m.delta, m.medioPago])).toEqual([[-10000, 'efectivo']]);
  });
});

describe('RetirarEncargoUseCase · una cuenta elegida que no existe (flujos del 02-12)', () => {
  it('con una cuenta que no existe no sale ninguna venta, y el encargo queda como estaba', async () => {
    const caja = cajaDeVerdad(30000);
    const { encargo, caso, crearBorrador, emitir } = armarRetiro(caja);
    const noExiste = UniqueEntityId.crear().toString();

    await expect(
      caso.execute({ id: encargo.id.toString(), medioPago: 'efectivo', cuentaId: noExiste }),
    ).rejects.toThrow(SinCuentaException);

    expect(caja.comprobarCuentas).toHaveBeenCalledWith([], undefined, [noExiste]);
    expect(crearBorrador.execute).not.toHaveBeenCalled();
    expect(emitir.execute).not.toHaveBeenCalled();
    expect(caja.registrarCobro).not.toHaveBeenCalled();
    expect(encargo.estado).toBe('pendiente');
    expect(encargo.entregandoDesde).toBeNull();
  });

  it('con una cuenta que existe se entrega como siempre', async () => {
    const caja = cajaDeVerdad(30000);
    const { encargo, caso } = armarRetiro(caja);

    await caso.execute({ id: encargo.id.toString(), medioPago: 'efectivo', cuentaId: CUENTA_QUE_EXISTE });

    expect(encargo.estado).toBe('retirado');
  });
});

describe('AnularEncargoUseCase · la boleta del retiro ya salió (H2)', () => {
  function armarAnular(estado: EstadoComprobante | null) {
    const encargos = new EncargosEnMemoria();
    const encargo = encargoDeTreintaMil();
    void encargos.guardar(encargo);
    const caja = cajaDeVerdad(30000);
    const comprobantes = {
      buscarPorClave: jest.fn((clave: string) =>
        Promise.resolve(estado !== null && clave === `encargo:${encargo.id.toString()}` ? { estado } : null),
      ),
    };
    const caso = new AnularEncargoUseCase(encargos, caja, undefined, comprobantes as never);
    return { encargo, caja, caso };
  }

  it('con la boleta del retiro emitida, no se anula ni se devuelve el abono', async () => {
    const { encargo, caja, caso } = armarAnular(EstadoComprobante.EMITIDA);

    await expect(caso.execute(encargo.id.toString(), { devolverAbono: true, esAdmin: true })).rejects.toThrow(
      EncargoConBoletaEmitidaException,
    );

    expect(encargo.estado).toBe('pendiente');
    expect(caja.registrarMovimiento).not.toHaveBeenCalled();
  });

  it('un borrador que quedó a medias no frena la anulación', async () => {
    const { encargo, caso } = armarAnular(EstadoComprobante.BORRADOR);

    await caso.execute(encargo.id.toString(), { devolverAbono: false });

    expect(encargo.estado).toBe('anulado');
  });
});

describe('RetirarEncargoUseCase · desde otro local (H12)', () => {
  it('parado en otro local no se entrega, y no sale ninguna venta', async () => {
    const caja = cajaDeVerdad(30000);
    const { encargo, caso, crearBorrador } = armarRetiro(caja, encargoDeTreintaMil({ sucursalId: 'norte' }));

    await expect(
      caso.execute({ id: encargo.id.toString(), medioPago: 'efectivo', localDeLaSesion: 'centro' }),
    ).rejects.toThrow(EncargoDeOtroLocalException);
    expect(crearBorrador.execute).not.toHaveBeenCalled();

    // Desde su local, o desde "Todos los locales", sí.
    await caso.execute({ id: encargo.id.toString(), medioPago: 'efectivo', localDeLaSesion: null });
    expect(encargo.estado).toBe('retirado');
  });
});
