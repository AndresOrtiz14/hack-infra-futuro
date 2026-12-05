import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { ErrorDeNegocio } from '@shared/error-de-negocio';
import { ErrorDefinitivoDeEvento } from '@shared/infrastructure/outbox/error-definitivo-de-evento';
import { ExplotarRecetaService } from '../../application/explotar-receta.service';
import { DescontarInsumoPort } from '../../application/ports/descontar-insumo.port';
import { RecetaRepository } from '../../domain/repositories/receta.repository';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  AlcanceDelNegocioPort,
  elNegocioUsaElModulo,
} from '@modules/identidad/application/ports/alcance-del-negocio.port';

/** Forma real de `SnapshotFiscal['lineas']` — ver `ventas/domain/snapshot-fiscal.ts`. */
interface LineaDelDocumento {
  numeroLinea: number;
  cantidad: number;
  productoId?: string | null;
}

interface ComprobanteEmitidoDTO extends DomainEvent {
  snapshot: { lineas: LineaDelDocumento[] };
  remitoOrigenId?: string | null;
}

/**
 * VENDER UN PLATO POR EL MOSTRADOR DESCUENTA SUS INSUMOS.
 *
 * Es la mitad que faltaba de la regla del inventario:
 *
 *   Un producto O lleva su propio stock, O se explota por receta.
 *   Nunca las dos, nunca ninguna.
 *
 * Inventario descuenta el producto que dice la línea. Cuando ese producto lo
 * arma la cocina no tiene ficha, así que no encontraba nada que descontar: lo
 * anotaba como advertencia en el log y seguía de largo. La receta no se
 * consultaba en ningún lado. Un restaurant chico que cobra en mesón perdía de
 * vista cerca de $3,5 millones al mes de mercadería: probado corriendo el
 * sistema, tres sandwiches vendidos con boleta dejaron el queso intacto.
 *
 * POR QUÉ ACÁ Y NO EN INVENTARIO: inventario es un módulo de soporte y recetas
 * es core. Que inventario dependiera de recetas invertiría la dirección de las
 * dependencias. El evento la deja como está, que es exactamente el mismo camino
 * que ya usa la producción de la panadería (`on-produccion-registrada.handler`).
 */
@Injectable()
export class OnComprobanteEmitidoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnComprobanteEmitidoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly explotar: ExplotarRecetaService,
    private readonly insumos: DescontarInsumoPort,
    private readonly recetas: RecetaRepository,
    /**
     * El plan y los módulos del negocio, lo mismo que mira el candado. Sin él
     * (pruebas) se descuenta como siempre.
     */
    @Optional() private readonly alcance?: AlcanceDelNegocioPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('comprobante.emitido', (evento) =>
      this.manejar(evento as ComprobanteEmitidoDTO),
    );
  }

  private async seUsanLasRecetas(): Promise<boolean> {
    if (this.alcance === undefined) return true;
    const alcance = await this.alcance.alcanceDe(TenantContext.currentTenantId());
    return elNegocioUsaElModulo(alcance, 'recetas');
  }

  private async manejar(evento: ComprobanteEmitidoDTO): Promise<void> {
    // LA MERCADERÍA YA SALIÓ, POR OTRO CAMINO.
    //
    // En el salón los insumos bajan cuando el plato SALE DE LA COCINA, que es
    // cuando se consumieron de verdad; y si nunca pasó por el pase, bajan al
    // cobrarlo, con la referencia de su línea de comanda. En los dos casos ya
    // están descontados cuando llega este evento, y volver a explotarlos acá
    // haría que el salón pasara de descontar de menos a descontar de más.
    //
    // La guía de despacho es el mismo caso, un renglón más arriba: la
    // mercadería salió al despacharla.
    if (evento.remitoOrigenId != null) return;

    // CON RECETAS APAGADO NO SE DESCUENTAN INSUMOS (29-11-2026). Apagar el
    // módulo escondía la pantalla, pero cada venta seguía bajando el pan y el
    // queso de las recetas que quedaron cargadas, y nadie podía entrar a
    // verlas. Se mira lo mismo que mira el candado: en el plan y encendido.
    if (!(await this.seUsanLasRecetas())) return;

    // SOLO LOS PRODUCTOS DE LA VENTA QUE TIENEN RECETA (29-11-2026). Una
    // consulta por venta, que trae la lista corta de los productos con receta.
    // Antes cada renglón preguntaba al catálogo entero, y el minimarket de 785
    // productos, que no tiene ninguna receta, lo pagaba en cada venta. Sin
    // recetas no hay nada que descontar: se sale acá.
    const conReceta = new Set((await this.recetas.listarPlatosConReceta()).map((id) => id.toString()));
    if (conReceta.size === 0) return;

    for (const linea of evento.snapshot.lineas) {
      if (linea.productoId == null) continue; // Renglón libre: no hay receta que explotar.
      // Sin receta no hay insumos que bajar: lo que baja es el producto, y de
      // eso se encarga inventario.
      if (!conReceta.has(linea.productoId)) continue;
      try {
        // `explotarAlVender` devuelve VACÍO si el producto lleva su propia
        // ficha de stock: ahí lo que baja es él, y de eso ya se encargó
        // inventario. Es lo que protege a la panadería, donde la harina bajó en
        // la producción y el pan baja al venderse.
        const salidas = await this.explotar.explotarAlVender(linea.productoId, linea.cantidad);
        if (salidas.length === 0) continue;
        await this.insumos.descontar(
          salidas.map((i) => ({
            insumoId: i.insumoId,
            cantidad: i.cantidad,
            // `numeroLinea` es estable entre entregas (1-based y determinístico
            // en `construirSnapshotFiscal`), así que la reentrega del evento
            // por el outbox no descuenta dos veces.
            referencia: `venta:${evento.aggregateId}:${linea.numeroLinea}:receta:${i.insumoId}`,
          })),
        );
      } catch (error) {
        // NO FRENA LA VENTA (el comprobante ya tomó folio y el camino rápido
        // del bus es best-effort), PERO EL ERROR YA NO SE TRAGA: se deja subir
        // para que el evento quede pendiente en el buzón y se reintente — el
        // catch mudo de antes lo marcaba como publicado y el descuento a
        // medias no se recuperaba nunca (P1). El reintento vuelve a pasar por
        // las líneas ya descontadas sin duplicarlas (referencia por línea e
        // insumo) y completa la que faltó. El fallo determinístico —la receta
        // circular, un dato imposible— fracasa con aviso en la bandeja en vez
        // de girar para siempre.
        this.logger.error(
          `Falló descontar los insumos de la venta ${evento.aggregateId}, línea ${linea.numeroLinea}`,
          error instanceof Error ? error.stack : error,
        );
        if (error instanceof ErrorDeNegocio) {
          throw new ErrorDefinitivoDeEvento(
            `No se pudieron descontar los insumos de la venta, y reintentar no lo va a arreglar: ${error.message}`,
          );
        }
        throw error;
      }
    }
  }
}
