import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CobroRepository } from '../../domain/repositories/cobro.repository';

export interface ConsultarCobroInput {
  id: string;
}

export interface CobroDTO {
  id: string;
  clienteId: string;
  cuentaDestinoId: string;
  medioPago: string;
  estado: string;
  total: number;
  imputaciones: { ventaId: string; monto: number }[];
  /** El intento de la máquina integrada que cobró esto; `null` si se digitó a mano. */
  intentoPosId: string | null;
  /** Código de autorización que informó la máquina. */
  autorizacion: string | null;
  /** Marca de la tarjeta (Visa, Mastercard...). */
  marca: string | null;
  /** Últimos 4 dígitos de la tarjeta. */
  ultimos4: string | null;
}

export class ConsultarCobroUseCase {
  constructor(private readonly cobros: CobroRepository) {}

  async execute(input: ConsultarCobroInput): Promise<CobroDTO | null> {
    const cobro = await this.cobros.buscarPorId(UniqueEntityId.desde(input.id));
    if (cobro == null) {
      return null;
    }
    return {
      id: cobro.id.toString(),
      clienteId: cobro.clienteId.toString(),
      cuentaDestinoId: cobro.cuentaDestinoId.toString(),
      medioPago: cobro.medioPago.codigo,
      estado: cobro.estado.codigo,
      total: cobro.total().pesos,
      imputaciones: cobro.imputaciones.map((i) => ({ ventaId: i.ventaId.toString(), monto: i.monto.pesos })),
      intentoPosId: cobro.pagoConMaquina?.intentoPosId ?? null,
      autorizacion: cobro.pagoConMaquina?.autorizacion ?? null,
      marca: cobro.pagoConMaquina?.marca ?? null,
      ultimos4: cobro.pagoConMaquina?.ultimos4 ?? null,
    };
  }
}
