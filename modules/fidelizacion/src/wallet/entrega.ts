import type { AvisoEnCola } from '../avisos.js';
import { avisarApple } from './apple.js';
import { mensajeGoogle } from './google.js';

/**
 * Entrega real de un aviso: Apple recibe un empujón y descarga la tarjeta con el
 * mensaje nuevo; Google recibe el mensaje directo. Si una falla, el reintento
 * solo vuelve a ese canal.
 */
export async function entregarEnWallets(aviso: AvisoEnCola, listo: (canal: string) => Promise<void>): Promise<void> {
  const canales: [string, () => Promise<void>][] = [
    ['apple', () => avisarApple(aviso.cliente_id)],
    ['google', () => mensajeGoogle(aviso.cliente_id, aviso)],
  ];
  const resultados = await Promise.allSettled(canales
    .filter(([canal]) => !aviso.canales_ok.includes(canal))
    .map(async ([canal, enviar]) => { await enviar(); await listo(canal); }));
  const fallas = resultados.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (fallas.length) throw new Error(fallas.map((f) => f.reason?.message ?? String(f.reason)).join('; '));
}
