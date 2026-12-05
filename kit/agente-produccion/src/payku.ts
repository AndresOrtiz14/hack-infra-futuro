// Cliente mínimo de Payku. Con USE_MOCKS=1 (o sin PAYKU_TOKEN_PUBLICO) no llama a nadie y lo dice.
// Firma `Sign` verificada contra el ejemplo oficial de docs.payku.com (ver skill pagos-payku).
import { createHmac } from 'node:crypto';

const BASE = process.env.PAYKU_BASE_URL ?? 'https://des.payku.cl/api';

export function firmaPayku(path: string, body: Record<string, unknown>, privado: string): string {
  const planos = Object.keys(body).sort()
    .filter((k) => body[k] === null || typeof body[k] !== 'object')
    .map((k) => [k, String(body[k])] as [string, string]);
  return createHmac('sha256', privado).update(encodeURIComponent(path) + '&' + new URLSearchParams(planos).toString()).digest('hex');
}

export const paykuReal = (mock: boolean) => !mock && Boolean(process.env.PAYKU_TOKEN_PUBLICO);

async function llamar(path: string, body: Record<string, unknown>, opciones: { firmar?: boolean; signal: AbortSignal }) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.PAYKU_TOKEN_PUBLICO}` };
  if (opciones.firmar) {
    if (!process.env.PAYKU_TOKEN_PRIVADO) throw new Error('falta PAYKU_TOKEN_PRIVADO para firmar');
    headers.Sign = firmaPayku(`/api${path}`, body, process.env.PAYKU_TOKEN_PRIVADO);
  }
  const r = await fetch(`${BASE}${path}`, { method: 'POST', headers, body: JSON.stringify(body), signal: opciones.signal });
  const json = (await r.json()) as Record<string, unknown>;
  // Payku responde muchos errores con HTTP 200: manda el campo status.
  if (json.status === 'failed' || !r.ok) throw new Error(`Payku: ${JSON.stringify(json.message_error ?? json)}`);
  return json;
}

export async function crearCobro(p: { email: string; orden: string; asunto: string; monto: number; urlnotify?: string }, mock: boolean, signal: AbortSignal) {
  if (!paykuReal(mock)) return { id: `mock_${p.orden}`, url: `https://des.payku.cl/mock/${p.orden}`, mock: true };
  const t = await llamar('/transaction', {
    email: p.email, order: p.orden, subject: p.asunto, amount: p.monto, currency: 'CLP', payment: 99,
    urlreturn: process.env.PAYKU_URL_RETORNO ?? 'https://example.cl/gracias',
    urlnotify: p.urlnotify ?? process.env.PAYKU_URL_NOTIFY ?? 'https://example.cl/payku/notify',
  }, { signal });
  return { id: String(t.id), url: String(t.url), mock: false };
}

export async function anular(p: { id: string; monto: number; motivo: string }, mock: boolean, signal: AbortSignal) {
  if (!paykuReal(mock)) return { mock: true };
  await llamar('/nullification', { id: p.id, amount: p.monto, subject: p.motivo }, { firmar: true, signal });
  return { mock: false };
}
