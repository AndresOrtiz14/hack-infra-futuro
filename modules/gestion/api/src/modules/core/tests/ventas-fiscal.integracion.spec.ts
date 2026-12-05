import { AmbienteSii } from '../fiscal/domain/value-objects/ambiente-sii.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';

// --- ventas ---
import { InMemoryComprobanteVentaRepository } from '../ventas/infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';
import { InMemoryNotaCreditoRepository } from '../ventas/infrastructure/persistence/in-memory/in-memory-nota-credito.repository';
import { InMemoryNotaDebitoRepository } from '../ventas/infrastructure/persistence/in-memory/in-memory-nota-debito.repository';
import { CrearComprobanteBorradorUseCase } from '../ventas/application/comprobante/crear-comprobante-borrador.use-case';
import { EmitirComprobanteUseCase } from '../ventas/application/comprobante/emitir-comprobante.use-case';
import { ClonarComprobanteUseCase } from '../ventas/application/comprobante/clonar-comprobante.use-case';
import { CongelarVentaUseCase } from '../ventas/application/comprobante/congelar-comprobante.use-case';
import { RechazarVentaUseCase } from '../ventas/application/comprobante/rechazar-comprobante.use-case';
import { CrearNotaCreditoBorradorUseCase } from '../ventas/application/nota-credito/crear-nota-credito-borrador.use-case';
import { EmitirNotaCreditoUseCase } from '../ventas/application/nota-credito/emitir-nota-credito.use-case';
import { CongelarNotaCreditoUseCase } from '../ventas/application/nota-credito/congelar-nota-credito.use-case';
import { RechazarNotaCreditoUseCase } from '../ventas/application/nota-credito/rechazar-nota-credito.use-case';
import { CrearNotaDebitoBorradorUseCase } from '../ventas/application/nota-debito/crear-nota-debito-borrador.use-case';
import { EmitirNotaDebitoUseCase } from '../ventas/application/nota-debito/emitir-nota-debito.use-case';
import { CongelarNotaDebitoUseCase } from '../ventas/application/nota-debito/congelar-nota-debito.use-case';
import { RechazarNotaDebitoUseCase } from '../ventas/application/nota-debito/rechazar-nota-debito.use-case';
import { DteVeredictoHandler } from '../ventas/infrastructure/events/dte-veredicto.handler';
import { ConsultaFiscalReceptorPort, DatosFiscalesReceptorDto } from '../ventas/application/ports/consulta-fiscal-receptor.port';

// --- fiscal (demo): el circuito real que la app cablea vía Nest ---
import { Caf } from '../fiscal/domain/entities/caf.entity';
import { TipoDte } from '../fiscal/domain/value-objects/tipo-dte.vo';
import { ArchivoCaf } from '../fiscal/domain/value-objects/archivo-caf.vo';
import { EmisorFijoAdapter } from '../fiscal/infrastructure/sii/emisor-fijo.adapter';
import { RangoFolios } from '../fiscal/domain/value-objects/rango-folios.vo';
import { InMemoryCafRepository } from '../fiscal/infrastructure/persistence/in-memory/in-memory-caf.repository';
import { InMemoryDocumentoTributarioRepository } from '../fiscal/infrastructure/persistence/in-memory/in-memory-documento-tributario.repository';
import { InMemoryCertificadoRepository } from '../fiscal/infrastructure/persistence/in-memory/in-memory-certificado.repository';
import { InMemorySobreEnvioRepository } from '../fiscal/infrastructure/persistence/in-memory/in-memory-sobre-envio.repository';
import { TrackId } from '../fiscal/domain/value-objects/track-id.vo';
import {
  EmisorDtePort,
  EstadoConsulta,
  EstadoConsultaSobre,
  DocumentoParaSobre,
  ReferenciaSobre,
} from '../fiscal/domain/ports/emisor-dte.port';
import { SimuladorFoliosAdapter } from '../fiscal/infrastructure/sii/simulador-folios.adapter';
import { EmitirDteParaVentaUseCase } from '../fiscal/application/dte/emitir-dte-para-venta.use-case';
import { EnviarSobresPendientesUseCase, POLITICA_SOBRES_POR_DEFECTO } from '../fiscal/application/dte/enviar-sobres-pendientes.use-case';
import { ConsultarVeredictosPendientesUseCase } from '../fiscal/application/dte/consultar-veredictos-pendientes.use-case';
import { ComprobanteEmitidoHandler } from '../fiscal/infrastructure/events/comprobante-emitido.handler';
import { CredencialesFirma } from '../fiscal/domain/ports/almacen-firma.port';
import { DocumentoTributario } from '../fiscal/domain/entities/documento-tributario.entity';

const LINEA = { descripcion: 'Pan', cantidad: 2, precioUnitario: 1000, tasaIva: '19' }; // total 2380
const HOY = new Date('2026-07-12');

class FakeEmisorDteAdapter implements EmisorDtePort {
  private secuencia = 0;
  async generarDte(dte: DocumentoTributario, caf: Caf, firma: CredencialesFirma): Promise<string> {
    return '<xml/>';
  }
  async enviarSobre(documentos: DocumentoParaSobre[], esBoleta: boolean, firma: CredencialesFirma): Promise<{ trackId: TrackId }> {
    return { trackId: TrackId.crear(`TRACK-OK-${++this.secuencia}`) };
  }
  async consultarEstadoSobre(sobre: ReferenciaSobre, firma: CredencialesFirma): Promise<EstadoConsultaSobre> {
    return { codigo: 'aceptado', aceptados: 1, rechazados: 0, reparos: 0, glosa: '' };
  }
  async consultarEstadoDte(dte: DocumentoTributario, firma: CredencialesFirma): Promise<EstadoConsulta> {
    return { codigo: 'aceptado', glosa: '' };
  }
  async obtenerPdf(dte: DocumentoTributario, firma: CredencialesFirma): Promise<Buffer> { return Buffer.alloc(0); }
}

class FakeConsultaFiscalReceptorPort implements ConsultaFiscalReceptorPort {
  async consultar(clienteId: string): Promise<DatosFiscalesReceptorDto | null> {
    if (clienteId === 'cliente-factura') {
      return { rut: '1-9', razonSocial: 'Empresa', giro: 'Giro', direccion: 'Dir', comuna: 'Comuna', ciudad: 'Ciudad' };
    }
    return null;
  }
}

/**
 * Prueba E2E del circuito completo SIN Nest ni HTTP: los mismos handlers y use
 * cases que la app cablea por DI, conectados a un DomainEventBus real.
 *
 *   emitir venta ─▶ comprobante.emitido ─▶ [fiscal] EmitirDte (CAF+simulador)
 *        ▲                                       │
 *        └── congelada ◀── DteVeredictoHandler ◀─┴─ dte.aceptado
 *
 * `conFiscal: false` monta el circuito sin el handler de fiscal, para probar
 * la rama del rechazo publicando `dte.rechazado` a mano.
 */
function montarCircuito(opciones: { conFiscal: boolean }) {
  const bus = new DomainEventBus();
  const emisorDtePort = new FakeEmisorDteAdapter();
  const simuladorFolios = new SimuladorFoliosAdapter();
  const datosEmisorPort = new EmisorFijoAdapter();
  const certificadoRepository = new InMemoryCertificadoRepository();
  const { CertificadoDigital } = require('../fiscal/domain/entities/certificado-digital.entity');
  
  void certificadoRepository.guardar(
    CertificadoDigital.crear({
      rutContribuyente: '76123456-7',
      notValidAfter: new Date('2030-01-01'),
      serie: '123456',
    })
  );

  const almacenFirmaPort = {
    obtenerCredenciales: jest.fn().mockResolvedValue({ password: '123', pfx: Buffer.from('dummy-pfx') }),
  };

  const comprobantes = new InMemoryComprobanteVentaRepository();
  const creditos = new InMemoryNotaCreditoRepository();
  const debitos = new InMemoryNotaDebitoRepository();

  // Lado fiscal de la demo: CAFs vigentes para boleta (39), NC (61) y ND (56).
  const cafs = new InMemoryCafRepository();
  const documentos = new InMemoryDocumentoTributarioRepository();
  documentos.usarCafs(cafs);
  for (const [index, tipo] of [33, 39, 61, 56].entries()) {
    const desde = index * 100 + 1;
    void cafs.guardar(
      Caf.crear({
        ambiente: AmbienteSii.CERTIFICACION,
        tipoDte: TipoDte.desdeCodigo(tipo),
        rango: RangoFolios.crear(desde, desde + 99),
        archivo: ArchivoCaf.crear({ contenidoXml: '<xml></xml>' }),
        fechaAutorizacion: HOY,
      }),
    );
  }
  
  // Track G2: EmitirDteParaVentaUseCase solo reserva folio + timbra +
  // persiste (síncrono, disparado por el handler de abajo). Enviar el SOBRE y
  // consultar su veredicto son DOS crons aparte; en este test sin Nest los
  // invocamos a mano después de emitir, simulando una corrida de cada cron
  // (ver `avanzarCicloFiscal` más abajo). Ventanas de acumulación en 0 y
  // primera consulta inmediata: el test quiere el ciclo completo en una
  // pasada, no probar el pacing. El reloj es el real porque el handler timbra
  // con `new Date()` — con un reloj fijo en el pasado la edad daría negativa
  // y el flush jamás se dispararía.
  const sobres = new InMemorySobreEnvioRepository(documentos);
  const emitirDte = new EmitirDteParaVentaUseCase(cafs, documentos, bus, datosEmisorPort);
  const enviarSobres = new EnviarSobresPendientesUseCase(
    documentos,
    sobres,
    cafs,
    certificadoRepository,
    almacenFirmaPort,
    emisorDtePort,
    bus,
    { ...POLITICA_SOBRES_POR_DEFECTO, ventanaBoletasMin: 0, ventanaOtrosMin: 0, primeraConsultaMin: 0 },
  );
  const consultarVeredictos = new ConsultarVeredictosPendientesUseCase(
    sobres,
    documentos,
    emisorDtePort,
    bus,
    certificadoRepository,
    almacenFirmaPort,
  );

  if (opciones.conFiscal) {
    new ComprobanteEmitidoHandler(bus, emitirDte).onModuleInit();
  }

  // Lado ventas: el handler del veredicto SIEMPRE está suscrito (es lo probado).
  new DteVeredictoHandler(
    bus,
    new CongelarVentaUseCase(comprobantes),
    new RechazarVentaUseCase(comprobantes),
    new CongelarNotaCreditoUseCase(creditos),
    new RechazarNotaCreditoUseCase(creditos),
    new CongelarNotaDebitoUseCase(debitos),
    new RechazarNotaDebitoUseCase(debitos),
  ).onModuleInit();

  const emitirComprobante = new EmitirComprobanteUseCase(comprobantes, bus, new FakeConsultaFiscalReceptorPort());

  return { bus, comprobantes, creditos, debitos, documentos, enviarSobres, consultarVeredictos, emitirComprobante };
}

/** Simula una corrida de cada cron fiscal (Track G1): enviar sobres pendientes, después consultar veredictos. */
async function avanzarCicloFiscal(c: ReturnType<typeof montarCircuito>): Promise<void> {
  await c.enviarSobres.execute();
  await c.consultarVeredictos.execute();
}

const boletaEmitida = async (c: ReturnType<typeof montarCircuito>) => {
  const { id } = await new CrearComprobanteBorradorUseCase(c.comprobantes).execute({
    tipoDocumento: 'boleta',
    clienteId: 'cliente-1',
    fecha: HOY,
    lineas: [LINEA],
  });
  await c.emitirComprobante.execute({ documentoId: id });
  // Track G1: emitir solo timbra (síncrono); avanzar el ciclo simula los 2 crons
  // (enviar sobre + consultar veredicto) para llegar a un estado final.
  await avanzarCicloFiscal(c);
  return id;
};

describe('Integración ventas ↔ fiscal (circuito E2E de la demo)', () => {
  it('emitir una boleta dispara el DTE 39 y el veredicto la deja congelada', async () => {
    const c = montarCircuito({ conFiscal: true });

    const id = await boletaEmitida(c);

    const dte = await c.documentos.buscarPorOrigen(UniqueEntityId.desde(id));
    expect(dte).not.toBeNull();
    expect(dte!.tipoDte.codigo).toBe(39);
    expect(dte!.folio!.valor).toBe(101);
    expect(dte!.estado.codigo).toBe('aceptado');

    const venta = await c.comprobantes.buscarPorId(UniqueEntityId.desde(id));
    expect(venta!.estado.codigo).toBe('congelada'); // ciclo de vida cerrado
  });

  it('emitir una factura dispara el DTE 33 y el veredicto la deja congelada', async () => {
    const c = montarCircuito({ conFiscal: true });

    const { id } = await new CrearComprobanteBorradorUseCase(c.comprobantes).execute({
      tipoDocumento: 'factura',
      clienteId: 'cliente-factura', // esto activa el FakeConsultaFiscalReceptorPort
      fecha: HOY,
      lineas: [LINEA],
    });
    await c.emitirComprobante.execute({ documentoId: id });
    await avanzarCicloFiscal(c);

    const dte = await c.documentos.buscarPorOrigen(UniqueEntityId.desde(id));
    expect(dte).not.toBeNull();
    expect(dte!.tipoDte.codigo).toBe(33);
    expect(dte!.folio!.valor).toBe(1);
    expect(dte!.estado.codigo).toBe('aceptado');

    const venta = await c.comprobantes.buscarPorId(UniqueEntityId.desde(id));
    expect(venta!.estado.codigo).toBe('congelada');
  });

  it('emitir una NC dispara el DTE 61 y el veredicto la deja congelada', async () => {
    const c = montarCircuito({ conFiscal: true });
    const ventaId = await boletaEmitida(c);

    const { id } = await new CrearNotaCreditoBorradorUseCase(c.creditos, c.comprobantes).execute({
      comprobanteId: ventaId,
      motivo: 'devolución',
      fecha: HOY,
      lineas: [LINEA],
    });
    await new EmitirNotaCreditoUseCase(c.creditos, c.comprobantes, c.bus).execute({ documentoId: id });
    await avanzarCicloFiscal(c);

    const dte = await c.documentos.buscarPorOrigen(UniqueEntityId.desde(id));
    expect(dte!.tipoDte.codigo).toBe(61);
    expect(dte!.estado.codigo).toBe('aceptado');

    const nc = await c.creditos.buscarPorId(UniqueEntityId.desde(id));
    expect(nc!.estado.codigo).toBe('congelada');
  });

  it('emitir una ND dispara el DTE 56 y el veredicto la deja congelada', async () => {
    const c = montarCircuito({ conFiscal: true });
    const ventaId = await boletaEmitida(c);

    const { id } = await new CrearNotaDebitoBorradorUseCase(c.debitos, c.comprobantes).execute({
      comprobanteId: ventaId,
      motivo: 'interés por mora',
      fecha: HOY,
      lineas: [LINEA],
    });
    await new EmitirNotaDebitoUseCase(c.debitos, c.comprobantes, c.bus).execute({ documentoId: id });
    await avanzarCicloFiscal(c);

    const dte = await c.documentos.buscarPorOrigen(UniqueEntityId.desde(id));
    expect(dte!.tipoDte.codigo).toBe(56);
    expect(dte!.estado.codigo).toBe('aceptado');

    const nd = await c.debitos.buscarPorId(UniqueEntityId.desde(id));
    expect(nd!.estado.codigo).toBe('congelada');
  });

  it('un dte.rechazado deja la venta rechazada y habilita clonarla', async () => {
    // Sin fiscal: la venta queda esperando veredicto en `emitida`.
    const c = montarCircuito({ conFiscal: false });
    const id = await boletaEmitida(c);
    expect((await c.comprobantes.buscarPorId(UniqueEntityId.desde(id)))!.estado.codigo).toBe('emitida');

    // El SII rebota el DTE: fiscal publicaría este evento.
    await c.bus.publish([
      {
        eventName: 'dte.rechazado',
        aggregateId: 'dte-1',
        occurredOn: new Date(),
        datosOrigen: {} as any, documentoOrigenId: id,
        tipoDte: 39,
        folio: 1,
        glosa: 'RUT receptor inválido',
      } as any,
    ]);

    const venta = await c.comprobantes.buscarPorId(UniqueEntityId.desde(id));
    expect(venta!.estado.codigo).toBe('rechazada');

    // Camino de reparación: clonar a un borrador nuevo con las mismas líneas.
    const { id: clonId } = await new ClonarComprobanteUseCase(c.comprobantes).execute({ documentoId: id });
    const clon = await c.comprobantes.buscarPorId(UniqueEntityId.desde(clonId));
    expect(clon!.estado.codigo).toBe('borrador');
    expect(clon!.folio).toBeNull();
    expect(clon!.lineas).toHaveLength(1);
    expect(clon!.lineas[0].descripcion).toBe('Pan');
  });
});

