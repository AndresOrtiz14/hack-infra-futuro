import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DecidirDteRecibidoService } from './decidir-dte-recibido.service';
import { CasillaDeIntercambioPort, RespuestaPorCorreo } from '../../domain/ports/casilla-de-intercambio.port';
import { DteRecibidoRepository } from '../../domain/repositories/dte-recibido.repository';
import { DecisionComercial, DteRecibido } from '../../domain/entities/dte-recibido.entity';
import { DteRecibidoNoSePuedeDecidirException } from '../../fiscal.exceptions';
import { armarCertificadoDePruebas } from '../sii/certificado-de-pruebas';

/**
 * F5.6 del ciclo fiscal (F4 del 12-11): la factura que llega ya no se acepta
 * sola. Esto es lo que hace el administrador con ella: aceptarla o reclamarla,
 * con la respuesta firmada que se le manda al emisor.
 */
describe('Aceptar o reclamar una factura que llegó', () => {
  const NUESTRO_RUT = '76123456-0';
  const AHORA = new Date(2026, 11, 3, 10, 0, 0);
  const CODIGO_DEL_ACUSE = 1789000000;

  const ENVIO = `<?xml version="1.0" encoding="ISO-8859-1"?>
<EnvioDTE xmlns="http://www.sii.cl/SiiDte" version="1.0">
<SetDTE ID="SET_DEL_PROVEEDOR">
<Caratula version="1.0">
<RutEmisor>78467868-7</RutEmisor>
<RutReceptor>${NUESTRO_RUT}</RutReceptor>
</Caratula>
<DTE version="1.0"><Documento ID="F1T33">
<Encabezado>
<IdDoc><TipoDTE>33</TipoDTE><Folio>128</Folio><FchEmis>2026-12-01</FchEmis></IdDoc>
<Emisor><RUTEmisor>78467868-7</RUTEmisor></Emisor>
<Receptor><RUTRecep>${NUESTRO_RUT}</RUTRecep></Receptor>
<Totales><MntTotal>916995</MntTotal></Totales>
</Encabezado>
</Documento><Signature><DigestValue>ABC</DigestValue></Signature></DTE>
</SetDTE>
<Signature><DigestValue>DIGEST-DEL-ENVIO</DigestValue></Signature>
</EnvioDTE>`;

  class CasillaDeMentira extends CasillaDeIntercambioPort {
    respuestas: RespuestaPorCorreo[] = [];
    falla: Error | null = null;
    documentosSinLeer() {
      return Promise.resolve([]);
    }
    responder(respuesta: RespuestaPorCorreo): Promise<void> {
      if (this.falla) return Promise.reject(this.falla);
      this.respuestas.push(respuesta);
      return Promise.resolve();
    }
    marcarAtendido(): Promise<void> {
      return Promise.resolve();
    }
  }

  /** Guarda en memoria y toma la decisión con la misma condición que el UPDATE de verdad. */
  class RepositorioDeMentira extends DteRecibidoRepository {
    readonly filas = new Map<string, DteRecibido>();
    guardarSiEsNuevo(documento: DteRecibido): Promise<boolean> {
      this.filas.set(documento.id.toString(), documento);
      return Promise.resolve(true);
    }
    yaRecibidos() {
      return Promise.resolve([]);
    }
    listar() {
      return Promise.resolve([...this.filas.values()]);
    }
    buscarPorId(id: UniqueEntityId): Promise<DteRecibido | null> {
      return Promise.resolve(this.filas.get(id.toString()) ?? null);
    }
    tomarDecision(id: UniqueEntityId, decision: DecisionComercial, motivo: string | null, ahora: Date): Promise<boolean> {
      const fila = this.filas.get(id.toString());
      if (!fila || !fila.sePuedeDecidir()) return Promise.resolve(false);
      this.filas.set(id.toString(), conDecision(fila, decision, motivo, ahora));
      return Promise.resolve(true);
    }
    deshacerDecision(id: UniqueEntityId): Promise<void> {
      const fila = this.filas.get(id.toString());
      if (fila) this.filas.set(id.toString(), conDecision(fila, null, null, null));
      return Promise.resolve();
    }
  }

  function conDecision(
    fila: DteRecibido,
    decision: DecisionComercial | null,
    motivo: string | null,
    cuando: Date | null,
  ): DteRecibido {
    return DteRecibido.reconstituir(
      {
        tipoDte: fila.tipoDte,
        folio: fila.folio,
        rutEmisor: fila.rutEmisor,
        razonSocialEmisor: fila.razonSocialEmisor,
        rutReceptor: fila.rutReceptor,
        montoTotal: fila.montoTotal,
        fechaEmision: fila.fechaEmision,
        envioId: fila.envioId,
        nombreArchivo: fila.nombreArchivo,
        xml: fila.xml,
        estadoRecepcion: fila.estadoRecepcion,
        recibidoEn: fila.recibidoEn,
        respondidoEn: fila.respondidoEn,
        correoRemitente: fila.correoRemitente,
        codigoEnvio: fila.codigoEnvio,
        decisionComercial: decision,
        motivoDecision: motivo,
        decididoEn: cuando,
      },
      fila.id,
    );
  }

  let casilla: CasillaDeMentira;
  let repositorio: RepositorioDeMentira;
  let recibido: DteRecibido;

  beforeEach(async () => {
    casilla = new CasillaDeMentira();
    repositorio = new RepositorioDeMentira();
    recibido = DteRecibido.crear({
      tipoDte: 33,
      folio: 128,
      rutEmisor: '78467868-7',
      razonSocialEmisor: null,
      rutReceptor: NUESTRO_RUT,
      montoTotal: 916995,
      fechaEmision: '2026-12-01',
      envioId: 'SET_DEL_PROVEEDOR',
      nombreArchivo: 'envio.xml',
      xml: ENVIO,
      estadoRecepcion: 0,
      recibidoEn: new Date(2026, 11, 2, 9, 0, 0),
      correoRemitente: 'facturacion@proveedor.cl',
      codigoEnvio: CODIGO_DEL_ACUSE,
    });
    await repositorio.guardarSiEsNuevo(recibido);
  });

  function armar(): DecidirDteRecibidoService {
    const certificado = armarCertificadoDePruebas({ rut: '21491046-2', nombre: 'DANILO PALAVECINO' });
    const almacen = {
      obtenerCredenciales: () =>
        Promise.resolve({ pfx: certificado.pfx, password: certificado.password, rutTitular: '21491046-2' }),
    };
    const emisor = { obtenerEmisor: () => Promise.resolve({ rut: NUESTRO_RUT }) };
    const certificados = { vigente: () => Promise.resolve({ id: 'uno' }) };
    return new DecidirDteRecibidoService(casilla, repositorio, almacen, emisor as never, certificados as never);
  }

  it('aceptar le manda al emisor la respuesta firmada, con el mismo código del acuse, y queda anotado', async () => {
    const resultado = await armar().ejecutar(recibido.id.toString(), { decision: 'aceptado' }, AHORA);

    expect(resultado.decisionComercial).toBe('aceptado');
    expect(resultado.decididoEn).toEqual(AHORA);
    expect(casilla.respuestas).toHaveLength(1);
    expect(casilla.respuestas[0].para).toBe('facturacion@proveedor.cl');
    const xml = casilla.respuestas[0].adjuntos[0].contenido;
    expect(xml).toContain('<ResultadoDTE>');
    expect(xml).toContain(`<CodEnvio>${CODIGO_DEL_ACUSE}</CodEnvio>`);
    expect(xml).toContain('<EstadoDTE>0</EstadoDTE>');
    expect(xml).toContain('<Folio>128</Folio>');
    expect(xml).toContain('<Signature');
  });

  it('reclamar manda el RECHAZADO con el motivo', async () => {
    const resultado = await armar().ejecutar(
      recibido.id.toString(),
      { decision: 'reclamado', motivo: 'La mercadería no llegó' },
      AHORA,
    );

    expect(resultado.decisionComercial).toBe('reclamado');
    expect(resultado.motivoDecision).toBe('La mercadería no llegó');
    const xml = casilla.respuestas[0].adjuntos[0].contenido;
    expect(xml).toContain('<EstadoDTE>2</EstadoDTE>');
    expect(xml).toContain('<EstadoDTEGlosa>RECHAZADO: La mercadería no llegó</EstadoDTEGlosa>');
  });

  it('lo ya decidido no se vuelve a decidir: una sola respuesta al emisor', async () => {
    await armar().ejecutar(recibido.id.toString(), { decision: 'aceptado' }, AHORA);

    await expect(
      armar().ejecutar(recibido.id.toString(), { decision: 'reclamado', motivo: 'cambié de idea' }, AHORA),
    ).rejects.toBeInstanceOf(DteRecibidoNoSePuedeDecidirException);
    expect(casilla.respuestas).toHaveLength(1);
  });

  it('si la respuesta no sale, la decisión se deshace y queda pendiente', async () => {
    casilla.falla = new Error('el servidor de correo cortó');

    await expect(armar().ejecutar(recibido.id.toString(), { decision: 'aceptado' }, AHORA)).rejects.toThrow('cortó');

    expect((await repositorio.buscarPorId(recibido.id))!.decisionComercial).toBeNull();
  });

  it('lo que no llegó bien (error de RUT, repetido) no se acepta ni se reclama', async () => {
    const conError = DteRecibido.crear({
      ...{
        tipoDte: 33,
        folio: 129,
        rutEmisor: '78467868-7',
        razonSocialEmisor: null,
        rutReceptor: '60803000-K',
        montoTotal: 1,
        fechaEmision: '2026-12-01',
        envioId: 'SET',
        nombreArchivo: 'envio.xml',
        xml: ENVIO,
        recibidoEn: AHORA,
      },
      estadoRecepcion: 3,
    });
    await repositorio.guardarSiEsNuevo(conError);

    await expect(armar().ejecutar(conError.id.toString(), { decision: 'aceptado' }, AHORA)).rejects.toBeInstanceOf(
      DteRecibidoNoSePuedeDecidirException,
    );
    expect(casilla.respuestas).toHaveLength(0);
  });
});
