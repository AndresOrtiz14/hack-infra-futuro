import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { VentaSinCobro, VentasSinCobroPort } from '../ports/ventas-sin-cobro.port';
import { ConfirmacionDeIdentidadPort } from '../ports/confirmacion-de-identidad.port';
import { AbonarCuentaCorrienteInput, AbonarCuentaCorrienteUseCase } from '../cuenta-corriente/abonar-cuenta-corriente.use-case';
import { DejarCobradaEnSuDiaUseCase } from './dejar-cobrada-en-su-dia.use-case';
import {
  ClaveIncorrectaException,
  VentaSinCobroDelTurnoAbiertoException,
  VentaSinCobroNoEncontradaException,
} from '../../tesoreria.exceptions';

const VENTA = UniqueEntityId.crear().toString();
const CONSUMIDOR_FINAL = UniqueEntityId.crear().toString();
const CLAVE_DEL_ADMIN = 'clave-del-admin';
const AHORA = new Date('2026-11-29T12:00:00Z');

/** El ticket interno N° 44 del 17-08: $4.900 que nunca tuvieron su cobro. */
const deAgosto = (extra: Partial<VentaSinCobro> = {}): VentaSinCobro => ({
  ventaId: VENTA,
  tipoDocumento: 'ticket',
  correlativo: 44,
  folio: null,
  fecha: new Date('2026-08-17T21:42:00Z'),
  sucursalId: UniqueEntityId.crear().toString(),
  clienteId: CONSUMIDOR_FINAL,
  vendedor: 'María',
  total: 4900,
  cobrado: 0,
  pendiente: 4900,
  delTurnoAbierto: false,
  seAnula: null,
  ...extra,
});

function armar(venta: VentaSinCobro | null) {
  const ventas = { listar: jest.fn(), buscar: jest.fn(() => Promise.resolve(venta)) } as unknown as VentasSinCobroPort;
  const identidad: ConfirmacionDeIdentidadPort = { confirmar: (clave) => Promise.resolve(clave === CLAVE_DEL_ADMIN) };
  const execute = jest.fn((_input: AbonarCuentaCorrienteInput) => Promise.resolve());
  const abonar = { execute } as unknown as AbonarCuentaCorrienteUseCase;
  return { uc: new DejarCobradaEnSuDiaUseCase(ventas, identidad, abonar), execute };
}

/**
 * "SE COBRÓ EN SU DÍA": la venta de un turno ya cerrado queda saldada en la
 * cuenta de su cliente sin que entre plata a la caja de hoy.
 */
describe('dejar como cobrada en su día una venta sin cobro', () => {
  it('abona lo que le falta en la cuenta de su cliente, con la referencia de la venta, y no toca ninguna caja', async () => {
    const { uc, execute } = armar(deAgosto());

    const salida = await uc.execute({ ventaId: VENTA, clave: CLAVE_DEL_ADMIN, motivo: ' Se cobró y no se registró ' }, AHORA);

    expect(execute).toHaveBeenCalledWith({
      clienteId: CONSUMIDOR_FINAL,
      monto: 4900,
      origen: 'ajuste',
      referenciaId: `en-su-dia:${VENTA}`,
      fecha: AHORA,
    });
    expect(salida).toEqual({ ventaId: VENTA, pendiente: 4900, motivo: 'Se cobró y no se registró' });
  });

  it('a la que se cobró a medias le salda solo lo que falta', async () => {
    const { uc, execute } = armar(deAgosto({ total: 5000, cobrado: 2000, pendiente: 3000 }));

    await uc.execute({ ventaId: VENTA, clave: CLAVE_DEL_ADMIN, motivo: 'Pagó el resto ese día' }, AHORA);

    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ monto: 3000 }));
  });

  it('sin la clave de un administrador no salda nada', async () => {
    const { uc, execute } = armar(deAgosto());

    await expect(uc.execute({ ventaId: VENTA, motivo: 'Se cobró' }, AHORA)).rejects.toBeInstanceOf(ClaveIncorrectaException);
    await expect(uc.execute({ ventaId: VENTA, clave: 'la-del-cajero', motivo: 'Se cobró' }, AHORA)).rejects.toBeInstanceOf(
      ClaveIncorrectaException,
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it('la venta del turno abierto no sale por acá: si se cobró hoy, se registra el cobro', async () => {
    const { uc, execute } = armar(deAgosto({ delTurnoAbierto: true }));

    await expect(uc.execute({ ventaId: VENTA, clave: CLAVE_DEL_ADMIN, motivo: 'Se cobró' }, AHORA)).rejects.toBeInstanceOf(
      VentaSinCobroDelTurnoAbiertoException,
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it('la que ya no espera cobro (o es de otro local) no existe para la bandeja', async () => {
    const { uc, execute } = armar(null);

    await expect(uc.execute({ ventaId: VENTA, clave: CLAVE_DEL_ADMIN, motivo: 'Se cobró' }, AHORA)).rejects.toBeInstanceOf(
      VentaSinCobroNoEncontradaException,
    );
    expect(execute).not.toHaveBeenCalled();
  });
});
