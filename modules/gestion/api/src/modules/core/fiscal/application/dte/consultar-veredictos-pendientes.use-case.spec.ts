import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';
import { SobreEnvio } from '../../domain/entities/sobre-envio.entity';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { Folio } from '../../domain/value-objects/folio.vo';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import {
  EmisorDtePort,
  EstadoConsulta,
  EstadoConsultaSobre,
  DocumentoParaSobre,
  ReferenciaSobre,
} from '../../domain/ports/emisor-dte.port';
import { InMemoryDocumentoTributarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-documento-tributario.repository';
import { InMemorySobreEnvioRepository } from '../../infrastructure/persistence/in-memory/in-memory-sobre-envio.repository';
import { InMemoryCertificadoRepository } from '../../infrastructure/persistence/in-memory/in-memory-certificado.repository';
import { ConsultarVeredictosPendientesUseCase, POLITICA_CONSULTA_POR_DEFECTO } from './consultar-veredictos-pendientes.use-case';

const AHORA = new Date('2026-07-14T12:00:00.000Z');
const minutosAntes = (min: number) => new Date(AHORA.getTime() - min * 60_000);

class EmisorConsultaEspia implements EmisorDtePort {
  consultasSobre = 0;
  consultasDte = 0;
  respuestaSobre: EstadoConsultaSobre = { codigo: 'aceptado', aceptados: 1, rechazados: 0, reparos: 0, glosa: 'OK' };
  respuestasPorDte = new Map<string, EstadoConsulta>();
  /** Lo que tarda el SII en contestar: para que dos corridas se crucen de verdad. */
  demoraMs = 0;
  /** Si el SII se cae en la consulta del sobre. */
  falla: Error | null = null;

  async consultarEstadoSobre(_: ReferenciaSobre): Promise<EstadoConsultaSobre> {
    this.consultasSobre++;
    if (this.demoraMs > 0) await new Promise((resolver) => setTimeout(resolver, this.demoraMs));
    if (this.falla) throw this.falla;
    return this.respuestaSobre;
  }
  async consultarEstadoDte(dte: DocumentoTributario): Promise<EstadoConsulta> {
    this.consultasDte++;
    return this.respuestasPorDte.get(dte.id.toString()) ?? { codigo: 'aceptado', glosa: 'OK' };
  }
  async generarDte(): Promise<string> {
    throw new Error('no aplica en este spec');
  }
  async enviarSobre(_: DocumentoParaSobre[]): Promise<{ trackId: TrackId }> {
    throw new Error('no aplica en este spec');
  }
  async obtenerPdf(): Promise<Buffer> {
    throw new Error('no aplica en este spec');
  }
}

describe('ConsultarVeredictosPendientesUseCase (Track G2: veredicto por sobre)', () => {
  let documentos: InMemoryDocumentoTributarioRepository;
  let sobres: InMemorySobreEnvioRepository;
  let certificados: InMemoryCertificadoRepository;
  let emisor: EmisorConsultaEspia;
  let publisher: { publish: jest.Mock };

  const almacenFirma = {
    obtenerCredenciales: async () => ({ pfx: Buffer.from('pfx'), password: 'clave', rutTitular: '11111111-1' }),
  };

  beforeEach(async () => {
    documentos = new InMemoryDocumentoTributarioRepository();
    sobres = new InMemorySobreEnvioRepository(documentos);
    certificados = new InMemoryCertificadoRepository();
    emisor = new EmisorConsultaEspia();
    publisher = { publish: jest.fn() };

    await certificados.guardar(
      CertificadoDigital.crear({
        rutContribuyente: Rut.crear('76123456-0'),
        notValidAfter: new Date('2030-01-01'),
        serie: 'serie-1',
      }),
    );
  });

  function crearUseCase(politica: Partial<typeof POLITICA_CONSULTA_POR_DEFECTO> = {}): ConsultarVeredictosPendientesUseCase {
    return new ConsultarVeredictosPendientesUseCase(
      sobres,
      documentos,
      emisor,
      publisher,
      certificados,
      almacenFirma,
      { ...POLITICA_CONSULTA_POR_DEFECTO, ...politica },
      () => AHORA,
    );
  }

  /** Sobre 'enviado' con N boletas (o facturas, si es 'dte') a bordo, con la consulta ya vencida. */
  async function sobreConDtes(
    cantidad: number,
    proximaConsultaEn: Date = minutosAntes(1),
    tipoSobre: 'boleta' | 'dte' = 'boleta',
  ): Promise<{ sobre: SobreEnvio; dtes: DocumentoTributario[] }> {
    const trackId = TrackId.crear(`TRK-${Math.random().toString(36).slice(2)}`);
    const sobre = SobreEnvio.crear({
      tipoSobre,
      rutEmisor: '76123456-0',
      cantidadDocumentos: cantidad,
      enviadoEn: minutosAntes(30),
      primeraConsultaEn: proximaConsultaEn,
    });
    sobre.registrarEnvio(trackId);
    const dtes: DocumentoTributario[] = [];
    for (let i = 1; i <= cantidad; i++) {
      const dte = DocumentoTributario.crear({
        tipoDte: tipoSobre === 'boleta' ? TipoDte.BOLETA : TipoDte.FACTURA,
        documentoOrigenId: UniqueEntityId.crear(),
        datosOrigen: { emisor: { rut: '76123456-0' } } as any,
      });
      dte.timbrar(Folio.crear(i), minutosAntes(45));
      dte.registrarXmlFirmado('<xml/>');
      dte.marcarEnviado(trackId, sobre.id);
      dtes.push(dte);
    }
    await sobres.guardarConDocumentos(sobre, dtes);
    return { sobre, dtes };
  }

  it('sin sobres vencidos no llama al proveedor (el pacing vive en proximaConsultaEn)', async () => {
    await sobreConDtes(2, new Date(AHORA.getTime() + 60_000)); // vence en el futuro

    const resueltos = await crearUseCase().execute();

    expect(resueltos).toBe(0);
    expect(emisor.consultasSobre).toBe(0);
  });

  it('sobre aceptado: UNA consulta resuelve todos sus DTEs y publica dte.aceptado por cada uno', async () => {
    const { sobre, dtes } = await sobreConDtes(3);
    emisor.respuestaSobre = { codigo: 'aceptado', aceptados: 3, rechazados: 0, reparos: 0, glosa: 'EPR' };

    const resueltos = await crearUseCase().execute();

    expect(resueltos).toBe(3);
    expect(emisor.consultasSobre).toBe(1);
    expect(emisor.consultasDte).toBe(0);
    for (const dte of dtes) {
      expect((await documentos.buscarPorId(dte.id))!.estado.codigo).toBe('aceptado');
    }
    const sobreFinal = (await sobres.buscarPorId(sobre.id))!;
    expect(sobreFinal.estado).toBe('resuelto');
    expect(sobreFinal.veredicto).toEqual({ aceptados: 3, rechazados: 0, reparos: 0 });
    // dte.aceptado publicado por cada DTE (publisher recibe los eventos de cada guardar)
    const eventos = publisher.publish.mock.calls.flatMap((c) => c[0]);
    expect(eventos.filter((e) => e.eventName === 'dte.aceptado')).toHaveLength(3);
  });

  it('sobre rechazado: todos los DTEs quedan rechazados con la glosa del SII', async () => {
    const { dtes } = await sobreConDtes(2);
    emisor.respuestaSobre = { codigo: 'rechazado', aceptados: 0, rechazados: 2, reparos: 0, glosa: 'Firma inválida' };

    const resueltos = await crearUseCase().execute();

    expect(resueltos).toBe(2);
    for (const dte of dtes) {
      expect((await documentos.buscarPorId(dte.id))!.estado.codigo).toBe('rechazado');
    }
    const eventos = publisher.publish.mock.calls.flatMap((c) => c[0]);
    expect(eventos.filter((e) => e.eventName === 'dte.rechazado')).toHaveLength(2);
  });

  it('en_proceso: reagenda la próxima consulta con el intervalo configurado', async () => {
    const { sobre } = await sobreConDtes(1);
    emisor.respuestaSobre = { codigo: 'en_proceso', aceptados: 0, rechazados: 0, reparos: 0, glosa: '' };

    const resueltos = await crearUseCase({ intervaloConsultaMin: 60 }).execute();

    expect(resueltos).toBe(0);
    const sobreGuardado = (await sobres.buscarPorId(sobre.id))!;
    expect(sobreGuardado.estado).toBe('enviado');
    expect(sobreGuardado.intentosConsulta).toBe(1);
    expect(sobreGuardado.proximaConsultaEn.getTime()).toBe(AHORA.getTime() + 60 * 60_000);
  });

  it('al agotar el tope de intentos el sobre queda sin_respuesta y deja de pollearse', async () => {
    const { sobre } = await sobreConDtes(1);
    emisor.respuestaSobre = { codigo: 'en_proceso', aceptados: 0, rechazados: 0, reparos: 0, glosa: '' };
    // El sobre ya acumuló maxIntentos-1 consultas previas.
    const previo = (await sobres.buscarPorId(sobre.id))!;
    previo.registrarConsultaEnProceso(minutosAntes(120), minutosAntes(60));
    await sobres.guardar(previo);

    const resueltos = await crearUseCase({ maxIntentos: 2 }).execute();

    expect(resueltos).toBe(0);
    const sobreFinal = (await sobres.buscarPorId(sobre.id))!;
    expect(sobreFinal.estado).toBe('sin_respuesta');
    expect(await sobres.pendientesDeConsulta(new Date('2030-01-01'))).toHaveLength(0);
  });

  // F4.4 del ciclo fiscal del 01-12: el sin_respuesta quedaba solo en el log.
  it('al pasar a sin_respuesta avisa UNA vez, con lo que el dueño necesita para volver a consultar', async () => {
    const { sobre } = await sobreConDtes(2);
    emisor.respuestaSobre = { codigo: 'en_proceso', aceptados: 0, rechazados: 0, reparos: 0, glosa: '' };

    await crearUseCase({ maxIntentos: 1 }).execute();
    // La corrida siguiente ya no lo toma: no se repite el aviso.
    await crearUseCase({ maxIntentos: 1 }).execute();

    const avisos = (publisher.publish.mock.calls as Array<[Array<Record<string, unknown>>]>)
      .flatMap(([eventos]) => eventos)
      .filter((evento) => evento.eventName === 'fiscal.envio-sin-veredicto');
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({
      aggregateId: sobre.id.toString(),
      cantidadDocumentos: 2,
      tipoSobre: 'boleta',
      trackId: sobre.trackId!.valor,
    });
  });

  it('mientras queden consultas, no avisa nada', async () => {
    await sobreConDtes(1);
    emisor.respuestaSobre = { codigo: 'en_proceso', aceptados: 0, rechazados: 0, reparos: 0, glosa: '' };

    await crearUseCase({ maxIntentos: 2 }).execute();

    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('mixto con PUROS reparos: todos aceptado_con_reparos en lote, sin bajar al detalle', async () => {
    const { dtes } = await sobreConDtes(2);
    emisor.respuestaSobre = { codigo: 'mixto', aceptados: 0, rechazados: 0, reparos: 2, glosa: 'Reparos' };

    const resueltos = await crearUseCase().execute();

    expect(resueltos).toBe(2);
    expect(emisor.consultasDte).toBe(0);
    for (const dte of dtes) {
      expect((await documentos.buscarPorId(dte.id))!.estado.codigo).toBe('aceptado_con_reparos');
    }
  });

  it('mixto real: baja al detalle POR documento y el sobre no se cierra hasta resolver el último', async () => {
    const { sobre, dtes } = await sobreConDtes(3);
    emisor.respuestaSobre = { codigo: 'mixto', aceptados: 2, rechazados: 1, reparos: 0, glosa: 'Mixto' };
    emisor.respuestasPorDte.set(dtes[0].id.toString(), { codigo: 'aceptado', glosa: 'OK' });
    emisor.respuestasPorDte.set(dtes[1].id.toString(), { codigo: 'rechazado', glosa: 'Folio inválido' });
    emisor.respuestasPorDte.set(dtes[2].id.toString(), { codigo: 'en_proceso', glosa: 'Aún sin veredicto' });

    const resueltos = await crearUseCase().execute();

    expect(resueltos).toBe(2);
    expect(emisor.consultasDte).toBe(3);
    expect((await documentos.buscarPorId(dtes[0].id))!.estado.codigo).toBe('aceptado');
    expect((await documentos.buscarPorId(dtes[1].id))!.estado.codigo).toBe('rechazado');
    expect((await documentos.buscarPorId(dtes[2].id))!.estado.codigo).toBe('enviado');

    // El sobre sigue 'enviado' (reagendado) porque queda un DTE sin veredicto.
    const sobreGuardado = (await sobres.buscarPorId(sobre.id))!;
    expect(sobreGuardado.estado).toBe('enviado');

    // Corrida siguiente: el pendiente ya tiene veredicto individual.
    emisor.respuestasPorDte.set(dtes[2].id.toString(), { codigo: 'aceptado', glosa: 'OK' });
    const useCaseFuturo = new ConsultarVeredictosPendientesUseCase(
      sobres,
      documentos,
      emisor,
      publisher,
      certificados,
      almacenFirma,
      POLITICA_CONSULTA_POR_DEFECTO,
      () => new Date(AHORA.getTime() + 61 * 60_000),
    );
    const resueltosDespues = await useCaseFuturo.execute();
    expect(resueltosDespues).toBe(1);
    expect((await sobres.buscarPorId(sobre.id))!.estado).toBe('resuelto');
  });

  /**
   * F4.10 del ciclo fiscal del 01-12: el canal de boletas trae en la misma
   * respuesta del sobre qué le pasó a cada boleta. Antes un sobre mezclado
   * pedía un token y una consulta al SII por cada boleta.
   */
  it('mixto con el detalle en la respuesta: resuelve cada documento SIN consultar uno por uno', async () => {
    const { sobre, dtes } = await sobreConDtes(3);
    emisor.respuestaSobre = {
      codigo: 'mixto',
      aceptados: 1,
      rechazados: 1,
      reparos: 1,
      glosa: 'EPR',
      veredictoDe: (_tipo, folio) =>
        folio === 1
          ? { codigo: 'aceptado', glosa: 'EPR' }
          : folio === 2
            ? { codigo: 'rechazado', glosa: 'monto no cuadra' }
            : { codigo: 'aceptado_con_reparos', glosa: 'giro muy largo' },
    };

    const resueltos = await crearUseCase().execute();

    expect(resueltos).toBe(3);
    expect(emisor.consultasDte).toBe(0);
    expect((await documentos.buscarPorId(dtes[0].id))!.estado.codigo).toBe('aceptado');
    expect((await documentos.buscarPorId(dtes[1].id))!.estado.codigo).toBe('rechazado');
    expect((await documentos.buscarPorId(dtes[2].id))!.estado.codigo).toBe('aceptado_con_reparos');
    expect((await sobres.buscarPorId(sobre.id))!.estado).toBe('resuelto');
  });

  /**
   * F4.6 y F4.8: el SII contestó, pero lo que dijo no deja decidir (un rechazo
   * sin boleta, un envío repetido). Nada se da por aceptado ni por rechazado
   * sin saberlo, y volver a preguntar trae lo mismo: a revisión de una vez, con
   * el aviso al dueño que ya existe.
   */
  describe('lo que el SII contestó y no deja decidir', () => {
    function avisos(): Array<Record<string, unknown>> {
      return (publisher.publish.mock.calls as Array<[Array<Record<string, unknown>>]>)
        .flatMap(([eventos]) => eventos)
        .filter((evento) => evento.eventName === 'fiscal.envio-sin-veredicto');
    }

    it('un rechazo sin boleta: la nombrada se resuelve, el resto queda enviado y el sobre a revisión con aviso', async () => {
      const { sobre, dtes } = await sobreConDtes(3);
      emisor.respuestaSobre = {
        codigo: 'revisar',
        aceptados: 1,
        rechazados: 1,
        reparos: 1,
        glosa: 'EPR: firma inválida',
        veredictoDe: (_tipo, folio) => (folio === 3 ? { codigo: 'aceptado_con_reparos', glosa: 'reparo leve' } : null),
      };

      await crearUseCase().execute();

      expect((await documentos.buscarPorId(dtes[0].id))!.estado.codigo).toBe('enviado');
      expect((await documentos.buscarPorId(dtes[1].id))!.estado.codigo).toBe('enviado');
      expect((await documentos.buscarPorId(dtes[2].id))!.estado.codigo).toBe('aceptado_con_reparos');
      const guardado = (await sobres.buscarPorId(sobre.id))!;
      expect(guardado.estado).toBe('sin_respuesta');
      expect(guardado.glosa).toBe('EPR: firma inválida');
      expect(emisor.consultasDte).toBe(0);
      expect(avisos()).toEqual([expect.objectContaining({ aggregateId: sobre.id.toString(), motivo: 'EPR: firma inválida' })]);
    });

    it('un envío repetido (RPT): ninguna boleta rechazada ni aceptada, a revisión con aviso', async () => {
      const { sobre, dtes } = await sobreConDtes(2);
      emisor.respuestaSobre = {
        codigo: 'revisar',
        aceptados: 0,
        rechazados: 0,
        reparos: 0,
        glosa: 'RPT: el SII dice que ese envío ya lo tenía (repetido)',
      };

      const resueltos = await crearUseCase().execute();

      expect(resueltos).toBe(0);
      for (const dte of dtes) {
        expect((await documentos.buscarPorId(dte.id))!.estado.codigo).toBe('enviado');
      }
      expect((await sobres.buscarPorId(sobre.id))!.estado).toBe('sin_respuesta');
      expect(avisos()).toHaveLength(1);
    });

    it('boletas con un tipo que no deja saber: no se pregunta 48 horas, a revisión', async () => {
      const { sobre } = await sobreConDtes(2);
      emisor.respuestaSobre = {
        codigo: 'mixto',
        aceptados: 1,
        rechazados: 1,
        reparos: 0,
        glosa: 'el SII terminó de procesarlo',
        veredictoDe: () => null,
      };

      await crearUseCase().execute();

      expect((await sobres.buscarPorId(sobre.id))!.estado).toBe('sin_respuesta');
      expect(emisor.consultasSobre).toBe(1);
      expect(emisor.consultasDte).toBe(0);
    });
  });

  /**
   * F5.1 del ciclo fiscal: al juntar F4.2 (veredictoDe por tipo) con F4.3
   * (QueryEstDte), el canal de factura siempre traía `veredictoDe` y lo que
   * dejaba en `null` iba a revisión: QueryEstDte no corría nunca y dos facturas,
   * una aceptada y otra rechazada, quedaban 'enviado' en un sobre 'sin_respuesta'.
   */
  describe('facturas que la respuesta por tipo no deja saber (F5.1)', () => {
    const mezclado: EstadoConsultaSobre = {
      codigo: 'mixto',
      aceptados: 1,
      rechazados: 1,
      reparos: 0,
      glosa: 'el SII terminó de procesarlo',
      veredictoDe: () => null,
    };

    it('una aceptada y otra rechazada: se pregunta por cada una y el sobre se cierra', async () => {
      const { sobre, dtes } = await sobreConDtes(2, minutosAntes(1), 'dte');
      emisor.respuestaSobre = mezclado;
      emisor.respuestasPorDte.set(dtes[0].id.toString(), { codigo: 'aceptado', glosa: 'DOK' });
      emisor.respuestasPorDte.set(dtes[1].id.toString(), { codigo: 'rechazado', glosa: 'FAU' });

      const resueltos = await crearUseCase().execute();

      expect(resueltos).toBe(2);
      expect(emisor.consultasDte).toBe(2);
      expect((await documentos.buscarPorId(dtes[0].id))!.estado.codigo).toBe('aceptado');
      expect((await documentos.buscarPorId(dtes[1].id))!.estado.codigo).toBe('rechazado');
      expect((await sobres.buscarPorId(sobre.id))!.estado).toBe('resuelto');
    });

    it('la que QueryEstDte aún no sabe se vuelve a preguntar, sin revisión ni aviso', async () => {
      const { sobre, dtes } = await sobreConDtes(2, minutosAntes(1), 'dte');
      emisor.respuestaSobre = mezclado;
      emisor.respuestasPorDte.set(dtes[0].id.toString(), { codigo: 'aceptado', glosa: 'DOK' });
      emisor.respuestasPorDte.set(dtes[1].id.toString(), { codigo: 'en_proceso', glosa: 'EMP' });

      await crearUseCase().execute();

      expect((await documentos.buscarPorId(dtes[1].id))!.estado.codigo).toBe('enviado');
      const guardado = (await sobres.buscarPorId(sobre.id))!;
      expect(guardado.estado).toBe('enviado');
      expect(guardado.intentosConsulta).toBe(1);
      expect(nombresPublicados()).not.toContain('fiscal.envio-sin-veredicto');
    });
  });

  it('sin certificado vigente no consulta nada', async () => {
    certificados = new InMemoryCertificadoRepository();
    await sobreConDtes(1);

    const resueltos = await crearUseCase().execute();

    expect(resueltos).toBe(0);
    expect(emisor.consultasSobre).toBe(0);
  });

  // F4.11 del ciclo fiscal del 01-12: la consulta no tenía candado. El cron y
  // el botón (o dos servidores) leían la misma lista y le preguntaban dos
  // veces al SII por el mismo sobre, con los eventos del veredicto repetidos.
  /** Los nombres de los eventos que llegaron al publisher, en orden. */
  function nombresPublicados(): string[] {
    const llamadas = publisher.publish.mock.calls as Array<[Array<{ eventName: string }>]>;
    return llamadas.flatMap(([eventos]) => eventos.map((evento) => evento.eventName));
  }

  describe('el sobre se toma antes de consultarlo (F4.11)', () => {
    it('dos corridas a la vez: UNA consulta al SII y un dte.aceptado por documento', async () => {
      await sobreConDtes(3);
      emisor.respuestaSobre = { codigo: 'aceptado', aceptados: 3, rechazados: 0, reparos: 0, glosa: 'EPR' };
      emisor.demoraMs = 30;

      const [primera, segunda] = await Promise.all([crearUseCase().execute(), crearUseCase().execute()]);

      expect(emisor.consultasSobre).toBe(1);
      expect([primera, segunda].sort()).toEqual([0, 3]);
      expect(nombresPublicados().filter((nombre) => nombre === 'dte.aceptado')).toHaveLength(3);
    });

    it('si la consulta se cae a medio camino, el sobre espera un intervalo y no se vuelve a preguntar en seguida', async () => {
      const { sobre } = await sobreConDtes(1);
      emisor.falla = new Error('el SII no contesta');

      await crearUseCase({ intervaloConsultaMin: 60 }).execute();
      await crearUseCase({ intervaloConsultaMin: 60 }).execute();

      expect(emisor.consultasSobre).toBe(1);
      const guardado = (await sobres.buscarPorId(sobre.id))!;
      expect(guardado.estado).toBe('enviado');
      expect(guardado.proximaConsultaEn.getTime()).toBe(AHORA.getTime() + 60 * 60_000);
    });
  });

  /**
   * F4.7 del ciclo fiscal del 01-12: el SII rechazó el SOBRE ENTERO (esquema,
   * carátula o firma) y no registró ningún documento. Antes los 100 quedaban
   * rechazados y se reemitían a mano, gastando 100 folios.
   */
  describe('el SII rechaza el sobre entero', () => {
    const rechazoDelSobre = (estado: string): EstadoConsultaSobre => ({
      codigo: 'rechazado',
      aceptados: 0,
      rechazados: 0,
      reparos: 0,
      glosa: `${estado}: rechazado`,
      estado,
    });

    it.each(['RSC', 'RCT', 'RFR'])('con %s los documentos vuelven a la cola con su mismo folio y su XML', async (estado) => {
      const { sobre, dtes } = await sobreConDtes(3);
      emisor.respuestaSobre = rechazoDelSobre(estado);

      await crearUseCase().execute();

      for (const dte of dtes) {
        const guardado = (await documentos.buscarPorId(dte.id))!;
        expect(guardado.estado.codigo).toBe('timbrado');
        expect(guardado.folio!.valor).toBe(dte.folio!.valor);
        expect(guardado.xmlFirmado).toBe('<xml/>');
        expect(guardado.sobreId).toBeNull();
        expect(guardado.trackId).toBeNull();
        expect(guardado.intentosDeSubida).toBe(1);
      }
      expect(nombresPublicados()).not.toContain('dte.rechazado');
      expect((await sobres.buscarPorId(sobre.id))!.estado).toBe('resuelto');
    });

    it('vuelven con espera: el armador no los toma antes de un minuto', async () => {
      await sobreConDtes(2);
      emisor.respuestaSobre = rechazoDelSobre('RFR');

      await crearUseCase().execute();

      expect(await documentos.reclamarPendientesDeEnvio(AHORA)).toHaveLength(0);
      expect(await documentos.reclamarPendientesDeEnvio(new Date(AHORA.getTime() + 60_000))).toHaveLength(2);
    });

    it('si el rechazo se repite hasta el tope, se rechazan como siempre: ese es el aviso', async () => {
      const { sobre, dtes } = await sobreConDtes(1);
      // Tres vueltas anteriores: rechazado entero, de vuelta a la cola y otra vez recibido.
      for (let vuelta = 1; vuelta <= 3; vuelta++) {
        dtes[0].volverALaCola();
        dtes[0].marcarEnviado(TrackId.crear(`TRK-vuelta-${vuelta}`), sobre.id);
      }
      await documentos.guardar(dtes[0]);
      emisor.respuestaSobre = rechazoDelSobre('RFR');

      await crearUseCase().execute();

      expect((await documentos.buscarPorId(dtes[0].id))!.estado.codigo).toBe('rechazado');
      expect(nombresPublicados()).toContain('dte.rechazado');
    });

    /**
     * R1.4 del repaso fiscal: los fallos de antes de llegar al SII (firmar,
     * subir) contaban para el tope del sobre entero, y el contador no volvía
     * a cero. Una boleta que falló tres veces al firmar quedaba rechazada al
     * primer rechazo del sobre.
     */
    it('lo que falló antes de llegar al SII no cuenta: al primer rechazo del sobre entero vuelve a la cola', async () => {
      const sobre = SobreEnvio.crear({
        tipoSobre: 'boleta',
        rutEmisor: '76123456-0',
        cantidadDocumentos: 1,
        enviadoEn: minutosAntes(30),
        primeraConsultaEn: minutosAntes(1),
      });
      const trackId = TrackId.crear('TRK-tras-tres-fallos');
      sobre.registrarEnvio(trackId);
      const dte = DocumentoTributario.crear({
        tipoDte: TipoDte.BOLETA,
        documentoOrigenId: UniqueEntityId.crear(),
        datosOrigen: { emisor: { rut: '76123456-0' } } as unknown as DocumentoTributario['datosOrigen'],
      });
      dte.timbrar(Folio.crear(7), minutosAntes(45));
      for (let i = 0; i < 3; i++) dte.registrarIntentoFallido(); // tres veces no se pudo firmar
      dte.registrarXmlFirmado('<xml/>');
      dte.marcarEnviado(trackId, sobre.id);
      await sobres.guardarConDocumentos(sobre, [dte]);
      emisor.respuestaSobre = rechazoDelSobre('RSC');

      await crearUseCase().execute();

      const guardado = (await documentos.buscarPorId(dte.id))!;
      expect(guardado.estado.codigo).toBe('timbrado');
      expect(guardado.rechazosDelSobreEntero).toBe(1);
      expect(nombresPublicados()).not.toContain('dte.rechazado');
    });

    it('un rechazo que no es del sobre entero sigue rechazando los documentos', async () => {
      const { dtes } = await sobreConDtes(1);
      emisor.respuestaSobre = { ...rechazoDelSobre('RCH'), rechazados: 1 };

      await crearUseCase().execute();

      expect((await documentos.buscarPorId(dtes[0].id))!.estado.codigo).toBe('rechazado');
    });
  });
});
