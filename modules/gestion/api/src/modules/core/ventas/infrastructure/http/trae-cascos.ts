/**
 * ¿EL PEDIDO TRAE EL RENGLÓN DEL CASCO? (29-11-2026, #32 de la lista).
 *
 * Con Envases apagado, la pantalla no cobra cascos, pero el servidor los
 * aceptaba igual: un renglón con `garantiaEnvase` va sin IVA. Esto mira el
 * cuerpo crudo de `POST /ventas` (`lineas`) y `POST /ventas/:id/lineas`
 * (`linea`) para que `ModuloGuard` exija el módulo solo cuando hay casco: la
 * venta sin cascos sigue andando con Envases apagado.
 *
 * La venta de la caja instalada no se mira: no cobra cascos, y lo que ya salió
 * impreso con su folio tiene que poder subir igual.
 */
export function traeCascos(pedido: { body?: unknown }): boolean {
  const cuerpo = pedido.body;
  if (cuerpo === null || typeof cuerpo !== 'object') return false;
  const { lineas, linea } = cuerpo as { lineas?: unknown; linea?: unknown };
  const deLaVenta: unknown[] = Array.isArray(lineas) ? (lineas as unknown[]) : [];
  const renglones = [...deLaVenta, ...(linea === undefined ? [] : [linea])];
  return renglones.some(
    (r) => r !== null && typeof r === 'object' && (r as { garantiaEnvase?: unknown }).garantiaEnvase === true,
  );
}
