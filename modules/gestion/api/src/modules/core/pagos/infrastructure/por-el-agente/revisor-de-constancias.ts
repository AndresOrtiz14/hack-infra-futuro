import { createPublicKey, verify } from 'node:crypto';
import {
  ConstanciaDelAgente,
  RevisorDeConstancias,
} from '../../application/ports/constancias-del-agente.port';

/** El encabezado DER de una llave pública Ed25519: lo que va antes de sus 32 bytes. */
const PREFIJO_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');
const ESTADOS = new Set(['aprobado', 'rechazado', 'cancelado', 'dudoso']);
const LARGO_MAXIMO = 4096;

/**
 * Revisa la firma Ed25519 que el agente le pone a cada constancia, con la
 * llave pública que registró el administrador al emparejarlo. Lo firmado es el
 * texto exacto: se revisa antes de leerlo, y se lee recién si calza.
 */
export class RevisorDeConstanciasEd25519 extends RevisorDeConstancias {
  revisar(firmado: string, firma: string, llavePublica: string): ConstanciaDelAgente | null {
    if (typeof firmado !== 'string' || typeof firma !== 'string' || firmado.length > LARGO_MAXIMO)
      return null;
    const cruda = Buffer.from(llavePublica, 'base64');
    if (cruda.length !== 32) return null;
    let valida: boolean;
    try {
      const llave = createPublicKey({
        key: Buffer.concat([PREFIJO_ED25519, cruda]),
        format: 'der',
        type: 'spki',
      });
      valida = verify(null, Buffer.from(firmado, 'utf8'), llave, Buffer.from(firma, 'base64'));
    } catch {
      return null;
    }
    if (!valida) return null;
    let leida: unknown;
    try {
      leida = JSON.parse(firmado);
    } catch {
      return null;
    }
    return esConstancia(leida) ? leida : null;
  }
}

function esConstancia(valor: unknown): valor is ConstanciaDelAgente {
  if (typeof valor !== 'object' || valor === null) return false;
  const c = valor as Record<string, unknown>;
  return (
    c.v === 1 &&
    typeof c.idCobro === 'string' &&
    typeof c.estado === 'string' &&
    ESTADOS.has(c.estado) &&
    typeof c.monto === 'number' &&
    Number.isInteger(c.monto) &&
    typeof c.codigo === 'number' &&
    typeof c.mensaje === 'string'
  );
}

/** Lee una constancia que ya pasó la revisión al llegar (la guardada en la base). */
export function leerConstanciaRevisada(firmado: string): ConstanciaDelAgente | null {
  try {
    const leida: unknown = JSON.parse(firmado);
    return esConstancia(leida) ? leida : null;
  } catch {
    return null;
  }
}
