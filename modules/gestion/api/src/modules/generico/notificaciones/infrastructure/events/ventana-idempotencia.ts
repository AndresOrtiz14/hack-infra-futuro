/**
 * RN-02 (idempotencia): ventana corta dentro de la cual un mismo evento
 * (mismo tipo + misma referencia) no debe generar una notificación duplicada.
 * Cubre la doble entrega estructural de `DomainEventBus` (camino rápido +
 * replay del outbox, ver `comprobante-emitido.handler.ts`).
 */
export const VENTANA_IDEMPOTENCIA_MINUTOS = 60;
