/**
 * LA DEVOLUCIÓN A LA TARJETA (S61, auditoría del 12-11-2026).
 *
 * Una nota de crédito o la anulación de una venta que se devolvió anulando el
 * cobro en la máquina deja un egreso en la cuenta de la tarjeta, anotado con su
 * medio (`debito` o `credito`) y con la referencia de la nota o de la venta.
 * El cobro de la venta sigue "vivo": se cobró de verdad. Pero esa plata no va a
 * llegar en el depósito, y la máquina la descuenta del voucher del día en que
 * se anuló. Por eso el cierre y la conciliación la restan ese día.
 *
 * Pide el alias `m` (tesoreria_movimientos_caja).
 */
export const ES_DEVOLUCION_A_LA_TARJETA = `(m.referencia_id LIKE 'nota-credito:%' OR m.referencia_id LIKE 'anulacion-venta:%')
            AND m.medio_pago IN ('debito', 'credito')
            AND m.delta < 0`;
