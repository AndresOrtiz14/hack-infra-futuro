import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { IntentoCobroPos } from '../../../domain/entities/intento-cobro-pos.entity';
import { EstadoIntentoPos } from '../../../domain/value-objects/estado-intento-pos.vo';
import {
  IntentoCobroPosRepository,
  IntentoDeUnNegocio,
  ResultadoDeCrearIntento,
} from '../../../domain/repositories/intento-cobro-pos.repository';
import { IntentoCobroPosModificadoException } from '../../../pagos.exceptions';

/** Una copia independiente: dos lecturas del mismo cobro no comparten objeto, como dos pedidos de verdad. */
function copia(intento: IntentoCobroPos): IntentoCobroPos {
  return IntentoCobroPos.desdePersistencia(
    {
      terminalId: intento.terminalId,
      ventaId: intento.ventaId,
      monto: intento.monto,
      medioPago: intento.medioPago,
      descripcion: intento.descripcion,
      estado: intento.estado,
      referenciaProveedor: intento.referenciaProveedor,
      motivoRechazo: intento.motivoRechazo,
      sucursalId: intento.sucursalId,
      cajaId: intento.cajaId,
      usuarioId: intento.usuarioId,
      tarjeta: intento.tarjeta !== null ? { ...intento.tarjeta } : null,
      autorizacion: intento.autorizacion,
      respuestaProveedor: intento.respuestaProveedor,
      creado: intento.creado,
      vence: intento.vence,
      consultadoEn: intento.consultadoEn,
      resueltoEn: intento.resueltoEn,
      ventaRevisadaEn: intento.ventaRevisadaEn,
      sinVentaDesde: intento.sinVentaDesde,
      motivoSinVenta: intento.motivoSinVenta,
      version: intento.version,
    },
    UniqueEntityId.desde(intento.id.toString()),
  );
}

const ocupaLaVenta = (intento: IntentoCobroPos): boolean =>
  intento.estado.estaVivo() || intento.estado.equals(EstadoIntentoPos.APROBADO);

/**
 * Implementación en memoria de `IntentoCobroPosRepository` (para los specs).
 * Cumple las mismas reglas que la de Postgres —una venta, un cobro vivo o
 * aprobado; guardar solo con la versión leída— para que los casos de uso se
 * puedan probar contra ellas sin base.
 */
export class InMemoryIntentoCobroPosRepository
  extends InMemoryRepository<IntentoCobroPos>
  implements IntentoCobroPosRepository
{
  crear(intento: IntentoCobroPos): Promise<ResultadoDeCrearIntento> {
    const mismo = this.store.get(intento.id.toString());
    if (mismo !== undefined) {
      return Promise.resolve({ creado: false, existente: copia(mismo) });
    }
    const ventaId = intento.ventaId;
    const ocupada =
      ventaId !== null
        ? this.todos().find((otro) => otro.ventaId !== null && otro.ventaId.equals(ventaId) && ocupaLaVenta(otro))
        : undefined;
    if (ocupada !== undefined) {
      return Promise.resolve({ creado: false, existente: copia(ocupada) });
    }
    this.store.set(intento.id.toString(), copia(intento));
    return Promise.resolve({ creado: true });
  }

  override guardar(intento: IntentoCobroPos): Promise<void> {
    const guardado = this.store.get(intento.id.toString());
    if (guardado === undefined || guardado.version !== intento.version) {
      return Promise.reject(new IntentoCobroPosModificadoException(intento.id.toString()));
    }
    intento.confirmarGuardado();
    this.store.set(intento.id.toString(), copia(intento));
    return Promise.resolve();
  }

  override buscarPorId(id: UniqueEntityId): Promise<IntentoCobroPos | null> {
    const guardado = this.store.get(id.toString());
    return Promise.resolve(guardado !== undefined ? copia(guardado) : null);
  }

  listarVivosDeLaMaquina(terminalId: UniqueEntityId): Promise<IntentoCobroPos[]> {
    return Promise.resolve(
      this.todos()
        .filter((intento) => intento.terminalId.equals(terminalId) && intento.estado.estaVivo())
        .sort((a, b) => b.creado.getTime() - a.creado.getTime())
        .map(copia),
    );
  }

  listarSinVenta(): Promise<IntentoCobroPos[]> {
    const enLaBandeja = (intento: IntentoCobroPos) =>
      intento.estado.equals(EstadoIntentoPos.APROBADO) || intento.estado.equals(EstadoIntentoPos.CANCELADO);
    return Promise.resolve(
      this.todos()
        .filter((intento) => enLaBandeja(intento) && intento.sinVentaDesde !== null)
        .map(copia),
    );
  }

  otroCobroDeLaVenta(ventaId: UniqueEntityId, intentoId: UniqueEntityId): Promise<IntentoCobroPos | null> {
    const otro = this.todos().find(
      (intento) =>
        intento.ventaId !== null && intento.ventaId.equals(ventaId) && !intento.id.equals(intentoId) && ocupaLaVenta(intento),
    );
    return Promise.resolve(otro !== undefined ? copia(otro) : null);
  }

  listarVivosEnTodosLosNegocios(desde: Date): Promise<IntentoDeUnNegocio[]> {
    return Promise.resolve(
      this.todosLosNegocios()
        .filter(({ valor }) => valor.estado.estaVivo() && valor.creado >= desde)
        .map(({ tenantId, valor }) => this.deUnNegocio(tenantId, valor)),
    );
  }

  listarAprobadosPorRevisarEnTodosLosNegocios(hasta: Date): Promise<IntentoDeUnNegocio[]> {
    return Promise.resolve(
      this.todosLosNegocios()
        .filter(
          ({ valor }) =>
            valor.estado.equals(EstadoIntentoPos.APROBADO) &&
            valor.ventaId !== null &&
            valor.ventaRevisadaEn === null &&
            valor.resueltoEn !== null &&
            valor.resueltoEn <= hasta,
        )
        .map(({ tenantId, valor }) => this.deUnNegocio(tenantId, valor)),
    );
  }

  buscarPorReferenciaEnTodosLosNegocios(referenciaProveedor: string): Promise<IntentoDeUnNegocio[]> {
    return Promise.resolve(
      this.todosLosNegocios()
        .filter(({ valor }) => valor.referenciaProveedor === referenciaProveedor)
        .map(({ tenantId, valor }) => this.deUnNegocio(tenantId, valor)),
    );
  }

  private deUnNegocio(tenantId: string, intento: IntentoCobroPos): IntentoDeUnNegocio {
    return { tenantId, intentoId: intento.id.toString(), sucursalId: intento.sucursalId?.toString() ?? null };
  }
}
