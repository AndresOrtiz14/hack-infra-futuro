import { ProveedorPosNoRespondeException } from '../../pagos.exceptions';

/** Lo que contestó Mercado Pago, ya leído. */
export interface RespuestaMercadoPago {
  status: number;
  ok: boolean;
  cuerpo: Record<string, unknown>;
}

/**
 * Una llamada a Mercado Pago. Un corte de red o un timeout no es un "no": es
 * `ProveedorPosNoRespondeException`, para que quien llama no lo confunda con
 * un rechazo de la credencial.
 *
 * El cuerpo se lee como JSON si se puede; si no, queda vacío. Nunca se loguea
 * el pedido: lleva el token o el client secret.
 */
export async function llamarMercadoPago(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<RespuestaMercadoPago> {
  let respuesta: Response;
  try {
    respuesta = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new ProveedorPosNoRespondeException('Mercado Pago');
  }
  const texto = await respuesta.text().catch(() => '');
  let cuerpo: Record<string, unknown> = {};
  try {
    const leido: unknown = texto === '' ? {} : JSON.parse(texto);
    if (leido !== null && typeof leido === 'object' && !Array.isArray(leido)) {
      cuerpo = leido as Record<string, unknown>;
    }
  } catch {
    cuerpo = {};
  }
  return { status: respuesta.status, ok: respuesta.ok, cuerpo };
}

/** El código de error que manda Mercado Pago, venga en `error`, `errorKey` o `code`. */
export function codigoDeError(cuerpo: Record<string, unknown>): string {
  for (const campo of ['error', 'errorKey', 'code']) {
    const valor = cuerpo[campo];
    if (typeof valor === 'string' && valor !== '') {
      return valor;
    }
  }
  return '';
}
