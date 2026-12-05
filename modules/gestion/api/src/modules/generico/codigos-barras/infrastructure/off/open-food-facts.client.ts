import { Injectable } from '@nestjs/common';
import { FuenteExternaCodigos } from '../../application/consultar-codigo-barras.use-case';

/**
 * LAS CUATRO BASES DE LA FAMILIA OPEN FOOD FACTS, no una.
 *
 * Son cuatro bases abiertas con la MISMA API, y cada una sabe de una cosa
 * distinta: alimentos y bebidas (Open Food Facts), cosmética y aseo personal
 * (Open Beauty Facts), comida de mascotas (Open Pet Food Facts) y todo lo
 * demás: hogar, limpieza, lo que la gente subió donde pudo (Open Products
 * Facts). Verificado el 16-08-2026 con códigos chilenos reales: la crema Dove,
 * la comida de perro y la cerveza Austral estaban en las hermanas y NO en la
 * principal, así que consultar solo una las daba por desconocidas.
 *
 * Se consultan las cuatro EN PARALELO y gana la primera que conteste con
 * nombre; el timeout es uno solo para todas. Si están lentas o caídas, el
 * lookup devuelve null y la carga sigue como siempre: nunca bloquea al cajero.
 */
export const HOSTS_FAMILIA_OFF = [
  'world.openfoodfacts.org',
  'world.openbeautyfacts.org',
  'world.openpetfoodfacts.org',
  'world.openproductsfacts.org',
] as const;

const TIMEOUT_MS = 2500;
const USER_AGENT = 'Gestio/0.1 (https://higestio.com)';

export interface ProductoExterno {
  nombre: string;
  marca: string | null;
}

/** Consulta UNA base. Null si no está, no responde, o no tiene nombre. */
export async function buscarEnBase(host: string, ean: string, signal: AbortSignal): Promise<ProductoExterno | null> {
  try {
    const res = await fetch(`https://${host}/api/v2/product/${ean}.json?fields=product_name,brands`, {
      signal,
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { status?: number; product?: { product_name?: string; brands?: string } };
    const nombre = json.product?.product_name?.trim();
    if (json.status !== 1 || !nombre) return null;
    return { nombre, marca: json.product?.brands?.trim() || null };
  } catch {
    return null;
  }
}

/**
 * La primera base que conteste con nombre, en el orden de la lista si varias
 * responden a la vez (la de alimentos primero: es la más completa). Se lanza
 * todo en paralelo para que consultar cuatro no cueste cuatro veces más.
 */
export async function buscarEnFamiliaOff(
  ean: string,
  hosts: readonly string[] = HOSTS_FAMILIA_OFF,
  timeoutMs = TIMEOUT_MS,
  buscar: typeof buscarEnBase = buscarEnBase,
): Promise<ProductoExterno | null> {
  const control = new AbortController();
  const timeout = setTimeout(() => control.abort(), timeoutMs);
  try {
    const resultados = await Promise.all(hosts.map((h) => buscar(h, ean, control.signal)));
    return resultados.find((r) => r !== null) ?? null;
  } finally {
    clearTimeout(timeout);
  }
}

@Injectable()
export class OpenFoodFactsClient implements FuenteExternaCodigos {
  async buscar(ean: string): Promise<ProductoExterno | null> {
    return buscarEnFamiliaOff(ean);
  }
}
