-- Sellos a mano desde la Caja, para cuando la venta no llega del sistema (o el local no tiene uno conectado).
ALTER TABLE movimientos_sellos DROP CONSTRAINT movimientos_sellos_motivo_check;
ALTER TABLE movimientos_sellos ADD CONSTRAINT movimientos_sellos_motivo_check
  CHECK (motivo IN ('compra','premio','anulacion','premio_revertido','inicial','vencimiento','manual'));
-- Quién lo hizo: lo que se suma a mano y lo que se canjea queda a nombre de la persona de la caja.
ALTER TABLE movimientos_sellos ADD COLUMN usuario_id uuid REFERENCES usuarios(id);
ALTER TABLE premios ADD COLUMN canjeado_por uuid REFERENCES usuarios(id);
