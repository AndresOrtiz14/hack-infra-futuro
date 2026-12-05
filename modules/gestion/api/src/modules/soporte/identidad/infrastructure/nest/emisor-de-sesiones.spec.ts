import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { secretoDeRenovacion, secretoDeSesion } from '@shared/infrastructure/nest/secretos-jwt';
import { DURACION_MAXIMA_DE_LA_SESION_SEGUNDOS, EmisorDeSesiones } from './emisor-de-sesiones';

/**
 * Los tokens dicen para qué son, y la sesión entera tiene techo.
 *
 * Con el `JwtService` de verdad y los mismos secretos que la app (los de
 * desarrollo, fuera de producción): lo que se prueba es lo que queda firmado.
 */
describe('EmisorDeSesiones', () => {
  const jwt = new JwtService({ secret: secretoDeSesion(), signOptions: { expiresIn: '8h' } });
  const emisor = new EmisorDeSesiones(jwt);
  const DATOS = {
    usuarioId: '11111111-1111-4111-8111-111111111111',
    tenantId: '22222222-2222-4222-8222-222222222222',
    esAdmin: true,
    modulos: ['ventas'],
    sucursalId: null,
  };
  const enSegundos = (d: Date) => Math.floor(d.getTime() / 1000);

  it('el acceso dice "acceso" y la renovación dice "renovacion", con el momento en que entró', () => {
    const ahora = new Date();
    const { accessToken, refreshToken } = emisor.emitir(DATOS, ahora);

    expect(jwt.verify(accessToken)).toMatchObject({ ...DATOS, typ: 'acceso' });
    expect(jwt.verify(refreshToken, { secret: secretoDeRenovacion() })).toMatchObject({
      ...DATOS,
      typ: 'renovacion',
      inicio: enSegundos(ahora),
    });
  });

  it('un token de acceso no sirve para renovar, aunque alguien firme los dos con el mismo secreto', () => {
    const disfrazado = jwt.sign({ ...DATOS, typ: 'acceso' }, { secret: secretoDeRenovacion() });

    expect(() => emisor.leerRenovacion(disfrazado)).toThrow(UnauthorizedException);
  });

  it('LA SESIÓN NO SE ESTIRA PARA SIEMPRE: pasados noventa días desde que entró, no se renueva', () => {
    const entro = new Date('2026-09-01T12:00:00Z');
    const { refreshToken } = emisor.emitir(DATOS, new Date(), enSegundos(entro));

    // Al mes y medio sigue: el computador de la caja no pide la clave todos los meses.
    const alDia45 = new Date(entro.getTime() + 45 * 86_400_000);
    expect(emisor.leerRenovacion(refreshToken, alDia45).inicio).toBe(enSegundos(entro));

    const alDia91 = new Date(entro.getTime() + 91 * 86_400_000);
    expect(() => emisor.leerRenovacion(refreshToken, alDia91)).toThrow(/Vuelve a entrar/);
    expect(DURACION_MAXIMA_DE_LA_SESION_SEGUNDOS).toBe(90 * 86_400);
  });

  it('una renovación de antes del cambio (sin "typ" ni "inicio") sigue sirviendo: el despliegue no saca a nadie', () => {
    const vieja = jwt.sign(DATOS, { secret: secretoDeRenovacion(), expiresIn: '7d' });

    const leida = emisor.leerRenovacion(vieja);

    // Sin `inicio`, cuenta desde que se firmó: de ahí corren los treinta días.
    expect(leida.inicio).toBe(leida.iat);
  });

  it('una renovación con firma ajena o vencida es 401', () => {
    expect(() => emisor.leerRenovacion('cualquier-cosa')).toThrow(UnauthorizedException);
  });
});
