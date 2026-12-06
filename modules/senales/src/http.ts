// fetch con tiempo máximo, un reintento si la API pide esperar (429) y errores sin secretos:
// el mensaje lleva la ruta, nunca la query (Fintoc pasa el link_token ahí) ni los headers.

export class ErrorHttp extends Error {
  status: number;
  constructor(mensaje: string, status: number) {
    super(mensaje);
    this.status = status;
  }
}

export interface Pedido {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  /** Nombre para los errores: `Fapro`, `Payku`, … */
  quien: string;
}

export async function pedirJson(url: string, p: Pedido): Promise<{ status: number; json: any; headers: Headers }> {
  // La ruta va en los errores, pero sin RUT: puede ser de una persona.
  const ruta = new URL(url).pathname.replace(/\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]/g, '<rut>');
  const segundos = Math.round((p.timeoutMs ?? 15_000) / 1000);
  for (let intento = 0; ; intento++) {
    let r: Response;
    try {
      r = await fetch(url, {
        method: p.method ?? 'GET',
        headers: { Accept: 'application/json', ...(p.body === undefined ? {} : { 'Content-Type': 'application/json' }), ...p.headers },
        body: p.body === undefined ? undefined : JSON.stringify(p.body),
        signal: AbortSignal.timeout(p.timeoutMs ?? 15_000),
      });
    } catch (e) {
      const nombre = e instanceof Error ? e.name : '';
      if (nombre === 'TimeoutError' || nombre === 'AbortError') throw new Error(`${p.quien} tardó más de ${segundos} s en ${ruta}`);
      throw new Error(`${p.quien} no respondió en ${ruta}: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (r.status === 429 && intento === 0) {
      const espera = Math.min(Number(r.headers.get('retry-after')) || 2, 10);
      await new Promise((ok) => setTimeout(ok, espera * 1000));
      continue;
    }
    const texto = await r.text();
    let json: any = null;
    try {
      json = texto ? JSON.parse(texto) : null;
    } catch {
      json = null;
    }
    if (!r.ok) {
      const detalle = json?.message ?? json?.error?.message ?? json?.error ?? json?.message_error ?? texto.slice(0, 120);
      throw new ErrorHttp(`${p.quien} respondió HTTP ${r.status} en ${ruta}${detalle ? `: ${String(typeof detalle === 'string' ? detalle : JSON.stringify(detalle)).slice(0, 160)}` : ''}`, r.status);
    }
    return { status: r.status, json, headers: r.headers };
  }
}
