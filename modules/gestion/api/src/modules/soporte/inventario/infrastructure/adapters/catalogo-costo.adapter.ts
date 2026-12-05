import { Injectable, Logger } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { PonderarCostoPorCompraUseCase } from '@modules/catalogo/application/producto/ponderar-costo-por-compra.use-case';
import { CorregirCostoPorNotaDeCreditoUseCase } from '@modules/catalogo/application/producto/corregir-costo-por-nota-de-credito.use-case';
import { ConfiguracionTenantRepository } from '@modules/tenancy/domain/repositories/configuracion-tenant.repository';
import { CostoDelProductoPort } from '../../application/ports/costo-del-producto.port';

/**
 * Cumple `CostoDelProductoPort` con el catálogo.
 *
 * YA NO SE TRAGA EL ERROR. Antes lo hacía a propósito ("la mercadería ya
 * entró"), y ese silencio era la mitad del hallazgo del costo: la ponderación
 * que fallaba no se recuperaba nunca y el margen quedaba falso sin que nadie
 * lo supiera. Hoy la ponderación tiene su marca de idempotencia (el renglón
 * del historial con la referencia de la entrada), así que dejar subir el
 * error es SEGURO: el buzón reintenta el evento, la entrada de stock sale por
 * "ya estaba" sin duplicar, y la ponderación que faltó se completa — o el
 * fracaso termina visible en la bandeja, que es mejor que un costo mentiroso.
 * La carga manual por HTTP no pasa por acá (no manda precio), así que ningún
 * comerciante se queda sin poder cargar su factura por esto.
 */
@Injectable()
export class CatalogoCostoAdapter implements CostoDelProductoPort {
  private readonly logger = new Logger(CatalogoCostoAdapter.name);

  constructor(
    private readonly ponderar: PonderarCostoPorCompraUseCase,
    private readonly corregirPorNota: CorregirCostoPorNotaDeCreditoUseCase,
    private readonly configuraciones: ConfiguracionTenantRepository,
  ) {}

  async loActualizaLaCompra(): Promise<boolean> {
    // Sin configuración cargada, encendido: es el valor con el que nace todo
    // negocio, y apagarlo por no encontrar la fila sería apagarlo en silencio.
    const configuracion = await this.configuraciones.buscarPorTenantId(
      UniqueEntityId.desde(TenantContext.currentTenantId()),
    );
    return configuracion === null ? true : configuracion.elCostoLoActualizaLaCompra;
  }

  async ponderarPorCompra(input: {
    productoId: string;
    saldoPrevio: number;
    unidadesIngresadas: number;
    netoPagado: number;
    referenciaId: string | null;
    origen?: 'compra' | 'juntar';
  }): Promise<void> {
    try {
      await this.ponderar.execute(input);
    } catch (error) {
      // El log queda (es lo que se ve primero al depurar), el error sube.
      this.logger.error(
        `No se pudo recalcular el costo del producto ${input.productoId} con esta compra`,
        error instanceof Error ? error.stack : error,
      );
      throw error;
    }
  }

  async corregirPorNotaDeCredito(input: {
    productoId: string;
    saldoAntes: number;
    unidadesQueSalen: number;
    netoDevuelto: number;
    unidadesDeLaFactura?: number | null;
    referenciaId: string;
  }): Promise<void> {
    await this.corregirPorNota.execute(input);
  }
}
