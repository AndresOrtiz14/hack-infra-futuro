import { pesos } from '@modules/identidad/infrastructure/nest/auditoria/textos';

/** Cuántos productos se guardan en la bitácora por conteo: los que más plata movieron. */
const PRODUCTOS_EN_LA_BITACORA = 20;

/**
 * LA DIFERENCIA DE UN CONTEO O UN AJUSTE, PARA LA BITÁCORA (re-auditoría del
 * 19-10). Antes quedaba "Contó 40 productos: 12 con diferencia" y nada más:
 * no se sabía cuáles ni cuánta plata. Ahora el detalle dice la plata (a costo)
 * y los datos guardan los productos que más movieron, con su diferencia.
 *
 * Lee la respuesta sin suponer su forma: un caso de uso sin catálogo a mano no
 * trae `diferencia`, y entonces no se agrega nada.
 */
export function diferenciaParaLaBitacora(diferencia: unknown): { texto: string; datos: Record<string, unknown> } {
  if (diferencia === null || typeof diferencia !== 'object') return { texto: '', datos: {} };
  const d = diferencia as {
    plata?: unknown;
    plataMovida?: unknown;
    porcentaje?: unknown;
    grande?: unknown;
    productos?: unknown;
  };
  const plata = typeof d.plata === 'number' ? d.plata : null;
  const productos = Array.isArray(d.productos) ? (d.productos as unknown[]).slice(0, PRODUCTOS_EN_LA_BITACORA) : [];
  let texto = '';
  if (plata !== null && plata !== 0) {
    texto = plata < 0 ? `; faltan ${pesos(-plata)} a costo` : `; sobran ${pesos(plata)} a costo`;
  }
  if (d.grande === true) texto += ' (diferencia grande, se le avisó al dueño)';
  return {
    texto,
    datos: {
      plata,
      plataMovida: typeof d.plataMovida === 'number' ? d.plataMovida : null,
      porcentaje: typeof d.porcentaje === 'number' ? d.porcentaje : null,
      grande: d.grande === true,
      productos,
    },
  };
}
