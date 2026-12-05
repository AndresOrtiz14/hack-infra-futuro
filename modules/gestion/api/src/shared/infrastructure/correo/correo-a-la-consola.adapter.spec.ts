import { Logger } from '@nestjs/common';
import { CorreoALaConsolaAdapter } from './correo-a-la-consola.adapter';

/**
 * Sin servicio de correo, en desarrollo el enlace se escribe en la consola (es
 * como se prueba la recuperación en local); en producción, NUNCA: lleva un
 * token que abre la cuenta y los logs los lee cualquiera con acceso al proyecto.
 */
describe('CorreoALaConsolaAdapter', () => {
  const RECUPERACION = {
    para: 'rosa@gmail.com',
    asunto: 'Recupera tu clave de HiGestio',
    html: '<a href="https://elsol.higestio.com/nueva-clave?t=TOKEN-SECRETO">',
    texto: 'Ponla acá:\nhttps://elsol.higestio.com/nueva-clave?t=TOKEN-SECRETO',
  };

  afterEach(() => jest.restoreAllMocks());

  function escrito(entorno: NodeJS.ProcessEnv): Promise<string> {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    return new CorreoALaConsolaAdapter(entorno)
      .enviar(RECUPERACION)
      .then(() => log.mock.calls.map((c) => String(c[0])).join('\n'));
  }

  it('EN PRODUCCIÓN no escribe el enlace ni el token, solo a quién iba y el asunto', async () => {
    const texto = await escrito({ NODE_ENV: 'production' });
    expect(texto).not.toContain('TOKEN-SECRETO');
    expect(texto).not.toContain('nueva-clave');
    expect(texto).toContain('rosa@gmail.com');
    expect(texto).toContain('Recupera tu clave');
  });

  it('en desarrollo sí escribe el enlace: es como se prueba en local', async () => {
    const texto = await escrito({ NODE_ENV: 'development' });
    expect(texto).toContain('nueva-clave?t=TOKEN-SECRETO');
  });
});

/**
 * Lo mismo, armado como lo arma la app (`new CorreoALaConsolaAdapter()`, sin
 * entorno): tiene que leer el NODE_ENV del proceso.
 *
 * EL CORREO QUE NO SALE NO DEJA SU ENLACE EN EL LOG DE PRODUCCIÓN.
 *
 * Si en producción falta la clave de Resend, los correos caen acá. El de
 * recuperar la clave trae un enlace que abre la cuenta: escrito en el log, lo
 * lee cualquiera con acceso a Railway.
 */
describe('El correo a la consola, armado como en la app', () => {
  const entornoOriginal = process.env.NODE_ENV;
  const CORREO = {
    para: 'don.claudio@ejemplo.cl',
    asunto: 'Recupera tu clave',
    html: '<a href="https://higestio.com/recuperar?t=TOKEN-QUE-ABRE-LA-CUENTA">Entrar</a>',
    texto: 'Entra aquí: https://higestio.com/recuperar?t=TOKEN-QUE-ABRE-LA-CUENTA',
  };
  let escrito: string[];

  beforeEach(() => {
    escrito = [];
    jest.spyOn(Logger.prototype, 'log').mockImplementation((mensaje: unknown) => {
      escrito.push(String(mensaje));
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (entornoOriginal === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = entornoOriginal;
  });

  it('en producción escribe a quién y de qué, pero NO el enlace', async () => {
    process.env.NODE_ENV = 'production';

    await new CorreoALaConsolaAdapter().enviar(CORREO);

    expect(escrito.join('\n')).toContain('Recupera tu clave');
    expect(escrito.join('\n')).not.toContain('TOKEN-QUE-ABRE-LA-CUENTA');
  });

  it('en desarrollo sí, que es para lo que existe: probar la recuperación sin ir a la base', async () => {
    process.env.NODE_ENV = 'development';

    await new CorreoALaConsolaAdapter().enviar(CORREO);

    expect(escrito.join('\n')).toContain('TOKEN-QUE-ABRE-LA-CUENTA');
  });
});
