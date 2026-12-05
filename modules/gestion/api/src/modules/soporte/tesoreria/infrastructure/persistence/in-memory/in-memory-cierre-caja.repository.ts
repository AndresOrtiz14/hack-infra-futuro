import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CierreCaja } from '../../../domain/entities/cierre-caja.entity';
import { CierreCajaRepository } from '../../../domain/repositories/cierre-caja.repository';
import { CierreModificadoException } from '../../../tesoreria.exceptions';

/**
 * Implementación en memoria de `CierreCajaRepository`. Respeta el contrato de
 * versión optimista del puerto (P4): guardar sobre una versión vieja lanza
 * `CierreModificadoException` en vez de pisar, igual que el adapter real. Lo
 * que NO prueba: los índices únicos de turno abierto — eso vive en Postgres y
 * se verifica en `test/concurrencia/b1-*.e2e-spec.ts`.
 */
export class InMemoryCierreCajaRepository
  extends InMemoryRepository<CierreCaja>
  implements CierreCajaRepository
{
  override async guardar(cierre: CierreCaja): Promise<void> {
    const guardado = this.store.get(cierre.id.toString());
    if (guardado !== undefined && guardado.version !== cierre.version) {
      throw new CierreModificadoException(cierre.id.toString());
    }
    // Se guarda una COPIA con la versión incrementada, como la fila real: el
    // agregado del caller conserva la versión con que leyó, así que un segundo
    // guardar del mismo objeto viejo pierde — igual que contra Postgres.
    this.store.set(cierre.id.toString(), this.copiaConVersion(cierre, cierre.version + 1));
  }

  async reabrir(original: CierreCaja, nuevo: CierreCaja): Promise<void> {
    // En memoria no hay transacción que cortar a la mitad: alcanza con el
    // chequeo de versión ANTES de escribir nada, para que dos reaperturas del
    // mismo cierre no pasen las dos.
    const guardado = this.store.get(original.id.toString());
    if (guardado !== undefined && guardado.version !== original.version) {
      throw new CierreModificadoException(original.id.toString());
    }
    this.store.set(original.id.toString(), this.copiaConVersion(original, original.version + 1));
    this.store.set(nuevo.id.toString(), this.copiaConVersion(nuevo, nuevo.version + 1));
  }

  async buscarAbiertoPorCuenta(cuentaId: UniqueEntityId): Promise<CierreCaja | null> {
    return this.todos().find((c) => c.cuentaId.equals(cuentaId) && c.estado.codigo === 'abierto') ?? null;
  }

  buscarUltimoCerradoPorCuenta(cuentaId: UniqueEntityId): Promise<CierreCaja | null> {
    const cerrados = this.todos().filter((c) => c.cuentaId.equals(cuentaId) && c.estado.esCerrado());
    const cuando = (c: CierreCaja) => (c.cerradoEn ?? c.fecha).getTime();
    return Promise.resolve(cerrados.sort((a, b) => cuando(b) - cuando(a))[0] ?? null);
  }

  buscarUltimoPorCuenta(cuentaId: UniqueEntityId): Promise<CierreCaja | null> {
    const vigentes = this.todos().filter((c) => c.cuentaId.equals(cuentaId) && c.estado.codigo !== 'reemplazado');
    return Promise.resolve(vigentes.sort((a, b) => b.fecha.getTime() - a.fecha.getTime())[0] ?? null);
  }

  /** En memoria no hay locales: el local de un cierre es su caja. */
  /**
   * En memoria no hay locales: se comporta como fuera de un local concreto y
   * devuelve `null`. La regla del turno único se prueba en el e2e, que sí
   * tiene locales de verdad.
   */
  async buscarAbiertoPorLocal(): Promise<CierreCaja | null> {
    return null;
  }

  // Sin locales en memoria, igual que la de arriba.
  async huboTurnoEnElLocal(): Promise<boolean> {
    return false;
  }

  private copiaConVersion(cierre: CierreCaja, version: number): CierreCaja {
    return CierreCaja.desdePersistencia(
      {
        cuentaId: cierre.cuentaId,
        fecha: cierre.fecha,
        estado: cierre.estado,
        saldoAlAbrir: cierre.saldoAlAbrir,
        resumen: cierre.resumen,
        billetaje: cierre.billetaje,
        cerradoEn: cierre.cerradoEn,
        lineas: cierre.lineas,
        sinVoucher: cierre.sinVoucher,
        reemplazadoPor: cierre.reemplazadoPor,
        motivoReapertura: cierre.motivoReapertura,
        corteDelLocal: cierre.corteDelLocal,
        version,
      },
      cierre.id,
    );
  }
}
