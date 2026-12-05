import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { StockRepository } from '../../domain/repositories/stock.repository';
import { PasarExistenciasAlJuntarUseCase } from '../../application/pasar-existencias-al-juntar.use-case';
import { CostoDelProductoPort } from '../../application/ports/costo-del-producto.port';

/** Forma real publicada por `catalogo` — ver `producto-juntado.event.ts`. */
interface ProductoJuntadoEvent extends DomainEvent {
  productoViejoId: string;
  equivalencia: number;
  /** Ausente en los eventos de antes de la revisión del 24-10. */
  costoViejo?: number | null;
}

/**
 * Una ficha pasó a ser presentación de otra: su stock pasa al producto base,
 * convertido, EN CADA LOCAL DONDE TENÍA FICHA, abierto o cerrado. Antes eran
 * solo los abiertos, y el local cerrado con cinco six-packs al juntar quedaba,
 * al reabrirlo, con la lata en 0 y la ficha vieja con los cinco (revisión del
 * 24-10). Abre el scope de cada local a mano porque también corre desde el
 * poller del outbox, que no tiene local activo (mismo criterio que
 * `OnComoSeReponeCambiadoHandler`).
 */
@Injectable()
export class OnProductoJuntadoHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    private readonly pasar: PasarExistenciasAlJuntarUseCase,
    private readonly stocks: StockRepository,
    private readonly costos: CostoDelProductoPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('producto.juntado', (evento) => this.manejar(evento as ProductoJuntadoEvent));
  }

  private async manejar(evento: ProductoJuntadoEvent): Promise<void> {
    // El costo ANTES de mover nada: se pondera con lo que la base tenía y lo
    // que va a entrar, y la marca `juntar:{vieja}` hace que la reentrega (con
    // parte del stock ya pasado) no vuelva a ponderar.
    await this.ponderarElCostoDeLaBase(evento);
    for (const localId of await this.stocks.localesConFicha(UniqueEntityId.desde(evento.productoViejoId))) {
      await SucursalContext.runEn(localId, () =>
        this.pasar.execute(
          {
            deProductoId: evento.productoViejoId,
            aProductoId: evento.aggregateId,
            equivalencia: Number(evento.equivalencia),
          },
          localId,
        ),
      );
    }
  }

  /**
   * EL COSTO DE LA BASE CON LO QUE ENTRA (revisión del 24-10). 6 latas a
   * $1.000 y 10 six-packs a $3.000 quedaban en 66 latas a $1.000, y lo que de
   * verdad costaron es $545 la lata. Lo que entra se valoriza al costo de la
   * ficha vieja dividido por la equivalencia, contra todo lo que el negocio
   * tiene de las dos (los locales en negativo cuentan como cero, lo que va en
   * camino cuenta). Sin costo en la vieja no hay con qué valorizar: no se toca.
   */
  private async ponderarElCostoDeLaBase(evento: ProductoJuntadoEvent): Promise<void> {
    const costoViejo = evento.costoViejo === undefined || evento.costoViejo === null ? null : Number(evento.costoViejo);
    const equivalencia = Number(evento.equivalencia);
    if (costoViejo === null || !Number.isFinite(costoViejo) || costoViejo < 0) return;
    if (!Number.isFinite(equivalencia) || equivalencia <= 0) return;
    const queEntra = await this.stocks.saldoDelNegocio(UniqueEntityId.desde(evento.productoViejoId));
    if (queEntra <= 0) return;
    await this.costos.ponderarPorCompra({
      productoId: evento.aggregateId,
      saldoPrevio: await this.stocks.saldoDelNegocio(UniqueEntityId.desde(evento.aggregateId)),
      unidadesIngresadas: Math.round(queEntra * equivalencia * 1000) / 1000,
      netoPagado: queEntra * costoViejo,
      referenciaId: `juntar:${evento.productoViejoId}`,
      origen: 'juntar',
    });
  }
}
