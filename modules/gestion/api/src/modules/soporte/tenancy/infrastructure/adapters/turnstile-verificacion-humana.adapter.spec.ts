import { Logger } from '@nestjs/common';
import { SITEVERIFY_DE_TURNSTILE, TurnstileVerificacionHumanaAdapter } from './turnstile-verificacion-humana.adapter';

/** Cómo se le pregunta a Cloudflare si la casilla vale (#141 de la lista del 29-11). */
describe('TurnstileVerificacionHumanaAdapter', () => {
  let fetchFalso: jest.SpyInstance;
  let log: jest.SpyInstance;

  beforeEach(() => {
    fetchFalso = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));
    log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    fetchFalso.mockRestore();
    log.mockRestore();
  });

  it('sin clave secreta queda apagado y no sale a la red', async () => {
    const apagado = new TurnstileVerificacionHumanaAdapter('  ');

    expect(apagado.estaActiva()).toBe(false);
    expect(await apagado.esUnaPersona('respuesta', null)).toBe(false);
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it('le manda a Cloudflare la clave, la respuesta y la IP, y cree lo que contesta', async () => {
    const turnstile = new TurnstileVerificacionHumanaAdapter('clave-secreta');

    expect(turnstile.estaActiva()).toBe(true);
    expect(await turnstile.esUnaPersona('respuesta-de-la-casilla', '200.1.1.1')).toBe(true);

    const [url, opciones] = fetchFalso.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(SITEVERIFY_DE_TURNSTILE);
    const cuerpo = opciones.body as URLSearchParams;
    expect(cuerpo.get('secret')).toBe('clave-secreta');
    expect(cuerpo.get('response')).toBe('respuesta-de-la-casilla');
    expect(cuerpo.get('remoteip')).toBe('200.1.1.1');
  });

  it('si Cloudflare dice que no, es que no', async () => {
    fetchFalso.mockResolvedValue(new Response(JSON.stringify({ success: false }), { status: 200 }));

    expect(await new TurnstileVerificacionHumanaAdapter('clave-secreta').esUnaPersona('robot', null)).toBe(false);
  });

  it('SI CLOUDFLARE NO CONTESTA O CONTESTA MAL, no lanza: es que no (y la persona reintenta)', async () => {
    fetchFalso.mockRejectedValueOnce(new Error('sin red'));
    expect(await new TurnstileVerificacionHumanaAdapter('clave-secreta').esUnaPersona('r', null)).toBe(false);

    fetchFalso.mockResolvedValueOnce(new Response('caído', { status: 503 }));
    expect(await new TurnstileVerificacionHumanaAdapter('clave-secreta').esUnaPersona('r', null)).toBe(false);
  });

  it('no espera para siempre: corta a los pocos segundos', async () => {
    fetchFalso.mockImplementation(
      (_url: string, opciones: RequestInit) =>
        new Promise<Response>((_listo, fallo) => {
          opciones.signal?.addEventListener('abort', () => fallo(new Error('abortado')));
        }),
    );

    expect(await new TurnstileVerificacionHumanaAdapter('clave-secreta', 30).esUnaPersona('r', null)).toBe(false);
  });
});
