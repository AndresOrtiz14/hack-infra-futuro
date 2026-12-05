import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { IntentoCobroPosRepository } from '../../domain/repositories/intento-cobro-pos.repository';
import { ConstanciaDelAgenteRepository } from '../../domain/repositories/constancia-del-agente.repository';
import { ProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';
import {
  AgenteSinLlaveDeCobrosException,
  ConstanciaDelAgenteInvalidaException,
  IntentoCobroPosNoEncontradoException,
} from '../../pagos.exceptions';
import { LecturaCobroPos } from '../lectura-cobro-pos';
import { LlaveDelAgentePort, RevisorDeConstancias } from '../ports/constancias-del-agente.port';
import { ResolverMaquinaPort } from '../ports/resolver-maquina.port';
import { SincronizarIntentoUseCase } from './sincronizar-intento.use-case';

export interface RecibirConstanciaInput {
  intentoId: string;
  /** Lo que firmó el agente, sin tocar. */
  firmado: string;
  firma: string;
}

/**
 * LA PANTALLA TRAE CÓMO TERMINÓ UN COBRO POR EL AGENTE (Getnet por el wifi y
 * Transbank por el cable, 29-10-2026, traído del restaurant).
 *
 * Se cree solo si la firma calza con la llave del agente del local del cobro y
 * si es de este cobro. Recién ahí se guarda, y el cobro se pone al día por la
 * misma puerta que los demás proveedores (`SincronizarIntentoUseCase`): el
 * adaptador de Getnet lee la constancia guardada como TUU lee su API.
 *
 * La constancia aprobada por otro monto también se guarda (P23): antes se
 * rechazaba y se perdía el registro de un pago que la máquina sí hizo. Ahora
 * el dominio la compara con lo pedido, no completa la venta y la deja en la
 * bandeja de cobros sin venta, con su aviso.
 *
 * Una constancia `dudoso` (la máquina no supo decir cómo terminó) no se
 * guarda: no resuelve nada, y el cobro sigue esperando que alguien mire la
 * máquina.
 */
export class RecibirConstanciaDelAgenteUseCase {
  constructor(
    private readonly intentos: IntentoCobroPosRepository,
    private readonly maquinas: ResolverMaquinaPort,
    private readonly llaves: LlaveDelAgentePort,
    private readonly revisor: RevisorDeConstancias,
    private readonly constancias: ConstanciaDelAgenteRepository,
    private readonly sincronizar: SincronizarIntentoUseCase,
    private readonly reloj: () => Date,
  ) {}

  async execute(input: RecibirConstanciaInput): Promise<LecturaCobroPos> {
    const intento = await this.intentos.buscarPorId(UniqueEntityId.desde(input.intentoId));
    if (intento === null) {
      throw new IntentoCobroPosNoEncontradoException(input.intentoId);
    }
    const maquina = await this.maquinas.resolver(intento.terminalId.toString());
    if (maquina === null || !ProveedorPos.desdeClave(maquina.proveedor).cobraPorElAgente()) {
      throw new ConstanciaDelAgenteInvalidaException(
        'este cobro no es de una máquina que cobre por el agente',
      );
    }
    const llave =
      intento.sucursalId !== null
        ? await this.llaves.delLocal(intento.sucursalId.toString())
        : null;
    if (llave === null) {
      throw new AgenteSinLlaveDeCobrosException();
    }
    const constancia = this.revisor.revisar(input.firmado, input.firma, llave);
    if (constancia === null) {
      throw new ConstanciaDelAgenteInvalidaException('la firma no es del agente de este local');
    }
    if (constancia.idCobro.toLowerCase() !== intento.id.toString().toLowerCase()) {
      throw new ConstanciaDelAgenteInvalidaException('la constancia es de otro cobro');
    }
    if (constancia.estado !== 'dudoso') {
      await this.constancias.guardar(intento.id.toString(), {
        firmado: input.firmado,
        firma: input.firma,
        recibidaEl: this.reloj(),
      });
    }
    return this.sincronizar.porId({ intentoId: intento.id.toString(), forzar: true });
  }
}
