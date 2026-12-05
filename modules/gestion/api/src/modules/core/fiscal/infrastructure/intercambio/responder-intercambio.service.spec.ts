import { ResponderIntercambioService } from './responder-intercambio.service';
import {
  CasillaDeIntercambioPort,
  CorreoConDocumentos,
  RespuestaPorCorreo,
} from '../../domain/ports/casilla-de-intercambio.port';
import { DteRecibidoRepository } from '../../domain/repositories/dte-recibido.repository';
import { DteRecibido } from '../../domain/entities/dte-recibido.entity';
import { armarCertificadoDePruebas } from '../sii/certificado-de-pruebas';

/**
 * CONTESTAR LO QUE LLEGA A LA CASILLA.
 *
 * Lo que estos tests cuidan no es el XML, que tiene el suyo, sino el ORDEN y lo
 * que pasa cuando algo se rompe en el medio: que un correo malo no frene a los
 * demás, que el documento se guarde antes de contestar, y que el correo se
 * marque leído recién al final. Un proceso que muere entre contestar y marcar
 * vuelve a contestar, y eso es a propósito: contestar dos veces es ruido, no
 * contestar es incumplir un plazo legal.
 */
describe('Contestar el intercambio', () => {
  const NUESTRO_RUT = '76123456-0';
  const AHORA = new Date(2026, 8, 12, 9, 0, 0);

  const ENVIO = `<?xml version="1.0" encoding="ISO-8859-1"?>
<EnvioDTE xmlns="http://www.sii.cl/SiiDte" version="1.0">
<SetDTE ID="SET_DEL_PROVEEDOR">
<Caratula version="1.0">
<RutEmisor>78467868-7</RutEmisor>
<RutReceptor>${NUESTRO_RUT}</RutReceptor>
</Caratula>
<DTE version="1.0"><Documento ID="F1T33">
<Encabezado>
<IdDoc><TipoDTE>33</TipoDTE><Folio>128</Folio><FchEmis>2026-09-11</FchEmis></IdDoc>
<Emisor><RUTEmisor>78467868-7</RUTEmisor></Emisor>
<Receptor><RUTRecep>${NUESTRO_RUT}</RUTRecep></Receptor>
<Totales><MntTotal>916995</MntTotal></Totales>
</Encabezado>
</Documento><Signature><DigestValue>ABC</DigestValue></Signature></DTE>
</SetDTE>
<Signature><DigestValue>DIGEST-DEL-ENVIO</DigestValue></Signature>
</EnvioDTE>`;

  function unCorreo(sobrescritos: Partial<CorreoConDocumentos> = {}): CorreoConDocumentos {
    return {
      id: '1',
      remitente: 'facturacion@proveedor.cl',
      asunto: 'Factura 128',
      fecha: AHORA,
      adjuntos: [{ nombre: 'envio.xml', contenido: ENVIO }],
      ...sobrescritos,
    };
  }

  class CasillaDeMentira extends CasillaDeIntercambioPort {
    respuestas: RespuestaPorCorreo[] = [];
    atendidos: string[] = [];
    constructor(private readonly correos: CorreoConDocumentos[]) {
      super();
    }
    documentosSinLeer(): Promise<CorreoConDocumentos[]> {
      return Promise.resolve(this.correos);
    }
    responder(respuesta: RespuestaPorCorreo): Promise<void> {
      this.respuestas.push(respuesta);
      return Promise.resolve();
    }
    marcarAtendido(id: string): Promise<void> {
      this.atendidos.push(id);
      return Promise.resolve();
    }
  }

  class RepositorioDeMentira extends DteRecibidoRepository {
    guardados: DteRecibido[] = [];
    yaEstaban: { tipoDte: number; folio: number; rutEmisor: string }[] = [];
    guardarSiEsNuevo(documento: DteRecibido): Promise<boolean> {
      const repetido = this.guardados.some(
        (g) => g.tipoDte === documento.tipoDte && g.folio === documento.folio,
      );
      if (!repetido) this.guardados.push(documento);
      return Promise.resolve(!repetido);
    }
    yaRecibidos(): Promise<{ tipoDte: number; folio: number; rutEmisor: string }[]> {
      return Promise.resolve(this.yaEstaban);
    }
    listar(): Promise<DteRecibido[]> {
      return Promise.resolve(this.guardados);
    }
    buscarPorId(): Promise<DteRecibido | null> {
      return Promise.resolve(null);
    }
    tomarDecision(): Promise<boolean> {
      return Promise.resolve(false);
    }
    deshacerDecision(): Promise<void> {
      return Promise.resolve();
    }
  }

  function armar(casilla: CasillaDeIntercambioPort, repositorio: DteRecibidoRepository) {
    const certificado = armarCertificadoDePruebas({ rut: '21491046-2', nombre: 'DANILO PALAVECINO' });
    const almacen = {
      obtenerCredenciales: () =>
        Promise.resolve({ pfx: certificado.pfx, password: certificado.password, rutTitular: '21491046-2' }),
    };
    const emisor = { obtenerEmisor: () => Promise.resolve({ rut: NUESTRO_RUT }) };
    const certificados = { vigente: () => Promise.resolve({ id: 'uno' }) };

    return new ResponderIntercambioService(
      casilla,
      repositorio,
      almacen as never,
      emisor as never,
      certificados as never,
    );
  }

  /**
   * F5.6 del ciclo fiscal (F4 del 12-11): antes se firmaba solo un "ACEPTADO"
   * a toda factura que llegaba. Aceptar o reclamar lo decide un administrador.
   */
  it('guarda el documento y SOLO acusa recibo: la aceptación queda pendiente', async () => {
    const casilla = new CasillaDeMentira([unCorreo()]);
    const repositorio = new RepositorioDeMentira();

    const resumen = await armar(casilla, repositorio).ejecutar(AHORA);

    expect(resumen.documentosNuevos).toBe(1);
    expect(repositorio.guardados[0].folio).toBe(128);
    expect(casilla.respuestas).toHaveLength(1);
    expect(casilla.respuestas[0].adjuntos.map((a) => a.nombre)).toEqual([expect.stringContaining('acuse')]);
    expect(casilla.respuestas[0].para).toBe('facturacion@proveedor.cl');
    expect(casilla.respuestas[0].adjuntos[0].contenido).toContain('<RespuestaDTE');
    expect(casilla.respuestas[0].adjuntos[0].contenido).toContain('<RecepcionEnvio>');
    expect(casilla.respuestas[0].adjuntos[0].contenido).toContain('<Signature');
    expect(casilla.respuestas[0].adjuntos[0].contenido).not.toContain('<ResultadoDTE>');
    // Lo que hace falta para contestar después, cuando el administrador decida.
    expect(repositorio.guardados[0].decisionComercial).toBeNull();
    expect(repositorio.guardados[0].correoRemitente).toBe('facturacion@proveedor.cl');
    expect(repositorio.guardados[0].codigoEnvio).toBe(Math.floor(AHORA.getTime() / 1000));
  });

  it('el correo se marca leído recién después de contestar', async () => {
    const casilla = new CasillaDeMentira([unCorreo()]);
    const orden: string[] = [];
    casilla.responder = (r) => {
      orden.push('contesta');
      casilla.respuestas.push(r);
      return Promise.resolve();
    };
    casilla.marcarAtendido = (id) => {
      orden.push('marca');
      casilla.atendidos.push(id);
      return Promise.resolve();
    };

    await armar(casilla, new RepositorioDeMentira()).ejecutar(AHORA);

    expect(orden).toEqual(['contesta', 'marca']);
  });

  it('el documento que ya había llegado se cuenta como repetido y no se duplica', async () => {
    const casilla = new CasillaDeMentira([unCorreo(), unCorreo({ id: '2' })]);
    const repositorio = new RepositorioDeMentira();

    const resumen = await armar(casilla, repositorio).ejecutar(AHORA);

    expect(resumen.documentosNuevos).toBe(1);
    expect(resumen.documentosRepetidos).toBe(1);
    expect(repositorio.guardados).toHaveLength(1);
  });

  /**
   * F5.6: la casilla es una para toda la plataforma. Antes un negocio
   * contestaba (y marcaba leído) el correo de otro RUT, y su dueño nunca lo
   * veía.
   */
  it('el correo dirigido a otro RUT no se contesta, no se guarda y no se marca: es de otro negocio', async () => {
    const deOtro = ENVIO.replace(`<RutReceptor>${NUESTRO_RUT}</RutReceptor>`, '<RutReceptor>60803000-K</RutReceptor>');
    const casilla = new CasillaDeMentira([unCorreo({ adjuntos: [{ nombre: 'ajeno.xml', contenido: deOtro }] })]);
    const repositorio = new RepositorioDeMentira();

    const resumen = await armar(casilla, repositorio).ejecutar(AHORA);

    expect(resumen.correosDeOtroRut).toBe(1);
    expect(resumen.correosLeidos).toBe(0);
    expect(repositorio.guardados).toHaveLength(0);
    expect(casilla.respuestas).toHaveLength(0);
    expect(casilla.atendidos).toHaveLength(0);
  });

  it('si el correo trae lo nuestro y lo de otro RUT, se contesta lo nuestro y el correo queda para el otro', async () => {
    const deOtro = ENVIO.replace(`<RutReceptor>${NUESTRO_RUT}</RutReceptor>`, '<RutReceptor>60803000-K</RutReceptor>');
    const casilla = new CasillaDeMentira([
      unCorreo({
        adjuntos: [
          { nombre: 'nuestro.xml', contenido: ENVIO },
          { nombre: 'ajeno.xml', contenido: deOtro },
        ],
      }),
    ]);
    const repositorio = new RepositorioDeMentira();

    const resumen = await armar(casilla, repositorio).ejecutar(AHORA);

    expect(casilla.respuestas.map((r) => r.asunto)).toEqual(['Respuesta a nuestro.xml']);
    expect(repositorio.guardados).toHaveLength(1);
    expect(casilla.atendidos).toHaveLength(0);
    expect(resumen.correosDeOtroRut).toBe(1);
  });

  it('dentro de un envío nuestro, el documento a nombre de otro se acusa con error y no queda para decidir', async () => {
    const conDocumentoAjeno = ENVIO.replace(`<RUTRecep>${NUESTRO_RUT}</RUTRecep>`, '<RUTRecep>60803000-K</RUTRecep>');
    const casilla = new CasillaDeMentira([unCorreo({ adjuntos: [{ nombre: 'raro.xml', contenido: conDocumentoAjeno }] })]);
    const repositorio = new RepositorioDeMentira();

    await armar(casilla, repositorio).ejecutar(AHORA);

    expect(casilla.respuestas[0].adjuntos[0].contenido).toContain('<EstadoRecepDTE>3</EstadoRecepDTE>');
    expect(repositorio.guardados[0].sePuedeDecidir()).toBe(false);
  });

  it('un correo que falla no frena a los que vienen atrás', async () => {
    const casilla = new CasillaDeMentira([unCorreo({ id: 'malo' }), unCorreo({ id: 'bueno' })]);
    casilla.responder = (respuesta) => {
      if (casilla.respuestas.length === 0) {
        casilla.respuestas.push(respuesta);
        return Promise.reject(new Error('el servidor de correo cortó'));
      }
      casilla.respuestas.push(respuesta);
      return Promise.resolve();
    };

    const resumen = await armar(casilla, new RepositorioDeMentira()).ejecutar(AHORA);

    // El de abajo puede ser el que tiene el plazo más corto.
    expect(resumen.problemas).toHaveLength(1);
    expect(resumen.problemas[0]).toContain('cortó');
    expect(casilla.atendidos).toEqual(['bueno']);
  });

  it('el adjunto que no se puede leer se anota y no se contesta', async () => {
    const casilla = new CasillaDeMentira([
      unCorreo({ adjuntos: [{ nombre: 'roto.xml', contenido: '<html>esto no es un envío</html>' }] }),
    ]);

    const resumen = await armar(casilla, new RepositorioDeMentira()).ejecutar(AHORA);

    expect(resumen.problemas[0]).toContain('roto.xml');
    expect(casilla.respuestas).toHaveLength(0);
  });

  it('sin correos no toca el certificado ni la casilla', async () => {
    const casilla = new CasillaDeMentira([]);
    const resumen = await armar(casilla, new RepositorioDeMentira()).ejecutar(AHORA);

    expect(resumen.correosLeidos).toBe(0);
    expect(casilla.respuestas).toHaveLength(0);
  });
});
