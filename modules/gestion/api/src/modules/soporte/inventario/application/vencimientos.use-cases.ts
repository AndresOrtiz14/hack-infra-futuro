import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Vencimiento } from '../domain/entities/vencimiento.entity';
import { VencimientoRepository } from '../domain/repositories/vencimiento.repository';
import { RegistrarSalidaStockUseCase } from './registrar-salida-stock.use-case';
import { ErrorDeInventario } from '../inventario.exceptions';

export class VencimientoNoEncontradoException extends ErrorDeInventario {
  readonly code = 'VENCIMIENTO_NO_ENCONTRADO';

  constructor(id: string) {
    super(`No encontramos ese vencimiento. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

/** Cuántos días antes se empieza a avisar, si nadie dice otra cosa. */
export const DIAS_DE_AVISO_POR_DEFECTO = 7;

/**
 * Anota hasta cuándo dura lo que acaba de llegar.
 *
 * Se usa al recibir mercadería: llegaron 12 yogures que vencen el jueves. No
 * toca el stock —de eso se encarga la entrada de mercadería—, solo deja el
 * recordatorio para que el jueves no llegue de sorpresa.
 */
export class AnotarVencimientoUseCase {
  constructor(private readonly vencimientos: VencimientoRepository) {}

  async execute(input: { productoId: string; cantidad: number; fecha: string }): Promise<{ id: string }> {
    const vencimiento = Vencimiento.anotar({
      productoId: input.productoId,
      cantidad: input.cantidad,
      fecha: fechaDesdeIso(input.fecha),
    });
    await this.vencimientos.guardar(vencimiento);
    return { id: vencimiento.id.toString() };
  }
}

/**
 * Se pasó: lo que quedaba se tira.
 *
 * Baja el stock con motivo MERMA, que es donde esa plata perdida tiene que
 * aparecer para el que mira cuánto tiró en el mes. Antes esto se hacía a mano
 * en otra pantalla, o directamente no se hacía: el producto se iba a la basura
 * y el sistema seguía diciendo que estaba.
 */
export class DarDeBajaVencimientoUseCase {
  constructor(
    private readonly vencimientos: VencimientoRepository,
    private readonly salida: RegistrarSalidaStockUseCase,
  ) {}

  async execute(input: { id: string; cantidad?: number }): Promise<void> {
    const vencimiento = await this.vencimientos.buscarPorId(UniqueEntityId.desde(input.id));
    if (vencimiento === null) {
      throw new VencimientoNoEncontradoException(input.id);
    }
    // Por defecto se tira lo que de ese lote sigue en góndola, no lo que se
    // anotó: si el lote viejo ya se vendió, lo que hay en la heladera es el
    // nuevo, y tirarlo era botar lo fresco (revisión del 28-11-2026). El
    // comerciante puede corregirlo.
    const cantidad = input.cantidad ?? (await this.vencimientos.enRiesgo(vencimiento.id));
    // Primero el estado del lote: si la baja de stock falla (el producto quedó
    // sin ficha en este local), el aviso sigue prendido y se puede reintentar.
    if (cantidad > 0) {
      await this.salida.execute({
        productoId: vencimiento.productoId.toString(),
        cantidad,
        motivo: 'merma',
        // Un lote se da de baja UNA vez: si el toque se repite por un wifi
        // malo, el stock no baja dos veces.
        referenciaId: `vencimiento:${vencimiento.id.toString()}`,
      });
    }
    vencimiento.darDeBaja();
    await this.vencimientos.guardar(vencimiento);
  }
}

/**
 * Se vendió antes de vencer, que es lo que uno quiere que pase.
 *
 * No mueve stock: esa mercadería ya salió por la venta. Solo apaga el aviso.
 */
export class MarcarVencimientoVendidoUseCase {
  constructor(private readonly vencimientos: VencimientoRepository) {}

  async execute(input: { id: string }): Promise<void> {
    const vencimiento = await this.vencimientos.buscarPorId(UniqueEntityId.desde(input.id));
    if (vencimiento === null) {
      throw new VencimientoNoEncontradoException(input.id);
    }
    vencimiento.marcarVendido();
    await this.vencimientos.guardar(vencimiento);
  }
}

/** 'YYYY-MM-DD' sin pasar por UTC: `new Date('2026-08-07')` da el 6 en Chile. */
function fechaDesdeIso(iso: string): Date {
  const [anio, mes, dia] = iso.slice(0, 10).split('-').map(Number);
  return new Date(anio, mes - 1, dia);
}

