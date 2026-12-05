import { AuthController } from './auth.controller';
import { CorreoALaConsolaAdapter } from '@shared/infrastructure/correo/correo-a-la-consola.adapter';
import { ResendCorreoAdapter } from '@shared/infrastructure/correo/resend-correo.adapter';
import { CorreoPort } from '@shared/application/correo.port';

/**
 * EL LOGIN TIENE QUE PODER SABER SI ACÁ SALEN CORREOS.
 *
 * Sin este dato, la pantalla ofrece "olvidé mi contraseña" en una instalación
 * donde el correo solo se escribe en la consola del servidor: la persona pide
 * el enlace, el sistema le dice que le llegó, y se queda mirando una bandeja
 * vacía sin saber que no va a llegar nada. Con el dato, el front esconde esa
 * puerta y no promete lo que no puede cumplir.
 *
 * Se prueban los adaptadores de verdad y no un doble, porque lo que puede
 * romperse es justamente el cableado: que el de consola conteste que sí, o que
 * el controller mire otra cosa.
 */
describe('AuthController · metodos dice si esta instalación manda correos', () => {
  function armarControlador(correo: CorreoPort) {
    const google = { estaConfigurado: () => false };

    return new AuthController(
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      google as never,
      correo,
      null as never,
      null as never,
    );
  }

  it('SIN SERVICIO DE CORREO responde correo:false', () => {
    const controlador = armarControlador(new CorreoALaConsolaAdapter());

    expect(controlador.metodosDeEntrada()).toEqual({ google: false, correo: false });
  });

  it('CON RESEND CONFIGURADO responde correo:true', () => {
    // La clave es de mentira a propósito: nadie manda nada, solo se pregunta.
    const controlador = armarControlador(new ResendCorreoAdapter('clave-de-mentira'));

    expect(controlador.metodosDeEntrada()).toEqual({ google: false, correo: true });
  });

  it('y lo de Google sigue contestando lo mismo que antes', () => {
    const google = { estaConfigurado: () => true };
    const controlador = new AuthController(
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      google as never,
      new CorreoALaConsolaAdapter(),
      null as never,
      null as never,
    );

    expect(controlador.metodosDeEntrada().google).toBe(true);
  });
});
