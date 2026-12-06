// Fintoc (modo de prueba): conectar el banco de la pyme y leer sus movimientos.
// Flujo: el servidor crea un link intent → el navegador abre el widget con `widgetToken` y la llave pública →
// el widget devuelve un `exchangeToken` → el servidor lo canjea por el `link_token`, que NUNCA va al navegador.
// Header: `Authorization: <llave secreta>` (sin "Bearer").
import { faltan, llamar, mesDe, normalizarRut, ultimosMeses } from './base.ts';
import type { Resultado } from './base.ts';
import { pedirJson } from './http.ts';

export interface MovimientoFintoc {
  id: string;
  object: 'movement';
  amount: number;
  currency: string;
  description: string;
  post_date: string;
  transaction_date: string | null;
  type: string;
  pending: boolean;
  comment: string | null;
  document_number: string | null;
  reference_id: string | null;
  transfer_id: string | null;
  sender_account: CuentaContraparte | null;
  recipient_account: CuentaContraparte | null;
}

interface CuentaContraparte {
  holder_id: string;
  holder_name: string;
  number: string;
  institution: { id: string; country: string; name: string } | null;
}

export interface Conexion {
  linkToken: string;
  banco: string | null;
  cuentas: { id: string; tipo: string; numero: string; moneda: string; titular: string }[];
}

const base = () => process.env.FINTOC_BASE_URL ?? 'https://api.fintoc.com';
const auth = () => ({ Authorization: String(process.env.FINTOC_SECRET_KEY) });
const tapar = (n: string) => (n.length > 4 ? `****${n.slice(-4)}` : n);

export interface IntentoConexion {
  widgetToken: string | null;
  llavePublica: string | null;
  simulado?: boolean;
}

/** Paso 1 (servidor): pide el token del widget. En modo grabado, la pantalla muestra la conexión simulada. */
export function crearIntentoDeConexion(): Promise<Resultado<IntentoConexion>> {
  return llamar<IntentoConexion>({
    fuente: 'fintoc',
    faltan: faltan('FINTOC_SECRET_KEY', 'FINTOC_PUBLIC_KEY'),
    grabado: () => ({ widgetToken: null, llavePublica: null, simulado: true }),
    real: async () => {
      const { json } = await pedirJson(`${base()}/v1/link_intents`, {
        method: 'POST', headers: auth(), quien: 'Fintoc',
        body: { country: 'cl', holder_type: 'business', product: 'movements' },
      });
      if (!json?.widget_token) throw new Error('Fintoc link intent: no devolvió widget_token');
      return { widgetToken: String(json.widget_token), llavePublica: process.env.FINTOC_PUBLIC_KEY ?? null };
    },
  });
}

/** Paso 3 (servidor): canjea el `exchangeToken` del widget por la conexión. Guarda `linkToken` en el servidor. */
export function canjearToken(rut: string, exchangeToken: string | null): Promise<Resultado<Conexion>> {
  return llamar<Conexion>({
    fuente: 'fintoc',
    grabado: `fintoc/${normalizarRut(rut)}/conexion`,
    faltan: [...faltan('FINTOC_SECRET_KEY'), ...(exchangeToken ? [] : ['exchangeToken del widget'])],
    real: async () => {
      const { json } = await pedirJson(`${base()}/v1/links/exchange?exchange_token=${encodeURIComponent(exchangeToken!)}`, { headers: auth(), quien: 'Fintoc' });
      if (!json?.link_token) throw new Error('Fintoc exchange: no devolvió link_token');
      return {
        linkToken: String(json.link_token),
        banco: json.institution?.name ?? null,
        cuentas: (json.accounts ?? []).map((a: any) => ({
          id: String(a.id), tipo: String(a.type), numero: tapar(String(a.number ?? '')), moneda: String(a.currency ?? 'CLP'), titular: String(a.holder_name ?? ''),
        })),
      };
    },
  });
}

/** Movimientos de una cuenta entre dos fechas (`AAAA-MM-DD`), de a 300 por página. */
export async function movimientos(p: { rut: string; linkToken?: string; cuentaId?: string; desde: string; hasta: string }): Promise<Resultado<MovimientoFintoc[]>> {
  const r = await llamar<MovimientoFintoc[]>({
    fuente: 'fintoc',
    grabado: `fintoc/${normalizarRut(p.rut)}/movimientos`,
    faltan: [...faltan('FINTOC_SECRET_KEY'), ...(p.linkToken && p.cuentaId ? [] : ['la conexión del banco (linkToken y cuentaId)'])],
    real: async () => {
      const todos: MovimientoFintoc[] = [];
      for (let pagina = 1; pagina <= 30; pagina++) {
        const params = new URLSearchParams({ link_token: p.linkToken!, since: p.desde, until: p.hasta, per_page: '300', page: String(pagina) });
        const { json } = await pedirJson(`${base()}/v1/accounts/${encodeURIComponent(p.cuentaId!)}/movements?${params}`, { headers: auth(), quien: 'Fintoc', timeoutMs: 30_000 });
        const lote: MovimientoFintoc[] = Array.isArray(json) ? json : json?.data ?? [];
        todos.push(...lote);
        if (lote.length < 300) break;
      }
      return todos;
    },
  });
  if (r.ok && r.data) r.data = r.data.filter((m) => m.post_date.slice(0, 10) >= p.desde && m.post_date.slice(0, 10) <= p.hasta);
  return r;
}

// ---------- Resumen para el cruce ----------

export interface MesBanco {
  mes: string;
  entradas: number;
  salidas: number;
  efectivo: number;
  payku: number;
}

const esEfectivo = (m: MovimientoFintoc) => m.amount > 0 && /dep(osito|\.)?\s*(en\s*)?efectivo/i.test(m.description);
const esPayku = (m: MovimientoFintoc) => m.amount > 0 && /payku/i.test(`${m.description} ${m.sender_account?.holder_name ?? ''}`);

/** Entradas, salidas, depósitos en efectivo y abonos de Payku por mes (12 meses que terminan en `hasta`). */
export function resumenBanco(movs: MovimientoFintoc[], hasta: string, meses = 12): { meses: MesBanco[]; promedio: Omit<MesBanco, 'mes'>; mesesConMovimientos: number } {
  const lista = ultimosMeses(hasta, meses).map((mes) => ({ mes, entradas: 0, salidas: 0, efectivo: 0, payku: 0 }));
  const indice = new Map(lista.map((x) => [x.mes, x]));
  const conMovs = new Set<string>();
  for (const m of movs) {
    if (m.pending) continue;
    const x = indice.get(mesDe(m.post_date));
    conMovs.add(mesDe(m.post_date));
    if (!x) continue;
    if (m.amount > 0) x.entradas += m.amount;
    else x.salidas += -m.amount;
    if (esEfectivo(m)) x.efectivo += m.amount;
    if (esPayku(m)) x.payku += m.amount;
  }
  const prom = (k: keyof Omit<MesBanco, 'mes'>) => Math.round(lista.reduce((s, x) => s + x[k], 0) / lista.length);
  return {
    meses: lista,
    promedio: { entradas: prom('entradas'), salidas: prom('salidas'), efectivo: prom('efectivo'), payku: prom('payku') },
    mesesConMovimientos: conMovs.size,
  };
}
