import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ConfiguracionTenant } from '../../domain/entities/configuracion-tenant.entity';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { InMemoryConfiguracionTenantRepository } from '../persistence/in-memory/in-memory-configuracion-tenant.repository';
import { ActualizarDatosNegocioUseCase } from '../../application/configuracion/actualizar-datos-negocio.use-case';
import { ConfirmarRutConElSiiUseCase } from '../../application/configuracion/confirmar-rut-con-el-sii.use-case';
import { OnDteAceptadoHandler } from './on-dte-aceptado.handler';
import {
  DocumentoAceptadoPorElSii,
  DocumentoAceptadoPorElSiiPort,
} from '../../domain/ports/documento-aceptado-por-el-sii.port';

/** El documento aceptado que la ficha va a mirar: de producción y con el RUT del negocio, salvo que el test diga otra cosa. */
class DocumentoFijo extends DocumentoAceptadoPorElSiiPort {
  constructor(public documento: DocumentoAceptadoPorElSii | null = { ambiente: 'produccion', rutEmisor: '12345678-5' }) {
    super();
  }
  buscar(): Promise<DocumentoAceptadoPorElSii | null> {
    return Promise.resolve(this.documento);
  }
}

const TENANT = '00000000-0000-4000-8000-000000000001';
const ACEPTADO = new Date('2026-08-08T14:30:00.000Z');

const dteAceptado = (eventName = 'dte.aceptado') => ({
  eventName,
  aggregateId: 'doc-1',
  occurredOn: ACEPTADO,
  documentoOrigenId: 'venta-1',
  tipoDte: 39,
  folio: 1,
});

/**
 * EL PUENTE entre el veredicto del SII y la ficha del negocio: cuando el SII
 * acepta un documento, el RUT con el que se emitió queda probado. Es la única
 * confirmación real que existe, porque los folios se piden para ese RUT y se
 * firman con el certificado digital de ese contribuyente.
 */
describe('OnDteAceptadoHandler', () => {
  let configuraciones: InMemoryConfiguracionTenantRepository;
  let bus: DomainEventBus;
  let documento: DocumentoFijo;

  const rutVerificado = async () =>
    (await configuraciones.buscarPorTenantId(UniqueEntityId.desde(TENANT)))?.datosNegocio
      .rutVerificadoEl ?? null;

  beforeEach(async () => {
    configuraciones = new InMemoryConfiguracionTenantRepository();
    await TenantContext.run(TENANT, async () => {
      await configuraciones.guardar(
        ConfiguracionTenant.crear(UniqueEntityId.desde(TENANT), Rubro.ALMACEN),
      );
      await new ActualizarDatosNegocioUseCase(configuraciones).execute({
        tenantId: TENANT,
        rut: '12.345.678-5',
      });
    });

    bus = new DomainEventBus();
    documento = new DocumentoFijo();
    new OnDteAceptadoHandler(bus, new ConfirmarRutConElSiiUseCase(configuraciones), documento).onModuleInit();
  });

  it('el documento aceptado deja el RUT confirmado', async () => {
    await TenantContext.run(TENANT, () => bus.publishStrict(dteAceptado()));

    expect(await TenantContext.run(TENANT, rutVerificado)).toEqual(ACEPTADO);
  });

  it('un DTE RECHAZADO no confirma nada', async () => {
    // Un sobre rechazado no prueba nada del RUT: puede haber sido rechazado
    // justamente porque el RUT no cuadra.
    await TenantContext.run(TENANT, () => bus.publishStrict(dteAceptado('dte.rechazado')));

    expect(await TenantContext.run(TENANT, rutVerificado)).toBeNull();
  });

  it('fuera de un tenant no toca nada', async () => {
    await bus.publishStrict(dteAceptado());

    expect(await TenantContext.run(TENANT, rutVerificado)).toBeNull();
  });

  it('no tumba el veredicto si el sello falla', async () => {
    // La confirmación es informativa. Si falla, el documento sigue aceptado:
    // hacerlo fallar acá haría que el outbox reintente para siempre un
    // documento que el SII ya dio por bueno.
    const roto = {
      execute: jest.fn<Promise<never>, unknown[]>().mockRejectedValue(new Error('base caída')),
    } as unknown as ConfirmarRutConElSiiUseCase;
    const otroBus = new DomainEventBus();
    new OnDteAceptadoHandler(otroBus, roto, new DocumentoFijo()).onModuleInit();

    await expect(
      TenantContext.run(TENANT, () => otroBus.publishStrict(dteAceptado())),
    ).resolves.toBeUndefined();
  });

  describe('solo un documento de verdad confirma el RUT (F10 del 12-11, hallazgo F5.12 del ciclo fiscal)', () => {
    it('el aceptado en el SII de pruebas (o en simulado) no sella', async () => {
      documento.documento = { ambiente: 'certificacion', rutEmisor: '12345678-5' };

      await TenantContext.run(TENANT, () => bus.publishStrict(dteAceptado()));

      expect(await TenantContext.run(TENANT, rutVerificado)).toBeNull();
    });

    it('el de otro RUT emisor no sella', async () => {
      documento.documento = { ambiente: 'produccion', rutEmisor: '76123456-0' };

      await TenantContext.run(TENANT, () => bus.publishStrict(dteAceptado()));

      expect(await TenantContext.run(TENANT, rutVerificado)).toBeNull();
    });

    it('el de antes de guardar el ambiente, o uno que no se encuentra, no sella', async () => {
      documento.documento = { ambiente: null, rutEmisor: '12345678-5' };
      await TenantContext.run(TENANT, () => bus.publishStrict(dteAceptado()));
      documento.documento = null;
      await TenantContext.run(TENANT, () => bus.publishStrict(dteAceptado()));

      expect(await TenantContext.run(TENANT, rutVerificado)).toBeNull();
    });

    it('el de producción con el RUT del negocio, escrito con puntos o sin ellos, sí sella', async () => {
      documento.documento = { ambiente: 'produccion', rutEmisor: '12.345.678-5' };

      await TenantContext.run(TENANT, () => bus.publishStrict(dteAceptado()));

      expect(await TenantContext.run(TENANT, rutVerificado)).toEqual(ACEPTADO);
    });
  });
});
