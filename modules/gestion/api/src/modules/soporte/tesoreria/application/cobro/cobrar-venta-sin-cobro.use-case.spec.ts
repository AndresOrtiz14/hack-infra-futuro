import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EstadoCobro } from '../../domain/value-objects/estado-cobro.vo';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { VentaSinCobro, VentasSinCobroPort } from '../ports/ventas-sin-cobro.port';
import { CobrarVentaSinCobroUseCase } from './cobrar-venta-sin-cobro.use-case';
import { RegistrarCobroInput, RegistrarCobroUseCase } from './registrar-cobro.use-case';
import { CobroRepository } from '../../domain/repositories/cobro.repository';
import {
  ClaveDeCobroDeOtraVentaException,
  CobroAnuladoException,
  VentaSinCobroNoEncontradaException,
} from '../../tesoreria.exceptions';

const VENTA = UniqueEntityId.crear().toString();
const CONSUMIDOR_FINAL = UniqueEntityId.crear().toString();

const pendiente = (extra: Partial<VentaSinCobro> = {}): VentaSinCobro => ({
  ventaId: VENTA,
  tipoDocumento: 'boleta',
  correlativo: 816,
  folio: 816,
  fecha: new Date('2026-11-28T12:00:00Z'),
  sucursalId: UniqueEntityId.crear().toString(),
  clienteId: CONSUMIDOR_FINAL,
  vendedor: 'María',
  total: 3290,
  cobrado: 1000,
  pendiente: 2290,
  delTurnoAbierto: true,
  seAnula: null,
  ...extra,
});

/** Un cobro ya guardado con esa clave, como lo devuelve el repositorio en el reintento. */
const cobroPrevio = (ventaId: string, estado = EstadoCobro.PAGADO) => ({
  id: UniqueEntityId.crear(),
  total: () => ({ pesos: 2290 }),
  estado,
  medioPago: MedioPago.desdeCodigo('efectivo'),
  imputaciones: [{ ventaId: UniqueEntityId.desde(ventaId), monto: { pesos: 2290 } }],
});

function armar(venta: VentaSinCobro | null, previo: unknown = null) {
  const buscar = jest.fn((_ventaId: string) => Promise.resolve(venta));
  const ventas = { listar: jest.fn(), buscar } as unknown as VentasSinCobroPort;
  const cobros = { buscarPorClave: jest.fn((_clave: string) => Promise.resolve(previo)) } as unknown as CobroRepository;
  const execute = jest.fn((_input: RegistrarCobroInput) => Promise.resolve({ id: 'cobro-1', total: 2290, estado: 'pagado' }));
  const registrar = { execute } as unknown as RegistrarCobroUseCase;
  return { uc: new CobrarVentaSinCobroUseCase(ventas, cobros, registrar), execute, buscar };
}

/**
 * COBRAR UNA VENTA QUE QUEDÓ SIN COBRO.
 *
 * El caso real: la boleta salió, la respuesta del cobro se perdió y el aviso
 * del navegador se podía borrar con "Ya estaba cobrada". Ahora se cobra contra
 * la bandeja del servidor, y lo que decide el monto y el cliente es la venta.
 */
describe('cobrar una venta que quedó sin cobro', () => {
  it('cobra lo que le FALTA, a nombre del cliente de la venta, con la clave del intento', async () => {
    const { uc, execute } = armar(pendiente());

    const r = await uc.execute({ ventaId: VENTA, medioPago: 'debito', claveIdempotencia: 'k-1' }, new Date('2026-11-28T20:00:00Z'));

    expect(execute).toHaveBeenCalledWith({
      claveIdempotencia: 'k-1',
      clienteId: CONSUMIDOR_FINAL,
      fecha: new Date('2026-11-28T20:00:00Z'),
      medioPago: 'debito',
      imputaciones: [{ ventaId: VENTA, monto: 2290, saldoPendiente: 2290 }],
    });
    expect(r).toEqual({ id: 'cobro-1', total: 2290, estado: 'pagado', ventaId: VENTA, medioPago: 'debito' });
  });

  it('la que ya no espera cobro (cobrada, con nota, de otro local) no se cobra de nuevo', async () => {
    const { uc, execute } = armar(null);

    await expect(uc.execute({ ventaId: VENTA, medioPago: 'efectivo', claveIdempotencia: 'k-1' })).rejects.toBeInstanceOf(
      VentaSinCobroNoEncontradaException,
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it('el reintento con la misma clave devuelve el cobro que ya entró, aunque la venta ya no esté en la bandeja', async () => {
    const { uc, execute, buscar } = armar(null, cobroPrevio(VENTA));

    const r = await uc.execute({ ventaId: VENTA, medioPago: 'efectivo', claveIdempotencia: 'k-1' });

    expect(r).toMatchObject({ total: 2290, estado: 'pagado', ventaId: VENTA, medioPago: 'efectivo' });
    expect(buscar).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it('una clave de otro cobro no hace pasar esta venta por cobrada', async () => {
    const { uc } = armar(pendiente(), cobroPrevio(UniqueEntityId.crear().toString()));

    await expect(uc.execute({ ventaId: VENTA, medioPago: 'efectivo', claveIdempotencia: 'k-1' })).rejects.toBeInstanceOf(
      ClaveDeCobroDeOtraVentaException,
    );
  });

  it('si ese cobro se anuló, no se contesta que entró', async () => {
    const { uc } = armar(pendiente(), cobroPrevio(VENTA, EstadoCobro.ANULADO));

    await expect(uc.execute({ ventaId: VENTA, medioPago: 'efectivo', claveIdempotencia: 'k-1' })).rejects.toBeInstanceOf(
      CobroAnuladoException,
    );
  });
});
