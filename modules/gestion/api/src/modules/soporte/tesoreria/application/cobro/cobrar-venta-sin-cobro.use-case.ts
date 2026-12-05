import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CobroRepository } from '../../domain/repositories/cobro.repository';
import { VentasSinCobroPort } from '../ports/ventas-sin-cobro.port';
import { RegistrarCobroOutput, RegistrarCobroUseCase } from './registrar-cobro.use-case';
import {
  ClaveDeCobroDeOtraVentaException,
  CobroAnuladoException,
  VentaSinCobroNoEncontradaException,
} from '../../tesoreria.exceptions';

export interface CobrarVentaSinCobroInput {
  ventaId: string;
  medioPago: string;
  /** La clave de ESTE intento: el reintento con la misma devuelve el mismo cobro. */
  claveIdempotencia: string;
}

export interface CobrarVentaSinCobroOutput extends RegistrarCobroOutput {
  ventaId: string;
  medioPago: string;
}

/**
 * COBRA UNA VENTA QUE QUEDÓ EMITIDA SIN COBRO, POR LO QUE LE FALTA.
 *
 * Es el mismo cobro de siempre (`RegistrarCobroUseCase`, con su clave de
 * intento), pero con los datos que pone el SERVIDOR: el cliente es el de la
 * venta y el monto es lo que le falta según la bandeja, no lo que diga la
 * pantalla. Sirve para los dos casos del mostrador: "se cobró y la plata está
 * en el cajón" y "el cliente vuelve a pagar". En los dos, desde acá el cierre
 * espera esa plata.
 */
export class CobrarVentaSinCobroUseCase {
  constructor(
    private readonly ventas: VentasSinCobroPort,
    private readonly cobros: CobroRepository,
    private readonly registrar: RegistrarCobroUseCase,
  ) {}

  async execute(input: CobrarVentaSinCobroInput, ahora: Date = new Date()): Promise<CobrarVentaSinCobroOutput> {
    // EL REINTENTO PRIMERO. Si esta clave ya cobró la venta, la venta ya no
    // está en la bandeja: buscarla primero respondería "no está pendiente" al
    // mismo cobro preguntando de nuevo por una respuesta que se perdió.
    const clave = input.claveIdempotencia.trim();
    const previo = clave === '' ? null : await this.cobros.buscarPorClave(clave);
    if (previo !== null) {
      if (previo.estado.esAnulado()) throw new CobroAnuladoException(previo.id.toString());
      const ventaId = UniqueEntityId.desde(input.ventaId);
      if (!previo.imputaciones.some((i) => i.ventaId.equals(ventaId))) throw new ClaveDeCobroDeOtraVentaException();
      return {
        id: previo.id.toString(),
        total: previo.total().pesos,
        estado: previo.estado.codigo,
        ventaId: input.ventaId,
        medioPago: previo.medioPago.codigo,
      };
    }

    const venta = await this.ventas.buscar(input.ventaId);
    if (venta === null) throw new VentaSinCobroNoEncontradaException();

    const cobro = await this.registrar.execute({
      claveIdempotencia: clave === '' ? undefined : clave,
      clienteId: venta.clienteId,
      fecha: ahora,
      medioPago: input.medioPago,
      imputaciones: [{ ventaId: venta.ventaId, monto: venta.pendiente, saldoPendiente: venta.pendiente }],
    });
    return { ...cobro, ventaId: venta.ventaId, medioPago: input.medioPago };
  }
}
