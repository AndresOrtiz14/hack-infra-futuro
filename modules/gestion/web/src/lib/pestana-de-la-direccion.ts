/**
 * QUÉ PESTAÑA PIDE LA DIRECCIÓN.
 *
 * Las pestañas de Configuración viven en el hash (`#sii`): un enlace abre
 * directo ahí y volver atrás la conserva. Pero la pasarela de pago vuelve con
 * `?pestana=plan&suscripcion=ok` (PRD del onboarding, O3-RF5), y los avisos del
 * plan llevan a `?pestana=plan`: sin leer eso, el dueño volvía de pagar y caía
 * en "Mi negocio" sin ver si el pago había salido.
 *
 * El hash manda cuando está: es lo que la persona tocó después de llegar.
 */
export function pestanaDeLaDireccion<T extends string>(
  hash: string,
  busqueda: string,
  validas: readonly T[],
  porDefecto: T,
): T {
  const delHash = hash.replace(/^#/, '')
  const pedida = delHash !== '' ? delHash : (new URLSearchParams(busqueda).get('pestana') ?? '')
  return (validas as readonly string[]).includes(pedida) ? (pedida as T) : porDefecto
}
