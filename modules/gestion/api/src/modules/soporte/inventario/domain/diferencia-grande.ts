/**
 * CUÁNDO UNA DIFERENCIA DEL STOCK ES GRANDE (re-auditoría del 19-10).
 *
 * Contar o ajustar el stock hace aparecer o desaparecer mercadería, y eso es
 * plata. Cualquiera con el módulo de inventario podía dejar un faltante de
 * $300.000 "corregido" sin que el dueño se enterara. Una diferencia grande no
 * se frena (contar es legítimo, y trabar un conteo de 300 productos sería
 * peor), pero se le avisa al dueño y la bitácora guarda qué productos y cuánta
 * plata.
 *
 * GRANDE es más de $20.000 a costo, o más del 10 % de lo que el sistema tenía
 * de TODO LO CONTADO (valorizado a costo) siempre que pase además de un piso
 * de $5.000. Se cambian con las variables `STOCK_DIFERENCIA_GRANDE_PESOS`,
 * `STOCK_DIFERENCIA_GRANDE_PORCENTAJE` y `STOCK_DIFERENCIA_GRANDE_PISO`. Lo
 * que no tiene costo cargado no suma plata: no se inventa.
 *
 * POR QUÉ CONTRA TODO LO CONTADO Y CON PISO (revisión del 24-10): el 10 % se
 * medía solo sobre los productos con diferencia, y así cualquier faltante chico
 * era "grande": 3 chicles de $100 que se cuentan 2 son el 33 % de los chicles,
 * y al dueño le llegaba "faltan $100". Contra lo contado entero, y con un piso
 * en pesos, el aviso queda para lo que de verdad hay que mirar.
 */

export interface UmbralDeDiferencia {
  /** Más de esto, a costo y sin IVA, es grande. */
  pesos: number;
  /** Más de este porcentaje de lo que el sistema tenía, a costo, es grande. */
  porcentaje: number;
  /** Por porcentaje solo es grande si además mueve al menos esto, a costo. */
  piso: number;
}

export const UMBRAL_DE_DIFERENCIA_POR_DEFECTO: UmbralDeDiferencia = { pesos: 20000, porcentaje: 10, piso: 5000 };

/** El umbral de las variables de entorno; lo que no se lee bien vale lo de siempre. */
export function umbralDeDiferenciaDesde(env: Record<string, string | undefined>): UmbralDeDiferencia {
  const leer = (valor: string | undefined, porDefecto: number) => {
    const n = Number(valor);
    return valor !== undefined && valor.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : porDefecto;
  };
  return {
    pesos: leer(env.STOCK_DIFERENCIA_GRANDE_PESOS, UMBRAL_DE_DIFERENCIA_POR_DEFECTO.pesos),
    porcentaje: leer(env.STOCK_DIFERENCIA_GRANDE_PORCENTAJE, UMBRAL_DE_DIFERENCIA_POR_DEFECTO.porcentaje),
    piso: leer(env.STOCK_DIFERENCIA_GRANDE_PISO, UMBRAL_DE_DIFERENCIA_POR_DEFECTO.piso),
  };
}

/**
 * Un producto contado: cuánto cambió y contra qué. Los que calzaron van igual
 * (con diferencia 0): son parte de lo contado contra lo que se mide el porcentaje.
 */
export interface DiferenciaDeUnProducto {
  productoId: string;
  descripcion: string;
  /** Lo contado menos lo que había: negativo = faltaba. */
  diferencia: number;
  /** Lo que el sistema tenía antes de corregir. */
  saldoAntes: number;
  /** Costo por unidad, sin IVA; `null` si no tiene. */
  costo: number | null;
}

export interface MedidaDeLaDiferencia {
  /** La diferencia en plata a costo, con signo: negativo = faltó mercadería. */
  plata: number;
  /** Lo que se movió sin importar el signo: lo que sobra no tapa lo que falta. */
  plataMovida: number;
  /** `plataMovida` sobre lo que el sistema tenía de todo lo contado, en por ciento. */
  porcentaje: number;
  grande: boolean;
  /** Los productos, del que más plata movió al que menos, con su plata. */
  productos: Array<{ productoId: string; descripcion: string; diferencia: number; plata: number | null }>;
}

const redondear = (n: number) => Math.round(n);

export function medirLaDiferencia(
  productos: ReadonlyArray<DiferenciaDeUnProducto>,
  umbral: UmbralDeDiferencia,
): MedidaDeLaDiferencia {
  let plata = 0;
  let plataMovida = 0;
  let valorQueHabia = 0;
  for (const p of productos) {
    if (p.costo !== null && p.costo > 0) valorQueHabia += Math.max(p.saldoAntes, 0) * p.costo;
  }
  const detalle = productos
    .filter((p) => p.diferencia !== 0)
    .map((p) => {
      const conCosto = p.costo !== null && p.costo > 0 ? p.costo : null;
      const suPlata = conCosto === null ? null : redondear(p.diferencia * conCosto);
      if (suPlata !== null) {
        plata += suPlata;
        plataMovida += Math.abs(suPlata);
      }
      return { productoId: p.productoId, descripcion: p.descripcion, diferencia: p.diferencia, plata: suPlata };
    })
    .sort((a, b) => Math.abs(b.plata ?? 0) - Math.abs(a.plata ?? 0));
  // Sin nada valorizado antes (todo estaba en cero) y con plata movida, es el
  // 100 %: apareció mercadería de la nada.
  const porcentaje = valorQueHabia > 0 ? (plataMovida / valorQueHabia) * 100 : plataMovida > 0 ? 100 : 0;
  const grande =
    plataMovida > 0 &&
    (plataMovida > umbral.pesos || (porcentaje > umbral.porcentaje && plataMovida >= umbral.piso));
  return { plata, plataMovida, porcentaje: Math.round(porcentaje * 10) / 10, grande, productos: detalle };
}
