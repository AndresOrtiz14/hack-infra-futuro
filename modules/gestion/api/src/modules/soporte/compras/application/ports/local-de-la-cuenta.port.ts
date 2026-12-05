/**
 * De qué local es una cuenta de tesorería, visto desde compras.
 *
 * El gasto necesita saberlo para quedar en el local correcto: el pagado con la
 * caja de un local es de ese local. Es un puerto porque las cuentas son de
 * tesorería: compras no lee su tabla, le pregunta.
 */
export abstract class LocalDeLaCuentaPort {
  /**
   * `{ sucursalId }` con el local dueño de la cuenta, o `null` en `sucursalId`
   * si es del negocio (banco, billetera). Devuelve `null` a secas si la cuenta
   * no existe o no se puede usar desde el local donde está la sesión (la caja
   * de otro local).
   */
  abstract localDe(cuentaId: string): Promise<{ sucursalId: string | null } | null>;
}

