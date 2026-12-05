import { Logger } from '@nestjs/common';
import { CorreoASalir } from '@shared/application/correo.port';
import { NoSePudoEnviarElCorreoException } from '@shared/shared.exceptions';
import {
  comoDocumentoEnEspanol,
  REMITENTE_POR_DEFECTO,
  RESPONDER_A_POR_DEFECTO,
  ResendCorreoAdapter,
} from './resend-correo.adapter';

/**
 * DE DÓNDE SALE EL CORREO Y A DÓNDE VA LA RESPUESTA.
 *
 * Son dos datos que no se ven en ninguna pantalla nuestra y que el comerciante
 * ve en cada correo: un remitente mal puesto hace que Resend lo rechace (el
 * dominio tiene que estar verificado), y sin dirección de respuesta el que
 * aprieta "Responder" para pedir ayuda le escribe a una casilla que nadie lee.
 */
describe('ResendCorreoAdapter', () => {
  const CORREO: CorreoASalir = {
    para: 'rosa@losaromos.cl',
    asunto: 'Bienvenida a HiGestio',
    html: '<p>Hola</p>',
    texto: 'Hola',
  };
  const entornoOriginal = { ...process.env };
  let fetchFalso: jest.SpyInstance;

  beforeEach(() => {
    fetchFalso = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ id: 'correo-1' }), { status: 200 }));
    delete process.env.CORREO_REMITENTE;
    delete process.env.CORREO_RESPONDER_A;
  });

  afterEach(() => {
    fetchFalso.mockRestore();
    process.env = { ...entornoOriginal };
  });

  /** Lo que se le mandó a Resend en la última llamada. */
  function cuerpoEnviado(): Record<string, unknown> {
    const [, opciones] = fetchFalso.mock.calls[fetchFalso.mock.calls.length - 1] as [string, RequestInit];
    return JSON.parse(opciones.body as string) as Record<string, unknown>;
  }

  it('sin configurar, sale de avisos@higestio.com y la respuesta llega a contacto@higestio.com', async () => {
    await new ResendCorreoAdapter('clave-de-prueba').enviar(CORREO);

    expect(REMITENTE_POR_DEFECTO).toBe('HiGestio <avisos@higestio.com>');
    expect(RESPONDER_A_POR_DEFECTO).toBe('contacto@higestio.com');
    expect(cuerpoEnviado()).toMatchObject({
      from: 'HiGestio <avisos@higestio.com>',
      reply_to: 'contacto@higestio.com',
      to: ['rosa@losaromos.cl'],
    });
  });

  it('las dos se cambian por variable, sin desplegar código', async () => {
    process.env.CORREO_REMITENTE = 'HiGestio <hola@higestio.com>';
    process.env.CORREO_RESPONDER_A = 'soporte@higestio.com';

    await new ResendCorreoAdapter('clave-de-prueba').enviar(CORREO);

    expect(cuerpoEnviado()).toMatchObject({
      from: 'HiGestio <hola@higestio.com>',
      reply_to: 'soporte@higestio.com',
    });
  });

  it('una variable puesta pero vacía no deja el correo sin remitente', async () => {
    process.env.CORREO_REMITENTE = '   ';
    process.env.CORREO_RESPONDER_A = '';

    await new ResendCorreoAdapter('clave-de-prueba').enviar(CORREO);

    expect(cuerpoEnviado()).toMatchObject({
      from: REMITENTE_POR_DEFECTO,
      reply_to: RESPONDER_A_POR_DEFECTO,
    });
  });

  it('si Resend rechaza, avisa sin dejar la clave en el mensaje ni en el log', async () => {
    fetchFalso.mockResolvedValue(new Response('dominio no verificado', { status: 403 }));
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const envio = new ResendCorreoAdapter('re_clave_secreta').enviar(CORREO);

    await expect(envio).rejects.toThrow(NoSePudoEnviarElCorreoException);
    await expect(envio).rejects.not.toThrow(/re_clave_secreta/);
    expect(JSON.stringify(log.mock.calls)).not.toContain('re_clave_secreta');
    log.mockRestore();
  });

  it('el correo sale diciendo que está en español, para que Gmail no ofrezca traducirlo', async () => {
    await new ResendCorreoAdapter('clave-de-prueba').enviar(CORREO);

    const html = cuerpoEnviado().html as string;
    expect(html).toMatch(/^<!DOCTYPE html><html lang="es">/);
    // Gmail bota el <html> y se queda con lo de adentro: ahí también tiene que decirlo.
    expect(html).toContain('<body><div lang="es"><p>Hola</p></div></body>');
    expect(cuerpoEnviado().text).toBe('Hola');
  });

  it('un correo que ya viene como documento completo sale tal cual', () => {
    const documento = '<!DOCTYPE html><html lang="es"><body><p>Hola</p></body></html>';

    expect(comoDocumentoEnEspanol(documento)).toBe(documento);
  });
  it('los adjuntos viajan en base64 con su nombre, y la respuesta puede ir a otro lado', async () => {
    await new ResendCorreoAdapter('clave-de-prueba').enviar({
      ...CORREO,
      responderA: 'ventas@losaromos.cl',
      adjuntos: [{ nombre: 'factura-33-10.xml', contenido: Buffer.from('<EnvioDTE/>'), tipo: 'application/xml' }],
    });

    expect(cuerpoEnviado()).toMatchObject({
      reply_to: 'ventas@losaromos.cl',
      attachments: [
        {
          filename: 'factura-33-10.xml',
          content: Buffer.from('<EnvioDTE/>').toString('base64'),
          content_type: 'application/xml',
        },
      ],
    });
  });

  it('sin adjuntos no manda el campo', async () => {
    await new ResendCorreoAdapter('clave-de-prueba').enviar(CORREO);

    expect(cuerpoEnviado()).not.toHaveProperty('attachments');
  });

  it('SI RESEND NO CONTESTA, SE CORTA (#149): no deja esperando al que manda el correo', async () => {
    fetchFalso.mockImplementation(
      (_url: string, opciones: RequestInit) =>
        new Promise<Response>((_listo, fallo) => {
          opciones.signal?.addEventListener('abort', () => fallo(new Error('abortado')));
        }),
    );
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const envio = new ResendCorreoAdapter('clave-de-prueba', undefined, undefined, 30).enviar(CORREO);

    await expect(envio).rejects.toBeInstanceOf(NoSePudoEnviarElCorreoException);
    await expect(envio).rejects.toThrow('no contestó a tiempo');
    log.mockRestore();
  });
});
