import { LlaveDeCobrosInvalidaException } from '../../pagos.exceptions';
import { AgentesDelLocalRepository } from './agentes-del-local.repository';

export interface RegistrarAgenteInput {
  sucursalId: string;
  /** La que da el agente en `/identidad`. */
  llaveCobros: string;
  agenteId?: string | null;
  guardadoPor: string | null;
}

/**
 * EL AGENTE DEL LOCAL COBRA CON LA MÁQUINA (29-10-2026).
 *
 * Un administrador empareja el computador de la caja con el agente, y la
 * pantalla le pasa al servidor la llave PÚBLICA con que el agente firma cómo
 * termina cada cobro. Desde ahí, un "aprobado" de Getnet o Transbank vale solo
 * si viene firmado con esa llave. Lo registra solo un administrador: quien
 * cambia la llave decide qué firmas se creen.
 */
export class RegistrarAgenteDelLocalUseCase {
  constructor(private readonly agentes: AgentesDelLocalRepository) {}

  async execute(
    input: RegistrarAgenteInput,
    ahora: Date,
  ): Promise<{ sucursalId: string; guardadoEn: string }> {
    const llave = (input.llaveCobros ?? '').trim();
    if (!/^[A-Za-z0-9+/]{43}=$/.test(llave) || Buffer.from(llave, 'base64').length !== 32) {
      throw new LlaveDeCobrosInvalidaException();
    }
    const agenteId = /^[A-Za-z0-9-]{1,64}$/.test((input.agenteId ?? '').trim())
      ? (input.agenteId ?? '').trim()
      : null;
    await this.agentes.guardar({
      sucursalId: input.sucursalId,
      agenteId,
      llaveCobros: llave,
      guardadoEn: ahora,
      guardadoPor: input.guardadoPor,
    });
    return { sucursalId: input.sucursalId, guardadoEn: ahora.toISOString() };
  }
}

/** Si el local ya tiene registrado su agente, y cuál: la pantalla lo muestra en la configuración. */
export class VerAgenteDelLocalUseCase {
  constructor(private readonly agentes: AgentesDelLocalRepository) {}

  async execute(
    sucursalId: string,
  ): Promise<{ agenteId: string | null; llaveCobros: string; guardadoEn: string } | null> {
    const agente = await this.agentes.delLocal(sucursalId);
    return agente
      ? {
          agenteId: agente.agenteId,
          llaveCobros: agente.llaveCobros,
          guardadoEn: agente.guardadoEn.toISOString(),
        }
      : null;
  }
}
