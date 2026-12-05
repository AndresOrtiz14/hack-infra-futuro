/**
 * EL COBRO SE VE DESDE EL LOCAL DONDE ENTRÓ SU PLATA (24-10-2026).
 *
 * Un cobro entra a una cuenta del local (la caja, la máquina integrada) o a
 * una del negocio ("Máquina de tarjetas por cobrar", que comparten los
 * locales). La del negocio no tiene local, y contarla entera en cada local
 * hacía que el arqueo del Centro esperara como suyas las ventas con tarjeta
 * del Norte: descuadre, y una ficha de descuadres para un cajero que no se
 * equivocó. En una cuenta del negocio, cada cobro es del local que anotó el
 * kardex al entrar la plata (`cobro:{id}`); los de antes de que el kardex
 * guardara el local se siguen viendo en todos, como siempre.
 *
 * `local` es el parámetro del local (`$3`, `$4`): nulo = todos los locales.
 * Pide los alias `c` (tesoreria_cobros) y `cu` (la cuenta de destino).
 * Nació en la conciliación de tarjetas (19-10) y ahora la usan también el
 * arqueo y el detalle del cierre.
 */
export function cobroDelLocal(local: string): string {
  return `(${local}::uuid IS NULL OR cu.sucursal_id = ${local}::uuid OR (cu.sucursal_id IS NULL AND NOT EXISTS (
            SELECT 1 FROM tesoreria_movimientos_caja m
             WHERE m.tenant_id = c.tenant_id AND m.referencia_id = 'cobro:' || c.id::text
               AND m.sucursal_id IS NOT NULL AND m.sucursal_id <> ${local}::uuid)))`;
}
