/**
 * EL BUSCADOR DE "MIS VENTAS", RESUELTO EN LA BASE Y CON UN SOLO CRITERIO.
 *
 * POR QUÉ EXISTE: la pantalla filtraba el texto sobre lo que ya había bajado, y
 * lo que baja es una tanda de 100. Con 209 ventas en el mes, buscar la boleta
 * 17 o "Jamón" contestaba "No hay ventas en este período" aunque estuvieran ahí:
 * no estaban en las 100 cargadas. Peor todavía, era una respuesta con cara de
 * certeza, así que el que la leía cerraba la pantalla convencido de que esa
 * venta no existía.
 *
 * EL CRITERIO VIVE ACÁ Y NO EN CADA CONSULTA porque son dos las que tienen que
 * contestar lo mismo: el listado (`listar()` del repositorio) y el resumen
 * (`ResumenVentasQuery`), que es el que pinta los tres números grandes de
 * arriba. Si cada una entendiera "Jamón" a su manera, la tabla mostraría tres
 * boletas y el número de arriba diría otra cosa, que es exactamente el bug que
 * esto viene a cerrar.
 *
 * QUÉ SE BUSCA, con las palabras del mostrador:
 *  - EL NÚMERO DEL PAPEL. El cliente vuelve con la boleta en la mano y lo que
 *    lee es el folio. Se mira el folio que fiscal asignó al emitir
 *    (`documentos_tributarios`, el mismo que imprime el ticket desde el primer
 *    segundo), el folio que la venta guarda cuando el SII la acepta, y el
 *    correlativo interno, que es el que alguien pudo haber anotado a mano.
 *  - EL NOMBRE DE LO VENDIDO. "Jamón" tiene que encontrar la venta que lleva
 *    jamón, que es como se busca cuando no se anotó el número.
 *  - EL CLIENTE, por nombre, razón social o RUT. El RUT se compara sin puntos
 *    de los dos lados: en la pantalla se escribe con puntos y en la base está
 *    guardado como venga.
 *
 * ES UNA COINCIDENCIA PARCIAL, igual que la que hacía la pantalla ("jam"
 * encuentra "Jamón"), y no distingue mayúsculas. Los acentos sí importan, como
 * antes: "jamon" no encuentra "Jamón". Cambiar eso pide la extensión `unaccent`
 * en la base y es otra conversación.
 */

/**
 * Deja el texto listo para un LIKE: recortado, y con los comodines del
 * buscador tratados como lo que son, letras.
 *
 * Sin esto, escribir `%` en el buscador devolvía TODAS las ventas (es el
 * comodín de LIKE), y un `_` daba resultados que nadie pidió. La barra invertida
 * es el escape por defecto de Postgres, así que escaparla también.
 *
 * Devuelve `null` cuando no hay nada que buscar: quien recibe `null` no aplica
 * ninguna condición y el filtro queda como si no hubiera buscador.
 */
export function textoDeBusqueda(busca?: string): string | null {
  const limpio = (busca ?? '').trim();
  if (limpio === '') return null;
  return limpio.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * La condición SQL del buscador, para pegar en un WHERE.
 *
 * `alias` es el de `comprobantes_venta` en la consulta que la usa, y
 * `parametro` es cómo se escribe ahí el texto buscado: `:busca` en el
 * QueryBuilder de TypeORM, `$3` en una consulta con parámetros posicionales.
 * Las dos formas terminan mandando el MISMO texto a la MISMA condición.
 */
export function condicionDeBusqueda(alias: string, parametro: string): string {
  const como = (columna: string) => `${columna} ILIKE '%' || ${parametro} || '%'`;
  // El RUT se compara sin puntos de los dos lados. El `<> ''` no es paranoia:
  // sin él, buscar un punto solo dejaría la condición en '%%', que le da true a
  // cualquier fila con RUT.
  const comoRut = (columna: string) =>
    `(replace(${parametro}, '.', '') <> '' AND replace(COALESCE(${columna}, ''), '.', '') ILIKE '%' || replace(${parametro}, '.', '') || '%')`;
  return `(
    ${como(`${alias}.correlativo::text`)}
    OR ${como(`${alias}.folio::text`)}
    OR EXISTS (
      SELECT 1 FROM documentos_tributarios dt
       WHERE dt.documento_origen_id = ${alias}.id
         AND dt.folio IS NOT NULL
         AND ${como('dt.folio::text')}
    )
    OR EXISTS (
      SELECT 1 FROM lineas_venta lb
       WHERE lb.documento_id = ${alias}.id
         AND lb.documento_tipo = 'comprobante'
         AND ${como('lb.descripcion')}
    )
    OR EXISTS (
      SELECT 1 FROM clientes_clientes cb
       WHERE cb.id = ${alias}.cliente_id
         AND (${como('cb.nombre')} OR ${como('cb.razon_social')} OR ${comoRut('cb.rut')})
    )
    OR ${como(`${alias}.receptor->>'razonSocial'`)}
    OR ${comoRut(`${alias}.receptor->>'rut'`)}
  )`;
}

/**
 * CON QUÉ SE PAGÓ Y QUIÉN ATENDIÓ, los otros dos filtros de Mis ventas
 * (19-10-2026). Viven al lado del buscador por la misma razón: el listado y el
 * resumen los aplican con la misma condición, y los números de arriba hablan
 * de las mismas ventas que la tabla.
 *
 * El medio sale del cobro pagado imputado a la venta (como en el detalle). El
 * fiado no tiene cobro: es la venta a crédito fiscal sin ningún cobro pagado.
 */
export function condicionDeMedioPago(alias: string, parametro: string): string {
  const conCobro = (condicion: string) => `EXISTS (
      SELECT 1 FROM tesoreria_imputaciones_cobro im
        JOIN tesoreria_cobros co ON co.id = im.cobro_id
       WHERE im.venta_id = ${alias}.id AND co.estado = 'pagado'${condicion}
    )`;
  return `(
    (${parametro} = 'fiado' AND ${alias}.forma_pago = 'credito' AND NOT ${conCobro('')})
    OR (${parametro} <> 'fiado' AND ${conCobro(` AND co.medio_pago = ${parametro}`)})
  )`;
}

export function condicionDeVendedor(alias: string, parametro: string): string {
  return `${alias}.usuario_id = (${parametro})::uuid`;
}
