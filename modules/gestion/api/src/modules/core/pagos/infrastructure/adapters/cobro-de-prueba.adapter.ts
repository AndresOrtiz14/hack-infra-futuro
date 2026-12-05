import { Injectable } from '@nestjs/common';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { CobroDePruebaMandado, CobroDePruebaPort } from '../../application/ports/cobro-de-prueba.port';
import { IniciarCobroPosUseCase } from '../../application/cobros/iniciar-cobro-pos.use-case';

/**
 * El cobro de prueba de TUU pasa por el MISMO circuito que cualquier cobro: se
 * guarda como intento antes de mandarlo, viaja a la máquina con su clave de
 * idempotencia y se sigue por `GET /pagos-pos/cobros/:id`. No lleva venta, así
 * que aprobarlo o rechazarlo no emite nada.
 */
@Injectable()
export class CobroDePruebaAdapter implements CobroDePruebaPort {
  constructor(private readonly iniciar: IniciarCobroPosUseCase) {}

  async mandar(params: { terminalId: string; montoPesos: number; sucursalId: string }): Promise<CobroDePruebaMandado> {
    const cobro = await this.iniciar.cobroDePrueba({
      terminalId: params.terminalId,
      montoPesos: params.montoPesos,
      sucursalId: params.sucursalId,
      usuarioId: UsuarioContext.actual(),
    });
    return { intentoId: cobro.id, estado: cobro.estado, motivo: cobro.motivo };
  }
}
