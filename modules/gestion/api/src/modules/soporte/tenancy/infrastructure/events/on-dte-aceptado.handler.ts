import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SIN_TENANT, TenantContext } from '@shared/infrastructure/tenant-context';
import { ConfirmarRutConElSiiUseCase } from '../../application/configuracion/confirmar-rut-con-el-sii.use-case';
import { DocumentoAceptadoPorElSiiPort } from '../../domain/ports/documento-aceptado-por-el-sii.port';

/**
 * EL SII ES EL ÚNICO QUE PUEDE DECIR QUE UN RUT ES DE VERDAD.
 *
 * Nosotros podemos revisar que el RUT esté bien escrito (el dígito verificador),
 * pero eso no prueba que exista: hay números bien formados que no son de nadie.
 * Lo que sí lo prueba es que el SII acepte un documento del negocio, porque para
 * llegar ahí el negocio tuvo que pedir folios para ESE RUT y firmar con el
 * certificado digital de ESE contribuyente. Un RUT inventado no llega.
 *
 * Así que cuando llega un `dte.aceptado` se deja la constancia, PERO SOLO SI
 * EL DOCUMENTO ES DE VERDAD (F10 del 12-11): timbrado en el SII de producción
 * y con el RUT del negocio como emisor. El simulado y el SII de pruebas
 * aceptan cualquier cosa, y uno con otro RUT emisor no prueba el del negocio.
 * Antes cualquier `dte.aceptado` sellaba, incluso el del modo simulado.
 *
 * Es tolerante a fallos a propósito: esto es un sello informativo, no parte del
 * ciclo de vida del documento. Si algo sale mal se loguea y no se propaga, para
 * no hacer que el outbox reintente eternamente un documento que ya está
 * correctamente aceptado.
 */
@Injectable()
export class OnDteAceptadoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnDteAceptadoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly confirmarRut: ConfirmarRutConElSiiUseCase,
    private readonly documentos: DocumentoAceptadoPorElSiiPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('dte.aceptado', (evento) => this.manejar(evento));
  }

  private async manejar(evento: DomainEvent): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    // Sin tenant activo no sabemos de quién es el documento. Pasa fuera de un
    // request y fuera del outbox (ambos abren el scope), o sea: casi nunca.
    if (tenantId === SIN_TENANT) return;

    try {
      const documento = await this.documentos.buscar(evento.aggregateId);
      // Lo de pruebas, lo simulado y lo de antes de guardar el ambiente no
      // prueban que el RUT exista: no se sella.
      if (documento === null || documento.ambiente !== 'produccion' || !documento.rutEmisor) return;
      await this.confirmarRut.execute({
        tenantId,
        cuando: evento.occurredOn,
        origen: 'dte_aceptado',
        // Si el RUT emisor no es el del negocio, el caso de uso no sella.
        rutDelDocumento: documento.rutEmisor,
      });
    } catch (error) {
      this.logger.warn(
        `No pudimos dejar constancia de que el SII confirmó el RUT del tenant ${tenantId}`,
        error instanceof Error ? error.stack : error,
      );
    }
  }
}
