import { DatosDteOrigen } from './datos-dte-origen';
import { TipoDte } from './value-objects/tipo-dte.vo';

/**
 * LA GARANTÍA DE LOS ENVASES, DONDE LA PIDE CADA FORMATO (24-10-2026).
 *
 * El casco no lleva IVA (Art. 28 inc. 3 del Reglamento del DL 825). Cómo se
 * declara depende del formato del documento:
 *
 *  - **Factura, factura exenta y sus notas** (Formato DTE v2.2): la línea va
 *    con `IndExe` 3, "garantía de depósito por envases", y su suma va en su
 *    propio total, `GrntDep` (campo 120), que entra al `MntTotal` (campo 124)
 *    sin pasar por el neto ni por el exento.
 *  - **Boleta y boleta exenta** (Formato Boletas v4.0): su `IndExe` solo
 *    admite 1, 2 y 6, y sus totales no tienen `GrntDep`. Ahí el casco va como
 *    no afecto (`IndExe` 1, que el formato describe "exento o no afecto") y
 *    suma en `MntExe`. El 2 (no facturable) no sirve: lo saca del `MntTotal`,
 *    y el cliente sí lo pagó.
 *
 * La venta lo guarda sumado en el exento, que es lo que es para el IVA. Esto
 * dice cuánto de ese exento es garantía en los documentos que la separan.
 */
export function garantiaDeEnvases(datos: Pick<DatosDteOrigen, 'detalles'>, tipoDte: TipoDte): number {
  if (tipoDte.esBoleta()) return 0;
  return datos.detalles.filter((d) => d.garantiaEnvase === true).reduce((suma, d) => suma + Math.round(d.monto), 0);
}

/** ¿Esta línea va como garantía de envases (`IndExe` 3) en este documento? */
export function esGarantiaEnElDocumento(detalle: DatosDteOrigen['detalles'][number], tipoDte: TipoDte): boolean {
  return detalle.garantiaEnvase === true && !tipoDte.esBoleta();
}
