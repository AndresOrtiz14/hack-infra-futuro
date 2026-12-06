// Croma (usecroma.com): sanciones de la CMF buscadas por nombre.
// Cada llamada al dataset gasta 1 crédito; lo que queda viene en los headers X-RateLimit.
// Buscar por nombre trae parecidos: solo cuenta como sanción la que nombra exactamente a la persona o empresa.
import { faltan, llamar, slug } from './base.ts';
import type { Resultado } from './base.ts';
import { pedirJson } from './http.ts';

export interface SancionCmf {
  id: string;
  resolution_number: string;
  issued_at: string;
  year: number;
  subject: string;
  kind: string;
  party: string;
  document_url: string | null;
  source_document_url: string | null;
}

export interface BusquedaSanciones {
  as_of: string;
  results: SancionCmf[];
  count: number;
  page: number;
  per_page: number;
  total: number;
  total_is_exact: boolean;
  total_pages: number;
  creditosRestantes?: number | null;
}

const base = () => process.env.CROMA_BASE_URL ?? 'https://api.croma.run';

export function buscarSanciones(nombre: string, anio?: number): Promise<Resultado<BusquedaSanciones>> {
  return llamar<BusquedaSanciones>({
    fuente: 'croma',
    grabado: `croma/sanciones/${slug(nombre)}`,
    faltan: faltan('CROMA_API_KEY'),
    real: async () => {
      const { json, headers } = await pedirJson(`${base()}/cl/cmf/sanctions-search/v1`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.CROMA_API_KEY}` },
        body: { query: nombre, kind: 'sanction', page: 1, per_page: 20, ...(anio ? { year: anio } : {}) },
        quien: 'Croma',
      });
      if (!json?.data) throw new Error('Croma: la respuesta no trae data');
      const quedan = headers.get('x-ratelimit-remaining');
      return { ...json.data, creditosRestantes: quedan === null ? null : Number(quedan) };
    },
  });
}

/** Sanciones que nombran exactamente a `nombre` (sin tildes, mayúsculas ni puntos). */
export function sancionesDe(nombre: string, b: BusquedaSanciones): SancionCmf[] {
  const buscado = slug(nombre);
  return b.results.filter((s) => slug(s.party ?? '') === buscado);
}
