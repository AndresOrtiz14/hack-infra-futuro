/**
 * LA FÓRMULA DEL TOTAL DE UNA LÍNEA DE VENTA, ESCRITA UNA SOLA VEZ.
 *
 * Los comprobantes NO guardan totales: se derivan de sus líneas (decisión vieja
 * del dominio, `TotalesComprobante.desdeItems`). Cada reporte que necesita
 * "cuánto vendió" tiene que rehacer esa cuenta EN SQL, y hasta acá cada consulta
 * la reescribía a su manera: los reportes y el libro multiplicaban precio por
 * cantidad sin redondear la línea y reconstruían el bruto de las líneas netas
 * unidad por unidad, mientras el arqueo de caja replicaba la cuenta del dominio.
 * Con las ventas de hoy —todas a precio de góndola, unidades enteras y sin
 * descuento— las dos cuentas dan igual. Con una balanza, un descuento o una
 * línea cargada en modo neto dejan de dar igual, y entonces Reportes y Caja
 * muestran cifras distintas por la misma venta.
 *
 * Acá vive la ÚNICA cuenta, la del dominio. Para no desviarse de ella, el
 * espejo de cada expresión está en el dominio:
 *
 *   `netoDeLinea`  ←→ `LineaVenta.subtotal()`
 *   `ivaDeLinea`   ←→ `LineaVenta.ivaLinea()`
 *   `totalDeLinea` ←→ `subtotal() + ivaLinea()`
 *   `ivaDeLasNetasGravadas` ←→ `TasaIva.IVA_19.montoIvaSobre(netoGravadoLegacy)`
 *
 * y `test/totales-de-linea.e2e-spec.ts` corre las dos contra los mismos datos
 * (líneas netas, con descuento y fraccionadas) y exige que coincidan al peso.
 *
 * LOS DOS MODOS DE UNA LÍNEA:
 *
 * - MODO BRUTO (`precio_unitario_bruto` cargado): la línea se vendió al precio
 *   de góndola. El bruto de la línea manda y es EXACTO —round(precio × cantidad)
 *   menos el descuento, que también es bruto—; el neto y el IVA se derivan de
 *   ahí, así que neto + IVA reproduce peso a peso lo que paga el cliente.
 *
 * - MODO NETO (legacy, sin `precio_unitario_bruto`): la línea se cargó sin IVA.
 *   Su neto es round(precio × cantidad) y su IVA NO es de la línea: el dominio
 *   lo calcula POR DOCUMENTO, como el 19% de la suma de los netos gravados. Por
 *   eso `totalDeLinea` no lo incluye y hay que sumarlo aparte con
 *   `ivaDeLasNetasGravadas` (o usar `COLUMNAS_DE_LINEA` + `TOTAL_DEL_DOCUMENTO`,
 *   que es justo eso).
 *
 * El parámetro `l` de cada función es el alias que la consulta le puso a
 * `lineas_venta`.
 */

/** El bruto exacto de una línea en modo bruto: round(precio × cantidad) − descuento. */
const subtotalBruto = (l: string): string =>
  `(ROUND(${l}.precio_unitario_bruto * ${l}.cantidad) - ${l}.descuento)`;

/** `true` en las líneas cargadas en modo neto Y gravadas: su IVA es del documento, no de la línea. */
export const esNetaGravada = (l = 'l'): string =>
  `(${l}.precio_unitario_bruto IS NULL AND ${l}.tasa_iva <> '0')`;

/**
 * El NETO de la línea, redondeado al peso (`LineaVenta.subtotal()`).
 *
 * En modo bruto el neto se saca del bruto de la LÍNEA COMPLETA, no del precio
 * por unidad: así el error de redondeo es de un peso por línea y no de uno por
 * unidad vendida. En una línea exenta el neto ES el bruto, no hay nada que
 * sacarle.
 */
export const netoDeLinea = (l = 'l'): string => `
  (CASE WHEN ${l}.precio_unitario_bruto IS NULL
             THEN ROUND(${l}.precio_unitario * ${l}.cantidad)
        WHEN ${l}.tasa_iva = '0'
             THEN ${subtotalBruto(l)}
        ELSE ROUND(${subtotalBruto(l)} / (1 + ${l}.tasa_iva::numeric / 100))
   END)`;

/**
 * El IVA PROPIO de la línea (`LineaVenta.ivaLinea()`): bruto − neto, y solo en
 * modo bruto gravado. Las exentas no lo tienen y las netas lo calculan por
 * documento (ver `ivaDeLasNetasGravadas`).
 */
export const ivaDeLinea = (l = 'l'): string => `
  (CASE WHEN ${l}.precio_unitario_bruto IS NULL OR ${l}.tasa_iva = '0'
             THEN 0
        ELSE ${subtotalBruto(l)} - ROUND(${subtotalBruto(l)} / (1 + ${l}.tasa_iva::numeric / 100))
   END)`;

/**
 * LO QUE LA LÍNEA APORTA AL TOTAL DEL DOCUMENTO: neto + su IVA.
 *
 * En modo bruto es el precio de góndola ya rebajado, o sea exactamente lo que
 * paga el cliente por esa línea. En modo neto es SOLO el neto: el IVA de esas
 * líneas se suma por documento.
 */
export const totalDeLinea = (l = 'l'): string => `(${netoDeLinea(l)} + ${ivaDeLinea(l)})`;

/**
 * El IVA de las líneas netas de UN documento: 19% de la suma de sus netos
 * gravados, redondeado al peso. `sumaDeNetos` es la expresión que suma
 * `netoDeLinea` sobre las líneas del documento que cumplen `esNetaGravada`.
 *
 * La tasa va fija en 0,19 porque así la fija el dominio (`TasaIva.IVA_19`): en
 * Chile el IVA es uno solo y la única otra tasa posible es exento.
 */
export const ivaDeLasNetasGravadas = (sumaDeNetos: string): string =>
  `ROUND(0.19 * COALESCE(${sumaDeNetos}, 0))`;

/**
 * EL BRUTO DE LA LÍNEA POR SÍ SOLA, para los cortes que NO son por documento
 * (cuánto vendió un producto, cuánto se movió una marca).
 *
 * Ahí el IVA de las líneas netas no se puede repartir bien, porque el dominio
 * lo calcula sobre la suma del documento y no sobre cada línea: se prorratea
 * como el 19% del neto de la línea. Contra el total del documento puede diferir
 * en algún peso por el redondeo, y por eso NO se usa donde el corte sí respeta
 * el documento — ahí va `totalDeLinea` con su `ivaDeLasNetasGravadas`.
 */
export const brutoDeLinea = (l = 'l'): string => `
  (${totalDeLinea(l)}
   + CASE WHEN ${esNetaGravada(l)} THEN ${ivaDeLasNetasGravadas(netoDeLinea(l))} ELSE 0 END)`;

/**
 * Las tres columnas que necesita cualquier consulta que agrupe POR DOCUMENTO.
 * Se ponen en un CTE de líneas y después se cierra con `TOTAL_DEL_DOCUMENTO`.
 */
export const COLUMNAS_DE_LINEA = (l = 'l'): string => `
  ${netoDeLinea(l)} AS neto_de_linea,
  ${totalDeLinea(l)} AS total_de_linea,
  ${esNetaGravada(l)} AS es_neta_gravada`;

/**
 * El total del documento, sobre las columnas de `COLUMNAS_DE_LINEA` y con un
 * `GROUP BY` que agrupe por documento. Es la suma de lo que aporta cada línea
 * más el IVA de las netas, que recién acá se puede calcular.
 */
export const TOTAL_DEL_DOCUMENTO = `(SUM(total_de_linea) + ${ivaDeLasNetasGravadas(
  'SUM(neto_de_linea) FILTER (WHERE es_neta_gravada)',
)})`;

/**
 * LO QUE SE LE DEVOLVIÓ A UNA VENTA CON NOTAS DE CRÉDITO (28-11-2026), con la
 * misma cuenta del total de un documento. Solo las notas emitidas o
 * congeladas: un borrador no devolvió nada.
 *
 * Es para restarlo en los cortes que suman por documento (el día, el local, la
 * hora, el vendedor): el Resumen y Mis ventas ya decían "vendido" menos lo
 * devuelto de cada venta, y Reportes y el tablero decían "vendido" sin
 * restarlo. En la prueba del 28-11 eran $37.229 contra $40.909 por el mismo día.
 *
 * `documento` es la columna (con su alias) que trae el id de la venta.
 */
export const devueltoDeLaVenta = (documento: string): string => `
  COALESCE((
    SELECT sum(nota.total)
      FROM (SELECT ${TOTAL_DEL_DOCUMENTO} AS total
              FROM (SELECT ln.documento_id, ${COLUMNAS_DE_LINEA('ln')}
                      FROM notas_credito nc
                      JOIN lineas_venta ln ON ln.documento_id = nc.id AND ln.documento_tipo = 'nota_credito'
                     WHERE nc.comprobante_id = ${documento} AND nc.estado IN ('emitida', 'congelada')) lineas_de_la_nota
             GROUP BY documento_id) nota
  ), 0)`;
