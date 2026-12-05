/**
 * DE QUÉ LOCAL ES UN GASTO. Regla pura, sin I/O: quien llama ya averiguó de
 * quién es la cuenta y dónde está parada la sesión.
 *
 *  - Pagado con la caja de un local (el cajón del efectivo) → ese local. La
 *    plata salió de ese cajón, y es el arqueo de ese local el que baja.
 *  - Pagado con una cuenta del negocio (banco, billetera) parado en un local →
 *    ese local: es donde se hizo el gasto.
 *  - Desde "Todos los locales" con una cuenta del negocio → el local que se
 *    eligió, o ninguno: un gasto General del negocio (el contador, la patente)
 *    que no es de ningún local y no se reparte entre ellos.
 *  - `general` lo fuerza a General sin mirar la cuenta: la comisión de la
 *    máquina de tarjetas, que se cobra al negocio y no a un mostrador.
 *
 * `null` = General del negocio.
 *
 * Que la caja de otro local no se pueda usar desde un local lo resuelve quien
 * pregunta por la cuenta (desde un local, la caja ajena ni siquiera aparece);
 * acá se vuelve a mirar por si acaso, porque un gasto en el cajón equivocado es
 * plata mal contada en dos arqueos.
 */
export function localDelGasto(p: {
  /** El local dueño de la cuenta, o `null` si es del negocio. */
  localDeLaCuenta: string | null;
  /** Dónde está parada la sesión, o `null` en "Todos los locales". */
  localActivo: string | null;
  /** Solo cuenta desde "Todos los locales": el local elegido, o `null`/ausente para General. */
  localElegido?: string | null;
  general?: boolean;
}): { local: string | null } | { cajaDeOtroLocal: true } {
  if (p.general === true) {
    return { local: null };
  }
  if (p.localActivo !== null) {
    if (p.localDeLaCuenta !== null && p.localDeLaCuenta !== p.localActivo) {
      return { cajaDeOtroLocal: true };
    }
    return { local: p.localActivo };
  }
  if (p.localDeLaCuenta !== null) {
    return { local: p.localDeLaCuenta };
  }
  return { local: p.localElegido ?? null };
}
