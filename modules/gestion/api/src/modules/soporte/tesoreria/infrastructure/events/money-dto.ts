/**
 * Extrae el monto en pesos de un campo `Money` de un evento de dominio,
 * tolerando las formas en que puede llegar a un handler:
 * - la instancia real de `Money` (camino rápido de `DomainEventBus.publish`,
 *   en proceso: `.pesos` funciona vía el getter del VO),
 * - el objeto plano `{ pesos }` post-round-trip JSON del outbox — desde que
 *   `Money` define `toJSON()` (ver `@shared/domain/value-objects/money.vo.ts`),
 *   es la forma normal de cualquier evento nuevo que pase por el outbox, o
 * - el objeto plano LEGACY `{ props: { pesos } }` — eventos que ya quedaron
 *   serializados en el outbox ANTES de que `Money.toJSON()` existiera. Este
 *   caso es el que justifica mantener el fallback `props.pesos` acá.
 *
 * También acepta ya-un-número, por si el evento decide exponerlo simplificado
 * (como `CobroRegistradoEvent.total`, que ya es `number`).
 *
 * NOTA: el bug de raíz — `Money` no sobrevivía el round-trip por el outbox —
 * ya está arreglado en `Money.toJSON()` (y de paso en los demás VOs que lo
 * embeben: `Rut`, `ReceptorFiscal`, `TotalesComprobante`, usados por
 * `comprobante.emitido`/`nota-credito.emitida`/`nota-debito.emitida`). Este
 * helper sigue vivo solo por compatibilidad con eventos viejos ya persistidos
 * en el outbox con la forma `{ props: { pesos } }`; no hace falta para
 * eventos nuevos, pero tolerarlos no cuesta nada.
 */
export function pesosDesde(valor: unknown): number {
  if (typeof valor === 'number') {
    return valor;
  }
  if (valor != null && typeof valor === 'object') {
    const candidato = valor as { pesos?: unknown; props?: { pesos?: unknown } };
    if (typeof candidato.pesos === 'number') {
      return candidato.pesos;
    }
    if (typeof candidato.props?.pesos === 'number') {
      return candidato.props.pesos;
    }
  }
  throw new Error(`No se pudo leer un monto en pesos de: ${JSON.stringify(valor)}`);
}
