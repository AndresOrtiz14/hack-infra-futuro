import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { Caf } from '../../../domain/entities/caf.entity';
import { CafRepository } from '../../../domain/repositories/caf.repository';
import { TipoDte } from '../../../domain/value-objects/tipo-dte.vo';
import { Folio } from '../../../domain/value-objects/folio.vo';
import { AmbienteSii } from '../../../domain/value-objects/ambiente-sii.vo';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { rutDelArchivoDeFolios, rutParaComparar } from '../rut-del-archivo-de-folios';

/**
 * Implementación en memoria de `CafRepository`. `cafVigentePara` devuelve un CAF
 * del tipo pedido que a `hoy` no esté vencido ni agotado (o null: habría que
 * pedir un CAF nuevo al SII). Guarda por id (base tenant-aware).
 */
export class InMemoryCafRepository extends InMemoryRepository<Caf> implements CafRepository {
  /**
   * En qué ambiente corre este doble. Por defecto certificación, que es lo que
   * usan los tests; se cambia con `enAmbiente` para poder probar justamente el
   * caso que motivó todo esto: que los folios de prueba NO aparezcan cuando se
   * emite de verdad.
   */
  private ambiente: AmbienteSii = AmbienteSii.CERTIFICACION;

  enAmbiente(ambiente: AmbienteSii): this {
    this.ambiente = ambiente;
    return this;
  }

  async cafVigentePara(tipoDte: TipoDte, hoy: Date): Promise<Caf | null> {
    return (
      this.delAmbiente().find(
        (caf) =>
          caf.tipoDte.codigo === tipoDte.codigo &&
          !caf.estaVencido(hoy) &&
          caf.foliosDisponibles() > 0,
      ) ?? null
    );
  }

  /** Los del ambiente activo, del más viejo al más nuevo (igual que en Postgres). */
  private delAmbiente(): Caf[] {
    return this.todos()
      .filter((caf) => caf.ambiente.equals(this.ambiente))
      .sort((a, b) => a.fechaAutorizacion.getTime() - b.fechaAutorizacion.getTime());
  }

  /** Del ambiente activo, igual que en Postgres: los dos ambientes numeran desde 1. */
  async cafParaFolio(tipoDte: TipoDte, folio: Folio): Promise<Caf | null> {
    return (
      this.delAmbiente().find(
        (caf) =>
          caf.tipoDte.codigo === tipoDte.codigo &&
          folio.valor >= caf.rango.desde &&
          folio.valor <= caf.rango.hasta,
      ) ?? null
    );
  }

  async listar(): Promise<Caf[]> {
    return this.delAmbiente();
  }

  /**
   * En memoria el agregado es la única copia (no hay foto vieja que pise a la
   * base), así que guardar entero cumple el mismo contrato que el UPDATE
   * parcial del adapter real.
   */
  async guardarAlertaVencimiento(caf: Caf): Promise<void> {
    await this.guardar(caf);
  }

  /** Mismo contrato que el adapter real (P5): el mismo lote cargado dos veces devuelve el que ya estaba. */
  async guardarNuevo(caf: Caf): Promise<{ caf: Caf; yaEstaba: boolean }> {
    const existente = this.todos().find(
      (otro) =>
        otro.tipoDte.codigo === caf.tipoDte.codigo &&
        otro.ambiente.equals(caf.ambiente) &&
        otro.rango.desde === caf.rango.desde &&
        otro.rango.hasta === caf.rango.hasta,
    );
    if (existente !== undefined) {
      return { caf: existente, yaEstaba: true };
    }
    await this.guardar(caf);
    return { caf, yaEstaba: false };
  }

  /**
   * En memoria no hay concurrencia real que romper (un solo proceso, sin
   * `await` entre leer y escribir el Map) — se implementa igual para cumplir
   * el puerto y que los use cases puedan usar un solo camino en dev/test y en
   * producción real, no una rama especial para memoria.
   */
  async asignarFolioAtomico(tipoDte: TipoDte, hoy: Date): Promise<{ caf: Caf; folio: Folio } | null> {
    const caf = await this.cafVigentePara(tipoDte, hoy);
    if (caf === null) {
      return null;
    }
    const folio = caf.asignarSiguienteFolio(hoy);
    await this.guardar(caf);
    return { caf, folio };
  }

  /** Mismo contrato que el adapter real: mira los lotes de los OTROS negocios. */
  loteDeOtroNegocio(caf: Caf, rutEmisor: string): Promise<{ desde: number; hasta: number } | null> {
    const actual = TenantContext.currentTenantId();
    const rut = rutParaComparar(rutEmisor);
    const otro = this.todosLosNegocios().find(
      ({ tenantId, valor }) =>
        tenantId !== actual &&
        valor.tipoDte.codigo === caf.tipoDte.codigo &&
        valor.ambiente.equals(caf.ambiente) &&
        valor.rango.desde <= caf.rango.hasta &&
        valor.rango.hasta >= caf.rango.desde &&
        rutDelArchivoDeFolios(valor.archivo.contenidoXml) === rut,
    );
    return Promise.resolve(otro === undefined ? null : { desde: otro.valor.rango.desde, hasta: otro.valor.rango.hasta });
  }
}
