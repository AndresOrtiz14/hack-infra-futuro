import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  CertificacionDeBoleta,
  CertificacionDeBoletaProps,
} from '../../../domain/entities/certificacion-de-boleta.entity';
import {
  CertificacionDeBoletaRepository,
  CertificacionDeUnNegocio,
} from '../../../domain/repositories/certificacion-de-boleta.repository';

/** Una copia de lo guardado, para que el doble no comparta objetos con el test. */
function copiar(c: CertificacionDeBoleta): CertificacionDeBoletaProps {
  return structuredClone({
    postuladoEl: c.postuladoEl,
    setPedidoEl: c.setPedidoEl,
    usaSistemaGratuito: c.usaSistemaGratuito,
    foliosDePrueba: c.foliosDePrueba,
    siguienteFolio: c.siguienteFolio,
    envios: [...c.envios],
    reporte: c.reporte,
    revisionPedidaEl: c.revisionPedidaEl,
    aprobadoEl: c.aprobadoEl,
    declaracionEl: c.declaracionEl,
    desafiliadoEl: c.desafiliadoEl,
  });
}

/** Implementación en memoria de `CertificacionDeBoletaRepository` (para los specs). */
export class InMemoryCertificacionDeBoletaRepository implements CertificacionDeBoletaRepository {
  private readonly filas = new Map<string, { id: string; props: CertificacionDeBoletaProps; caf: string | null }>();
  /** Cuántos negocios emiten boletas de verdad: el test lo fija a mano. */
  negociosQueEmitenBoletas = 0;

  buscar(): Promise<CertificacionDeBoleta | null> {
    const fila = this.filas.get(TenantContext.currentTenantId());
    return Promise.resolve(
      fila === undefined
        ? null
        : CertificacionDeBoleta.desdePersistencia(structuredClone(fila.props), UniqueEntityId.desde(fila.id)),
    );
  }

  guardar(certificacion: CertificacionDeBoleta): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    const anterior = this.filas.get(tenantId);
    this.filas.set(tenantId, { id: certificacion.id.toString(), props: copiar(certificacion), caf: anterior?.caf ?? null });
    return Promise.resolve();
  }

  async guardarFoliosDePrueba(certificacion: CertificacionDeBoleta, cafXml: string): Promise<void> {
    await this.guardar(certificacion);
    this.filas.get(TenantContext.currentTenantId())!.caf = cafXml;
  }

  abrirFoliosDePrueba(): Promise<string | null> {
    return Promise.resolve(this.filas.get(TenantContext.currentTenantId())?.caf ?? null);
  }

  listarDeTodosLosNegocios(): Promise<CertificacionDeUnNegocio[]> {
    return Promise.resolve(
      [...this.filas.entries()].map(([negocioId, fila]) => ({
        negocioId,
        certificacion: CertificacionDeBoleta.desdePersistencia(structuredClone(fila.props), UniqueEntityId.desde(fila.id)),
      })),
    );
  }

  contarNegociosQueEmitenBoletas(): Promise<number> {
    return Promise.resolve(this.negociosQueEmitenBoletas);
  }
}
