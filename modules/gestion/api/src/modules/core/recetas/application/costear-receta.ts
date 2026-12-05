import { convertirALaUnidadDelStockEstricto } from '../domain/unidades';

export interface InsumoDeRecetaDTO {
  insumoId: string;
  nombre: string;
  /** Cuánto se consume por UNA unidad del plato. */
  cantidad: number;
  /** En qué unidad está escrita la línea. `null` = la misma del insumo. */
  unidad: string | null;
  /** Lo que cuesta una unidad del insumo. `null` si no está cargado. */
  costoUnitario: number | null;
  /** Lo que aporta este insumo al costo del plato. `null` si no se puede saber. */
  costo: number | null;
}

export interface RecetaDTO {
  platoId: string;
  insumos: InsumoDeRecetaDTO[];
  /**
   * Lo que cuesta armar el plato.
   *
   * `null` si a ALGÚN insumo le falta el costo: sumar los que sí tienen daría
   * un costo más bajo que el real y un margen inventado, que es peor que decir
   * "todavía no lo puedo calcular".
   */
  costo: number | null;
  /** Cuántos insumos no tienen costo cargado, para que la pantalla lo diga. */
  insumosSinCosto: number;
  /**
   * Cuántos insumos están escritos en una unidad que no se puede pasar a la del
   * stock (gramos contra litros).
   *
   * Va aparte de `insumosSinCosto` porque el arreglo es otro: ahí falta cargar
   * un número, acá hay que corregir la unidad. Decir "le falta el costo" cuando
   * el costo está cargado manda a la persona a mirar donde no es.
   */
  insumosSinConvertir: number;
  /** Lo que se cobra por el plato, IVA incluido, como está en su ficha. */
  precio: number;
  /**
   * Lo que deja el plato, SIN IVA.
   *
   * El IVA no es del negocio: se le debe al SII. Contarlo como ganancia haría
   * que un plato que pierde plata pareciera que deja.
   */
  deja: number | null;
  /** Lo que deja sobre lo que cuesta, en porcentaje. */
  margenPct: number | null;
}

/**
 * La cantidad de la receta, pasada a la unidad en que se lleva el stock.
 *
 * `null` cuando las unidades son de familias distintas (gramos contra litros):
 * ahí no hay número que devolver sin inventarlo.
 *
 * NO SE PROPAGA EL ERROR, a diferencia del descuento. Al descontar, cortar es
 * lo correcto: mejor no mover el stock que moverlo mal. Acá cortar rompería
 * justo la pantalla donde se arregla la unidad, y la persona quedaría con una
 * receta que no puede abrir ni corregir. El plato queda sin costo, la pantalla
 * dice por qué, y el resto de la carta se sigue viendo.
 */
function enLaUnidadDelStock(
  cantidad: number,
  unidadDeLaReceta: string | null,
  unidadDelStock: string | undefined,
): number | null {
  try {
    return convertirALaUnidadDelStockEstricto(cantidad, unidadDeLaReceta, unidadDelStock ?? null);
  } catch {
    return null;
  }
}

/**
 * Costea un plato a partir de su receta y los costos de hoy del catálogo.
 *
 * Usa el costo ACTUAL de cada insumo, no el del día que se cargó la receta:
 * sirve para decidir qué empujar en la carta hoy, no para contabilidad. Es la
 * misma regla que ya usa el reporte de margen por producto.
 */
export function costear(
  insumos: Array<{ insumoId: string; cantidad: number; unidad?: string | null }>,
  delCatalogo: Map<string, { nombre: string; costo: number | null; unidad: string }>,
  plato: { precio: number; tasaIva: string } | undefined,
): Omit<RecetaDTO, 'platoId'> {
  const detalle = insumos.map((i) => {
    const insumo = delCatalogo.get(i.insumoId);
    const costoUnitario = insumo?.costo ?? null;
    // EL COSTO SE MIDE EN LA UNIDAD DEL STOCK, igual que el descuento.
    //
    // El costo del catálogo es por unidad de stock: la carne está a $8.000 el
    // kilo porque así se compra. La receta está escrita como piensa el
    // cocinero, "250 g". Multiplicar el costo por 250 daba $2.000.000 de carne
    // en un plato de $12.000, y el margen salía en menos infinito.
    //
    // El descuento de stock ya convertía; esta cuenta no, así que el mismo
    // plato bajaba 0,25 kg del depósito y decía costar mil veces eso.
    const enUnidadDelStock = enLaUnidadDelStock(i.cantidad, i.unidad ?? null, insumo?.unidad);
    return {
      insumoId: i.insumoId,
      nombre: insumo?.nombre ?? 'Insumo',
      cantidad: i.cantidad,
      unidad: i.unidad ?? null,
      costoUnitario,
      costo:
        costoUnitario === null || enUnidadDelStock === null
          ? null
          : Math.round(costoUnitario * enUnidadDelStock),
    };
  });

  const sinCosto = detalle.filter((d) => d.costoUnitario === null).length;
  const sinConvertir = detalle.filter((d) => d.costoUnitario !== null && d.costo === null).length;
  const costo =
    sinCosto > 0 || sinConvertir > 0 || detalle.length === 0
      ? null
      : detalle.reduce((suma, d) => suma + (d.costo ?? 0), 0);

  const precio = plato?.precio ?? 0;
  // El precio de la carta es BRUTO (lo que paga el cliente). El margen se mide
  // contra el neto, porque el IVA se le debe al SII.
  const tasa = Number(plato?.tasaIva ?? '19');
  const neto = tasa === 0 ? precio : Math.round(precio / (1 + tasa / 100));
  const deja = costo === null ? null : neto - costo;

  return {
    insumos: detalle,
    costo,
    insumosSinCosto: sinCosto,
    insumosSinConvertir: sinConvertir,
    precio,
    deja,
    margenPct: costo === null || costo === 0 ? null : Math.round(((deja as number) / costo) * 100),
  };
}
