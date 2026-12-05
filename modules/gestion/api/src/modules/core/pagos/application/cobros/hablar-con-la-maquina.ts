import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { IntentoCobroPos } from '../../domain/entities/intento-cobro-pos.entity';
import {
  CatalogoProveedoresTerminal,
  ProveedorTerminalPort,
  ResultadoProveedor,
} from '../../domain/ports/proveedor-terminal.port';
import { ProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';
import { IntentoCobroPosRepository } from '../../domain/repositories/intento-cobro-pos.repository';
import {
  IntentoCobroPosModificadoException,
  TerminalPosInactivaException,
  TerminalPosNoEncontradaException,
  TerminalSinCredencialException,
} from '../../pagos.exceptions';
import { MaquinaResuelta } from '../ports/resolver-maquina.port';

/**
 * Las piezas que comparten mandar, consultar, cancelar y el barrido. Viven
 * juntas para que "qué es una respuesta del proveedor" se decida en un solo
 * lugar.
 */

/** La máquina tiene que existir, estar encendida y tener su cuenta conectada para recibir un cobro nuevo. */
export function exigirMaquinaOperativa(maquina: MaquinaResuelta | null, terminalId: string): MaquinaResuelta {
  if (maquina === null) {
    throw new TerminalPosNoEncontradaException(terminalId);
  }
  if (!maquina.activa) {
    throw new TerminalPosInactivaException(maquina.nombre);
  }
  if (faltaLaCredencial(maquina)) {
    throw new TerminalSinCredencialException(maquina.nombre);
  }
  return maquina;
}

/**
 * Le falta la credencial de la cuenta para cobrar. La simulada y las que
 * cobran por el agente del local (Getnet, Transbank) no tienen credencial: no
 * les falta nada. Una marca que no se conoce, sí.
 */
export function faltaLaCredencial(maquina: MaquinaResuelta): boolean {
  if (maquina.credencial !== null) {
    return false;
  }
  try {
    return ProveedorPos.desdeClave(maquina.proveedor).necesitaCredencial();
  } catch {
    return true;
  }
}

/** El adaptador que habla con esa máquina, o `null` si la máquina ya no existe o su marca no se conoce. */
export function proveedorDeLaMaquina(
  maquina: MaquinaResuelta | null,
  proveedores: CatalogoProveedoresTerminal,
): ProveedorTerminalPort | null {
  if (maquina === null) {
    return null;
  }
  try {
    return proveedores.para(ProveedorPos.desdeClave(maquina.proveedor));
  } catch {
    return null;
  }
}

/** Le pregunta al proveedor cómo va el cobro. `null` = no contestó: eso es "no sé", nunca un rechazo. */
export async function preguntarAlProveedor(
  proveedor: ProveedorTerminalPort,
  maquina: MaquinaResuelta,
  intento: IntentoCobroPos,
): Promise<ResultadoProveedor | null> {
  try {
    return await proveedor.consultarCobro({
      idempotencyKey: intento.id.toString(),
      referenciaProveedor: intento.referenciaProveedor,
      credencial: maquina.credencial,
    });
  } catch {
    return null;
  }
}

/** Saca el cobro de la máquina como mejor esfuerzo: la cancelación que vale es la local. */
export async function cancelarEnElProveedorSinFallar(
  proveedor: ProveedorTerminalPort,
  maquina: MaquinaResuelta,
  intento: IntentoCobroPos,
): Promise<void> {
  try {
    await proveedor.cancelarCobro({
      idempotencyKey: intento.id.toString(),
      referenciaProveedor: intento.referenciaProveedor,
      credencial: maquina.credencial,
    });
  } catch {
    // Mejor esfuerzo: la cancelación local ya quedó firme.
  }
}

/**
 * Guarda el intento con su versión. Si otro pedido lo cambió primero (M0-RF4),
 * NO publica nada —el que ganó ya publicó lo suyo— y devuelve el intento como
 * quedó en la base. Así dos consultas a la vez nunca publican dos aprobados.
 */
export async function guardarOReleer(
  intentos: IntentoCobroPosRepository,
  intento: IntentoCobroPos,
): Promise<{ intento: IntentoCobroPos; gano: boolean }> {
  try {
    await intentos.guardar(intento);
    return { intento, gano: true };
  } catch (error) {
    if (!(error instanceof IntentoCobroPosModificadoException)) {
      throw error;
    }
    intento.pullDomainEvents();
    const actual = await intentos.buscarPorId(UniqueEntityId.desde(intento.id.toString()));
    return { intento: actual ?? intento, gano: false };
  }
}
