import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Encargo } from '../../domain/entities/encargo.entity';
import { EncargoRepository } from '../../domain/repositories/encargo.repository';
import { CajaDeEncargoPort } from '../ports/caja-de-encargo.port';
import { EncargoYaAnuladoException } from '../../domain/entities/encargo.entity';
import { ClaveDeAdminIncorrectaException } from '../mostrador/autorizar-descuento.use-case';
import {
  AbonarEncargoUseCase,
  AnularEncargoUseCase,
  EncargoDeOtroLocalException,
  ListarEncargosUseCase,
  RetirarEncargoUseCase,
  TomarEncargoUseCase,
} from './encargo.use-cases';
import { CrearComprobanteBorradorUseCase } from '../comprobante/crear-comprobante-borrador.use-case';
import { InMemoryComprobanteVentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';

/**
 * ENTREGAR UN ENCARGO ES TODO O NADA.
 *
 * Antes el encargo quedaba "retirado" antes de cobrar el saldo: si el cobro
 * fallaba, la torta salía sin la plata en la caja y el reintento chocaba con
 * "ya retirado".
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

describe('RetirarEncargoUseCase · todo o nada', () => {
  const ventaId = UniqueEntityId.crear().toString();

  function armar() {
    const encargos = new EncargosEnMemoria();
    const encargo = Encargo.tomar({
      clienteId: UniqueEntityId.crear().toString(),
      fechaRetiro: new Date(2026, 9, 24),
      items: [
        { productoId: null, descripcion: 'Torta', cantidad: 1, precioUnitario: Money.desdePesos(35000) },
      ],
      senia: 10000,
    });
    void encargos.guardar(encargo);
    const crearBorrador = { execute: jest.fn(() => Promise.resolve({ id: ventaId })) };
    const emitir = { execute: jest.fn(() => Promise.resolve({ correlativo: 1 })) };
    const consultar = { execute: jest.fn(() => Promise.resolve({ totales: { total: 35000 } })) };
    const caja = {
      registrarCobro: jest.fn((_: Parameters<CajaDeEncargoPort['registrarCobro']>[0]) => Promise.resolve()),
      registrarMovimiento: jest.fn((_: Parameters<CajaDeEncargoPort['registrarMovimiento']>[0]) => Promise.resolve()),
    };
    const caso = new RetirarEncargoUseCase(
      encargos,
      crearBorrador as never,
      emitir as never,
      consultar as never,
      caja,
    );
    return { encargos, encargo, caso, caja, crearBorrador, emitir };
  }

  it('si el cobro falla, el encargo NO queda retirado y el reintento lo entrega', async () => {
    const { encargos, encargo, caso, caja } = armar();
    caja.registrarCobro.mockRejectedValueOnce(new Error('se cortó la señal'));

    await expect(caso.execute({ id: encargo.id.toString(), medioPago: 'efectivo' })).rejects.toThrow(
      'se cortó la señal',
    );
    expect((await encargos.buscarPorId(encargo.id))?.estado).toBe('pendiente');

    const segundo = await caso.execute({ id: encargo.id.toString(), medioPago: 'efectivo' });

    expect(segundo).toEqual({ ventaId, cobrado: 25000 });
    expect((await encargos.buscarPorId(encargo.id))?.estado).toBe('retirado');
  });

  it('el cobro lleva su clave: el reintento no le cobra dos veces', async () => {
    const { encargo, caso, caja } = armar();

    await caso.execute({ id: encargo.id.toString(), medioPago: 'debito' });

    expect(caja.registrarCobro).toHaveBeenCalledWith(
      expect.objectContaining({ claveIdempotencia: `encargo:${encargo.id.toString()}:cobro`, monto: 35000 }),
    );
    expect(caja.registrarMovimiento).toHaveBeenCalledWith(
      expect.objectContaining({ delta: -10000, referenciaId: `encargo:${encargo.id.toString()}:senia-aplicada` }),
    );
  });

  it('el reintento de uno ya entregado contesta lo mismo sin emitir ni cobrar de nuevo', async () => {
    const { encargo, caso, caja, emitir } = armar();
    await caso.execute({ id: encargo.id.toString(), medioPago: 'efectivo' });
    caja.registrarCobro.mockClear();
    emitir.execute.mockClear();

    const otraVez = await caso.execute({ id: encargo.id.toString(), medioPago: 'efectivo' });

    expect(otraVez).toEqual({ ventaId, cobrado: 25000 });
    expect(emitir.execute).not.toHaveBeenCalled();
    expect(caja.registrarCobro).not.toHaveBeenCalled();
  });

  it('un encargo anulado choca ANTES de sacar la boleta', async () => {
    const { encargos, encargo, caso, crearBorrador } = armar();
    encargo.anular();
    await encargos.guardar(encargo);

    await expect(caso.execute({ id: encargo.id.toString(), medioPago: 'efectivo' })).rejects.toThrow(
      'no puede pasar a retirado',
    );
    expect(crearBorrador.execute).not.toHaveBeenCalled();
  });
});

describe('RetirarEncargoUseCase · el IVA de cada producto', () => {
  it('el producto exento sale exento, y lo hecho a pedido con 19%', async () => {
    const encargos = new EncargosEnMemoria();
    const exento = UniqueEntityId.crear();
    const encargo = Encargo.tomar({
      clienteId: UniqueEntityId.crear().toString(),
      fechaRetiro: new Date(2026, 9, 24),
      items: [
        { productoId: exento, descripcion: 'Huevos', cantidad: 30, precioUnitario: Money.desdePesos(200) },
        { productoId: null, descripcion: 'Torta', cantidad: 1, precioUnitario: Money.desdePesos(20000) },
      ],
    });
    await encargos.guardar(encargo);
    const crearBorrador = { execute: jest.fn((_: { lineas: Array<{ tasaIva: string }> }) => Promise.resolve({ id: UniqueEntityId.crear().toString() })) };
    const tasas = { tasasDe: jest.fn(() => Promise.resolve(new Map([[exento.toString(), '0']]))) };
    const caso = new RetirarEncargoUseCase(
      encargos,
      crearBorrador as never,
      { execute: jest.fn(() => Promise.resolve({ correlativo: 1 })) } as never,
      { execute: jest.fn(() => Promise.resolve(null)) } as never,
      undefined,
      tasas,
    );

    await caso.execute({ id: encargo.id.toString() });

    const lineas = crearBorrador.execute.mock.calls[0][0].lineas;
    expect(lineas.map((l) => l.tasaIva)).toEqual(['0', '19']);
  });
});

describe('AbonarEncargoUseCase · otro abono', () => {
  function armar() {
    const encargos = new EncargosEnMemoria();
    const encargo = Encargo.tomar({
      clienteId: UniqueEntityId.crear().toString(),
      fechaRetiro: new Date(2026, 9, 24),
      items: [{ productoId: null, descripcion: 'Torta', cantidad: 1, precioUnitario: Money.desdePesos(35000) }],
      senia: 10000,
    });
    void encargos.guardar(encargo);
    const caja = {
      registrarCobro: jest.fn(() => Promise.resolve()),
      registrarMovimiento: jest.fn((_: Parameters<CajaDeEncargoPort['registrarMovimiento']>[0]) => Promise.resolve()),
    };
    return { encargos, encargo, caja, caso: new AbonarEncargoUseCase(encargos, caja) };
  }

  it('suma el abono, baja lo que falta y mete la plata a la caja del medio', async () => {
    const { encargo, caja, caso } = armar();

    const r = await caso.execute({ id: encargo.id.toString(), monto: 10000, medioPago: 'transferencia', claveIdempotencia: 'k1' });

    expect(r).toEqual({ senia: 20000, saldo: 15000 });
    expect(caja.registrarMovimiento).toHaveBeenCalledWith(
      expect.objectContaining({ delta: 10000, medioPago: 'transferencia', referenciaId: `encargo:${encargo.id.toString()}:abono:k1` }),
    );
  });

  it('el reintento con la misma clave no lo suma dos veces', async () => {
    const { encargo, encargos, caso } = armar();

    await caso.execute({ id: encargo.id.toString(), monto: 10000, claveIdempotencia: 'k1' });
    const r = await caso.execute({ id: encargo.id.toString(), monto: 10000, claveIdempotencia: 'k1' });

    expect(r.senia).toBe(20000);
    expect((await encargos.buscarPorId(encargo.id))?.saldo.pesos).toBe(15000);
  });

  it('no deja abonar más de lo que falta', async () => {
    const { encargo, caso, caja } = armar();

    await expect(
      caso.execute({ id: encargo.id.toString(), monto: 30000, claveIdempotencia: 'k1' }),
    ).rejects.toThrow('le faltan $25.000');
    expect(caja.registrarMovimiento).not.toHaveBeenCalled();
  });
});

/**
 * EL ABONO NO QUEDA SUMADO SIN PLATA (revisión del 28-11). Con un medio sin
 * cuenta, el abono se sumaba al encargo y la plata no entraba; la cajera
 * cambiaba a efectivo, la pantalla sacaba otra clave y el encargo terminaba
 * con $20.000 sumados y la caja con $10.000.
 */
describe('AbonarEncargoUseCase · el abono y la caja dicen lo mismo', () => {
  function armar() {
    const encargos = new EncargosEnMemoria();
    const encargo = Encargo.tomar({
      clienteId: UniqueEntityId.crear().toString(),
      fechaRetiro: new Date(2026, 10, 28),
      items: [{ productoId: null, descripcion: 'Torta', cantidad: 1, precioUnitario: Money.desdePesos(40000) }],
      senia: 10000,
      medioDelAbono: 'efectivo',
    });
    void encargos.guardar(encargo);
    const enLaCaja: Array<{ delta: number; medioPago?: string }> = [];
    const sinCuenta = new Set<string>(['debito']);
    const caja: CajaDeEncargoPort = {
      comprobarCuentas: (medios) => {
        const falta = medios.find((m) => sinCuenta.has(m));
        return falta === undefined ? Promise.resolve() : Promise.reject(new Error(`El medio ${falta} no tiene cuenta en este local`));
      },
      registrarMovimiento: (m) => {
        if (sinCuenta.has(m.medioPago ?? 'efectivo')) return Promise.reject(new Error(`El medio ${m.medioPago} no tiene cuenta en este local`));
        enLaCaja.push({ delta: m.delta, medioPago: m.medioPago });
        return Promise.resolve();
      },
      registrarCobro: () => Promise.resolve(),
    };
    return { encargos, encargo, caja, enLaCaja, caso: new AbonarEncargoUseCase(encargos, caja) };
  }

  it('con un medio sin cuenta no se suma, y al cambiar a efectivo se suma una sola vez', async () => {
    const { encargos, encargo, enLaCaja, caso } = armar();
    const id = encargo.id.toString();

    await expect(caso.execute({ id, monto: 10000, medioPago: 'debito', claveIdempotencia: 'k-debito' })).rejects.toThrow(
      /no tiene cuenta/,
    );
    expect((await encargos.buscarPorId(encargo.id))?.senia.pesos).toBe(10000);

    // La pantalla cambia de medio y saca otra clave.
    await caso.execute({ id, monto: 10000, medioPago: 'efectivo', claveIdempotencia: 'k-efectivo' });

    const final = await encargos.buscarPorId(encargo.id);
    expect(final?.senia.pesos).toBe(20000);
    expect(enLaCaja.reduce((suma, m) => suma + m.delta, 0)).toBe(10000);
  });

  it('si la plata no entra a la caja, el abono se saca del encargo', async () => {
    const { encargos, encargo, caja, caso } = armar();
    caja.registrarMovimiento = () => Promise.reject(new Error('se cortó la conexión con la base'));

    await expect(
      caso.execute({ id: encargo.id.toString(), monto: 5000, medioPago: 'efectivo', claveIdempotencia: 'k1' }),
    ).rejects.toThrow('se cortó');

    const final = await encargos.buscarPorId(encargo.id);
    expect(final?.senia.pesos).toBe(10000);
    expect(final?.saldo.pesos).toBe(30000);
    expect(final?.abonoPorMedio).toEqual({ efectivo: 10000 });
    expect(final?.clavesDeAbono).toEqual([]);
  });
});

/**
 * "¿LE DEVOLVISTE EL ABONO?" (24-10-2026). Antes el abono quedaba en la caja y
 * había que sacarlo a mano; el que se olvidaba cerraba con plata de más.
 */
describe('AnularEncargoUseCase · qué pasa con el abono', () => {
  function armar(medioDelAbono: string | null = 'efectivo') {
    const encargos = new EncargosEnMemoria();
    const encargo = Encargo.tomar({
      clienteId: UniqueEntityId.crear().toString(),
      fechaRetiro: new Date(2026, 9, 24),
      items: [{ productoId: null, descripcion: 'Torta', cantidad: 1, precioUnitario: Money.desdePesos(35000) }],
      senia: 10000,
      medioDelAbono,
    });
    void encargos.guardar(encargo);
    const caja = {
      registrarCobro: jest.fn((_: Parameters<CajaDeEncargoPort['registrarCobro']>[0]) => Promise.resolve()),
      registrarMovimiento: jest.fn((_: Parameters<CajaDeEncargoPort['registrarMovimiento']>[0]) => Promise.resolve()),
    };
    return { encargos, encargo, caja, caso: new AnularEncargoUseCase(encargos, caja) };
  }

  it('si se lo devolvió, el abono sale de la caja solo, con el medio con que entró', async () => {
    const { encargo, caja, caso } = armar('debito');
    const r = await caso.execute(encargo.id.toString(), { devolverAbono: true });
    expect(r).toEqual({ senia: 10000, abonoDevuelto: true, devuelto: 10000 });
    expect(caja.registrarMovimiento).toHaveBeenCalledTimes(1);
    expect(caja.registrarMovimiento.mock.calls[0][0]).toMatchObject({
      delta: -10000,
      medioPago: 'debito',
      referenciaId: `encargo:${encargo.id.toString()}:abono-devuelto:debito`,
    });
    expect(encargo.estado).toBe('anulado');
  });

  it('si el negocio se queda con el abono, no sale nada de la caja', async () => {
    const { encargo, caja, caso } = armar();
    const r = await caso.execute(encargo.id.toString(), { devolverAbono: false });
    expect(r).toEqual({ senia: 10000, abonoDevuelto: false, devuelto: 0 });
    expect(caja.registrarMovimiento).not.toHaveBeenCalled();
  });

  it('el abono de antes, sin el medio anotado, sale con el medio que dice la pantalla', async () => {
    const { encargo, caja, caso } = armar(null);
    await caso.execute(encargo.id.toString(), { devolverAbono: true, medioPago: 'transferencia' });
    expect(caja.registrarMovimiento.mock.calls[0][0]).toMatchObject({ delta: -10000, medioPago: 'transferencia' });
  });

  it('una pantalla de antes, que no pregunta, deja todo como estaba', async () => {
    const { encargo, caja, caso } = armar();
    expect(await caso.execute(encargo.id.toString())).toEqual({ senia: 10000, abonoDevuelto: null, devuelto: 0 });
    expect(caja.registrarMovimiento).not.toHaveBeenCalled();
  });

  it('si la plata no sale de la caja, el encargo vuelve a estar abierto', async () => {
    // Antes quedaba anulado con el abono adentro de la caja, y fuera de la lista.
    const { encargos, encargo, caja, caso } = armar();
    caja.registrarMovimiento.mockRejectedValueOnce(new Error('se cortó la señal'));
    await expect(caso.execute(encargo.id.toString(), { devolverAbono: true })).rejects.toThrow('se cortó la señal');
    expect((await encargos.buscarPorId(encargo.id))?.estado).toBe('pendiente');
  });

  it('parado en otro local no se anula: el abono está en la caja de su local', async () => {
    const { caja } = armar();
    const conLocal = Encargo.desdePersistencia(
      {
        clienteId: UniqueEntityId.crear(),
        fechaRetiro: new Date(2026, 9, 24),
        items: [{ productoId: null, descripcion: 'Torta', cantidad: 1, precioUnitario: Money.desdePesos(35000) }],
        senia: Money.desdePesos(10000),
        estado: 'pendiente',
        notas: null,
        documentoId: null,
        abonoPorMedio: { efectivo: 10000 },
        sucursalId: 'norte',
      },
      UniqueEntityId.crear(),
    );
    const encargos = new EncargosEnMemoria();
    await encargos.guardar(conLocal);
    const anular = new AnularEncargoUseCase(encargos, caja);
    const id = conLocal.id.toString();
    await expect(anular.execute(id, { devolverAbono: true, localDeLaSesion: 'centro' })).rejects.toThrow(
      EncargoDeOtroLocalException,
    );
    expect(conLocal.estado).toBe('pendiente');
    expect(caja.registrarMovimiento).not.toHaveBeenCalled();
    // Desde su local, o desde "Todos los locales", sí; y la plata sale de la caja de su local.
    await anular.execute(id, { devolverAbono: true, localDeLaSesion: null });
    expect(caja.registrarMovimiento.mock.calls[0][0]).toMatchObject({ delta: -10000, sucursalId: 'norte' });
  });

  it('un encargo ya retirado no se anula, y la plata no sale', async () => {
    const { encargo, caja, caso } = armar();
    encargo.retirar(UniqueEntityId.crear().toString());
    await expect(caso.execute(encargo.id.toString(), { devolverAbono: true })).rejects.toThrow();
    expect(caja.registrarMovimiento).not.toHaveBeenCalled();
  });
});

describe('RetirarEncargoUseCase · el abono que pasa de la venta (24-10-2026)', () => {
  it('una promoción dejó la venta más barata que el abono: se entrega, y lo que sobra se devuelve con su medio', async () => {
    // Antes se le imputaba el abono entero (más que la venta) y no se podía entregar.
    const encargos = new EncargosEnMemoria();
    const encargo = Encargo.tomar({
      clienteId: UniqueEntityId.crear().toString(),
      fechaRetiro: new Date(2026, 9, 24),
      items: [{ productoId: null, descripcion: 'Torta', cantidad: 1, precioUnitario: Money.desdePesos(35000) }],
      senia: 35000,
      medioDelAbono: 'debito',
    });
    await encargos.guardar(encargo);
    const caja = {
      registrarCobro: jest.fn((_: Parameters<CajaDeEncargoPort['registrarCobro']>[0]) => Promise.resolve()),
      registrarMovimiento: jest.fn((_: Parameters<CajaDeEncargoPort['registrarMovimiento']>[0]) => Promise.resolve()),
    };
    const caso = new RetirarEncargoUseCase(
      encargos,
      { execute: jest.fn(() => Promise.resolve({ id: UniqueEntityId.crear().toString() })) } as never,
      { execute: jest.fn(() => Promise.resolve({ correlativo: 1 })) } as never,
      { execute: jest.fn(() => Promise.resolve({ totales: { total: 30000 } })) } as never,
      caja,
    );

    const r = await caso.execute({ id: encargo.id.toString(), medioPago: 'efectivo' });

    expect(r.sobrante).toBe(5000);
    const cobrado = caja.registrarCobro.mock.calls.reduce((suma, [c]) => suma + c.monto, 0);
    expect(cobrado).toBe(30000);
    expect(caja.registrarMovimiento.mock.calls.map(([m]) => [m.delta, m.medioPago])).toEqual([
      [-30000, 'debito'],
      [-5000, 'debito'],
    ]);
    expect(encargo.estado).toBe('retirado');
  });
});

describe('AnularEncargoUseCase · una sola vez, y con clave para devolver (24-10-2026)', () => {
  function armar(claveBuena = 'jefe') {
    const encargos = new EncargosEnMemoria();
    const encargo = Encargo.tomar({
      clienteId: UniqueEntityId.crear().toString(),
      fechaRetiro: new Date(2026, 9, 24),
      items: [{ productoId: null, descripcion: 'Torta', cantidad: 1, precioUnitario: Money.desdePesos(35000) }],
      senia: 10000,
      medioDelAbono: 'efectivo',
    });
    void encargos.guardar(encargo);
    const caja = {
      registrarCobro: jest.fn((_: Parameters<CajaDeEncargoPort['registrarCobro']>[0]) => Promise.resolve()),
      registrarMovimiento: jest.fn((_: Parameters<CajaDeEncargoPort['registrarMovimiento']>[0]) => Promise.resolve()),
    };
    const claves = { confirmar: jest.fn((c: string) => Promise.resolve(c === claveBuena)) };
    return { encargo, caja, claves, caso: new AnularEncargoUseCase(encargos, caja, claves) };
  }

  it('anulado quedándose con el abono, no se vuelve a anular devolviéndolo', async () => {
    // Antes la segunda anulación sacaba la plata de la caja sin bitácora.
    const { encargo, caja, caso } = armar();
    await caso.execute(encargo.id.toString(), { devolverAbono: false, esAdmin: true });
    await expect(caso.execute(encargo.id.toString(), { devolverAbono: true, esAdmin: true })).rejects.toThrow(
      EncargoYaAnuladoException,
    );
    expect(caja.registrarMovimiento).not.toHaveBeenCalled();
  });

  it('el reintento de la misma anulación contesta lo mismo, y la plata sale una vez por su referencia', async () => {
    const { encargo, caja, caso } = armar();
    const primero = await caso.execute(encargo.id.toString(), { devolverAbono: true, esAdmin: true });
    const reintento = await caso.execute(encargo.id.toString(), { devolverAbono: true, esAdmin: true });
    expect(reintento).toEqual(primero);
    const referencias = caja.registrarMovimiento.mock.calls.map(([m]) => m.referenciaId);
    expect(new Set(referencias).size).toBe(1);
  });

  it('devolver el abono pide la clave de un administrador a quien no lo es', async () => {
    const { encargo, caja, caso } = armar();
    await expect(caso.execute(encargo.id.toString(), { devolverAbono: true, esAdmin: false, clave: 'otra' })).rejects.toThrow(
      ClaveDeAdminIncorrectaException,
    );
    expect(encargo.estado).toBe('pendiente');
    expect(caja.registrarMovimiento).not.toHaveBeenCalled();
    await caso.execute(encargo.id.toString(), { devolverAbono: true, esAdmin: false, clave: 'jefe' });
    expect(caja.registrarMovimiento).toHaveBeenCalledTimes(1);
  });

  it('quedarse con el abono no mueve plata: no pide clave', async () => {
    const { encargo, claves, caso } = armar();
    await caso.execute(encargo.id.toString(), { devolverAbono: false, esAdmin: false });
    expect(claves.confirmar).not.toHaveBeenCalled();
    expect(encargo.estado).toBe('anulado');
  });
});

describe('ListarEncargosUseCase · el abono sin medio (24-10-2026)', () => {
  it('dice cuánto del abono no se sabe con qué entró, para preguntarlo al devolver', async () => {
    const encargos = new EncargosEnMemoria();
    const datos = {
      clienteId: UniqueEntityId.crear().toString(),
      fechaRetiro: new Date(2026, 9, 24),
      items: [{ productoId: null, descripcion: 'Torta', cantidad: 1, precioUnitario: Money.desdePesos(35000) }],
      senia: 10000,
    };
    await encargos.guardar(Encargo.tomar({ ...datos, medioDelAbono: null }));
    await encargos.guardar(Encargo.tomar({ ...datos, medioDelAbono: 'transferencia' }));
    const lista = await new ListarEncargosUseCase(encargos).execute();
    expect(lista.map((e) => e.abonoSinMedio).sort()).toEqual([0, 10000]);
  });
});

/**
 * LA SEÑA SIEMPRE ENTRA A UNA CAJA (auditoría del front 12-11-2026, S1). Una
 * torta de $60.000 se entregó con la venta pagada y $0 en la caja: la seña se
 * había anotado sin medio, no entró a ninguna caja y al entregar se descontó
 * como ya cobrada.
 */
describe('TomarEncargoUseCase · la seña entra a una caja', () => {
  const tomar = (caja: CajaDeEncargoPort, encargos = new EncargosEnMemoria()) => ({
    encargos,
    caso: new TomarEncargoUseCase(encargos, caja),
  });
  const pedido = (cambios: Record<string, unknown> = {}) => ({
    clienteId: UniqueEntityId.crear().toString(),
    fechaRetiro: '2026-11-15',
    items: [{ productoId: null, descripcion: 'Torta', cantidad: 1, precioUnitario: 60000 }],
    senia: 20000,
    ...cambios,
  });
  const cajaQueAnota = () => {
    const movimientos: Array<Parameters<CajaDeEncargoPort['registrarMovimiento']>[0]> = [];
    const caja: CajaDeEncargoPort = {
      registrarMovimiento: (m) => {
        movimientos.push(m);
        return Promise.resolve();
      },
      comprobarCuentas: () => Promise.resolve(),
      registrarCobro: () => Promise.resolve(),
    };
    return { caja, movimientos };
  };

  it('sin medio ni cuenta, la seña entra como efectivo a la caja del medio', async () => {
    const { caja, movimientos } = cajaQueAnota();

    await tomar(caja).caso.execute(pedido());

    expect(movimientos).toEqual([expect.objectContaining({ delta: 20000, medioPago: 'efectivo', cuentaId: undefined })]);
  });

  it('con el medio elegido, entra con ese medio', async () => {
    const { caja, movimientos } = cajaQueAnota();

    await tomar(caja).caso.execute(pedido({ medioPago: 'debito' }));

    expect(movimientos.map((m) => m.medioPago)).toEqual(['debito']);
  });

  it('si el medio no tiene a dónde ir, el encargo no se toma: no queda una seña sin plata', async () => {
    const { caja, movimientos } = cajaQueAnota();
    caja.comprobarCuentas = () => Promise.reject(new Error('El medio efectivo no tiene cuenta en este local'));
    const { caso, encargos } = tomar(caja);

    await expect(caso.execute(pedido())).rejects.toThrow(/no tiene cuenta/);

    expect(encargos.filas.size).toBe(0);
    expect(movimientos).toHaveLength(0);
  });
});

/**
 * CON PROMOCIÓN, EL SALDO QUE SE COBRA ES EL DE LA BOLETA (revisión del 28-11).
 * Encargo de $30.000 con $10.000 de abono y una promo que deja la boleta en
 * $27.000: la pantalla decía "Cobrar $20.000", la caja esperaba $17.000 y el
 * cliente pagaba $3.000 de más. Y la respuesta del retiro decía `cobrado:
 * 20000`, así que la pantalla nunca se enteraba del real.
 */
describe('RetirarEncargoUseCase · el saldo de la boleta, con su promo', () => {
  function armar() {
    const encargos = new EncargosEnMemoria();
    const producto = UniqueEntityId.crear();
    const encargo = Encargo.tomar({
      clienteId: UniqueEntityId.crear().toString(),
      fechaRetiro: new Date(2026, 10, 28),
      items: [{ productoId: producto, descripcion: 'Torta', cantidad: 1, precioUnitario: Money.desdePesos(30000) }],
      senia: 10000,
      medioDelAbono: 'efectivo',
    });
    void encargos.guardar(encargo);
    const comprobantes = new InMemoryComprobanteVentaRepository();
    const promociones = {
      rebajasPara: jest.fn(() => Promise.resolve([{ indice: 0, descuento: 3000, nombre: 'Torta del mes' }])),
    };
    const borrador = new CrearComprobanteBorradorUseCase(comprobantes, promociones);
    const caja = {
      registrarCobro: jest.fn((_: Parameters<CajaDeEncargoPort['registrarCobro']>[0]) => Promise.resolve()),
      registrarMovimiento: jest.fn((_: Parameters<CajaDeEncargoPort['registrarMovimiento']>[0]) => Promise.resolve()),
    };
    // Lo que contesta la venta emitida: el total de la boleta, con la promo.
    const consultar = { execute: jest.fn(() => Promise.resolve({ totales: { total: 27000 } })) };
    const caso = new RetirarEncargoUseCase(
      encargos,
      borrador,
      { execute: jest.fn(() => Promise.resolve({ correlativo: 1 })) } as never,
      consultar as never,
      caja,
    );
    return { encargo, caso, caja, comprobantes };
  }

  it('antes de cobrar dice el saldo de la boleta, sin guardar ninguna venta', async () => {
    const { encargo, caso, comprobantes } = armar();

    const saldo = await caso.saldoDelRetiro({ id: encargo.id.toString(), tipoDocumento: 'boleta' });

    expect(saldo).toEqual({ total: 27000, abono: 10000, saldo: 17000, sobrante: 0 });
    expect((await comprobantes.listar()).items).toHaveLength(0);
  });

  it('el retiro contesta lo que se cobró de verdad, y eso es lo que entra a la caja', async () => {
    const { encargo, caso, caja } = armar();

    const r = await caso.execute({ id: encargo.id.toString(), medioPago: 'efectivo' });

    expect(r.cobrado).toBe(17000);
    const cobros = caja.registrarCobro.mock.calls.reduce((suma, [c]) => suma + c.monto, 0);
    const movimientos = caja.registrarMovimiento.mock.calls.reduce((suma, [m]) => suma + m.delta, 0);
    expect(cobros + movimientos).toBe(17000);
    // El reintento de uno ya entregado contesta lo mismo.
    expect((await caso.execute({ id: encargo.id.toString(), medioPago: 'efectivo' })).cobrado).toBe(17000);
  });
});
