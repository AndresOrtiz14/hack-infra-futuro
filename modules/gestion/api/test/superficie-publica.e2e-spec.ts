/**
 * LO QUE CUALQUIERA PUEDE LLAMAR SIN SESIÓN.
 *
 * Las rutas `@Public()` (la boleta pública, los avisos y las vueltas de las
 * pasarelas, el healthcheck) no piden token: las puede llamar cualquier equipo,
 * todas las veces que quiera. Cada una tiene un tope por minuto por IP, y la IP
 * es la de la PERSONA, no la del borde de Railway (ver `SALTOS_DE_PROXY`).
 *
 * Los pedidos de acá llegan con los encabezados tal como los entrega Railway:
 * `X-Forwarded-For: <persona>, <borde>`.
 */
import { INestApplication } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getOptionsToken, ThrottlerGuard, ThrottlerModuleOptions } from '@nestjs/throttler';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';
import { Usuario } from '@modules/identidad/domain/entities/usuario.entity';
import { NombreUsuario } from '@modules/identidad/domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '@modules/identidad/domain/value-objects/password-hash.vo';
import {
  AppDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from './utils/app-de-pruebas';
import { DataSource } from 'typeorm';
import { confiarEnElProxy } from '../src/main-config';
import { IS_PUBLIC_KEY } from '@shared/infrastructure/nest/public.decorator';
import {
  AVISOS_DE_PASARELA_POR_MINUTO,
  CONSULTAS_PUBLICAS_POR_MINUTO,
} from '@shared/infrastructure/nest/tope-por-ip';

const BORDE = '46.151.194.130';
const UUID_QUE_NO_EXISTE = '00000000-0000-4000-8000-0000000000ff';

describe('La superficie pública — E2E HTTP', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    // `main.ts` lo hace al arrancar; la app de pruebas no pasa por ahí.
    confiarEnElProxy(app as NestExpressApplication);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const servidor = () => app.getHttpServer() as Parameters<typeof request>[0];
  const desde = (persona: string) => ({
    get: (url: string) => request(servidor()).get(url).set('X-Forwarded-For', `${persona}, ${BORDE}`),
    post: (url: string) => request(servidor()).post(url).set('X-Forwarded-For', `${persona}, ${BORDE}`),
  });

  describe('los topes por IP', () => {
    it('la boleta pública: una persona recorriendo identificadores se corta, la siguiente no', async () => {
      const curioso = desde('203.0.113.10');
      for (let i = 0; i < CONSULTAS_PUBLICAS_POR_MINUTO; i += 1) {
        expect((await curioso.get(`/publico/boletas/${UUID_QUE_NO_EXISTE}`)).status).toBe(404);
      }

      expect((await curioso.get(`/publico/boletas/${UUID_QUE_NO_EXISTE}`)).status).toBe(429);
      // Otra persona que entra por el MISMO borde de Railway no paga lo del primero.
      expect((await desde('198.51.100.20').get(`/publico/boletas/${UUID_QUE_NO_EXISTE}`)).status).toBe(404);
    });

    it('los avisos de Mercado Pago aguantan una ráfaga entera antes de cortar', async () => {
      // Sin la clave de los avisos configurada en la suite, todos responden 401:
      // lo que se mide acá es cuántos pasan antes del tope, no la firma.
      const mercadoPago = desde('54.88.218.97');
      for (let i = 0; i < AVISOS_DE_PASARELA_POR_MINUTO; i += 1) {
        expect((await mercadoPago.post('/pagos-pos/avisos/mercadopago?type=order&data.id=ORD1')).status).toBe(401);
      }

      expect((await mercadoPago.post('/pagos-pos/avisos/mercadopago?type=order&data.id=ORD1')).status).toBe(429);
    });

    /**
     * La red para la próxima ruta pública: si alguien agrega una sin tope, esto
     * la nombra. Cubre también las de la cuenta y el alta (`AuthController`,
     * `TenantController`).
     *
     * Una ruta con el guard y sin `@Throttle` propio usa el tope del módulo
     * (`ThrottlerModule.forRoot` en `app.module.ts`), y eso también es un tope.
     * Se lee de la configuración de la app, no de un número copiado acá.
     */
    it('toda ruta pública tiene su tope, salvo las que no lo necesitan', () => {
      // Sin tope A PROPÓSITO, cada una con su motivo. Si alguna gana un tope,
      // sale de esta lista; si aparece otra sin tope, el test la nombra.
      const sinTopeAProposito = [
        // Dos sí o no de la instalación (si hay Google, si hay correo): no
        // tocan la base ni dicen nada de ningún negocio ni de nadie.
        'AuthController.metodosDeEntrada',
        // Sin un token de renovación firmado y vigente es un 401 sin tocar la
        // base, así que no hay nada que adivinar. En un local todos los
        // equipos salen por la misma IP y renuevan solos: un tope por IP los
        // podría sacar a todos a la vez.
        'AuthController.refresh',
        // Lo mismo que renovar: sin una renovación firmada y vigente no toca la
        // base, y con una solo cierra esa misma sesión (19-10-2026).
        'AuthController.salir',
      ];
      const opciones = app.get<ThrottlerModuleOptions>(getOptionsToken(), { strict: false });
      const topeDelModulo = (Array.isArray(opciones) ? opciones : opciones.throttlers).find(
        (t) => (t.name ?? 'default') === 'default',
      )?.limit;
      expect(typeof topeDelModulo).toBe('number');
      const sinTope: string[] = [];

      for (const modulo of app.get(ModulesContainer).values()) {
        for (const envoltorio of modulo.controllers.values()) {
          const clase = envoltorio.metatype as (new (...args: unknown[]) => unknown) | null;
          if (!clase) continue;
          const prototipo = clase.prototype as Record<string, unknown>;
          for (const nombre of Object.getOwnPropertyNames(prototipo)) {
            const metodo = prototipo[nombre];
            if (nombre === 'constructor' || typeof metodo !== 'function') continue;
            const publica =
              Reflect.getMetadata(IS_PUBLIC_KEY, metodo) === true || Reflect.getMetadata(IS_PUBLIC_KEY, clase) === true;
            if (!publica) continue;
            const guards = [
              ...((Reflect.getMetadata('__guards__', metodo) as unknown[] | undefined) ?? []),
              ...((Reflect.getMetadata('__guards__', clase) as unknown[] | undefined) ?? []),
            ];
            const limite = (Reflect.getMetadata('THROTTLER:LIMITdefault', metodo) ??
              Reflect.getMetadata('THROTTLER:LIMITdefault', clase) ??
              topeDelModulo) as unknown;
            if (!guards.includes(ThrottlerGuard) || typeof limite !== 'number') {
              sinTope.push(`${clase.name}.${nombre}`);
            }
          }
        }
      }

      expect(sinTope.sort()).toEqual([...sinTopeAProposito].sort());
    });
  });

  /**
   * EL CANDADO DE LA ENTRADA TAMBIÉN CUENTA POR LA PERSONA, NO POR EL BORDE.
   *
   * `CandadoDeEntrada` bloquea una cuenta DESDE UN LUGAR después de cinco
   * claves malas, y el lugar sale de `req.ip`. Con un solo salto de confianza,
   * `req.ip` era la IP del borde de Railway: quien probaba claves desde
   * Santiago le bloqueaba la cuenta a la cajera que entraba por el mismo
   * borde, en otro local. Con los dos saltos cada una tiene su lugar. Desde
   * el 29-11-2026 no hay bloqueo de la cuenta entera: cada lugar se bloquea a
   * sí mismo (cinco contra esa cuenta, o treinta contra cualquiera).
   *
   * Estos topes no se apagan con `THROTTLE_OFF`, así que acá cuentan de verdad.
   */
  describe('el candado de la entrada, detrás del proxy', () => {
    const CLAVE = 'clave-de-la-cajera-77';

    async function crearCajera(username: string): Promise<void> {
      const hash = await bcrypt.hash(CLAVE, 4);
      await TenantContext.run(entorno.tenantId, () =>
        app.get(UsuarioRepository).guardar(
          Usuario.crear({
            username: NombreUsuario.crear(username),
            passwordHash: PasswordHash.crear(hash),
            nombre: `Cajera ${username}`,
            esAdmin: false,
          }),
        ),
      );
    }

    const entrar = (xForwardedFor: string, username: string, password: string) =>
      request(servidor())
        .post('/auth/login')
        .set('X-Tenant', entorno.tenantId)
        .set('X-Forwarded-For', xForwardedFor)
        .send({ username, password });

    it('cinco claves malas desde una persona la bloquean a ella, y no a la cajera que entra por el mismo borde', async () => {
      await crearCajera('cajera-del-borde');
      for (let i = 0; i < 5; i += 1) {
        expect((await entrar(`203.0.113.50, ${BORDE}`, 'cajera-del-borde', `adivinanza-${i}`)).status).toBe(401);
      }

      expect((await entrar(`203.0.113.50, ${BORDE}`, 'cajera-del-borde', CLAVE)).status).toBe(429);
      expect((await entrar(`198.51.100.60, ${BORDE}`, 'cajera-del-borde', CLAVE)).status).toBe(200);
    });

    it('una IP inventada delante de las de Railway no le da un lugar nuevo a quien ya está bloqueado', async () => {
      await crearCajera('cajera-disfrazada');
      for (let i = 0; i < 5; i += 1) {
        await entrar(`203.0.113.51, ${BORDE}`, 'cajera-disfrazada', `adivinanza-${i}`);
      }

      const disfrazado = await entrar(`10.9.8.7, 203.0.113.51, ${BORDE}`, 'cajera-disfrazada', CLAVE);
      expect(disfrazado.status).toBe(429);
    });

    it('veinte claves malas desde cuatro personas NO dejan afuera a la dueña de la cuenta desde la suya (#142)', async () => {
      // Hasta el 29-11-2026 esto bloqueaba la cuenta para todos: un extraño
      // dejaba afuera al dueño desde cualquier lado.
      await crearCajera('cajera-de-todos');
      for (const persona of ['203.0.113.61', '203.0.113.62', '203.0.113.63', '203.0.113.64']) {
        for (let i = 0; i < 5; i += 1) {
          expect((await entrar(`${persona}, ${BORDE}`, 'cajera-de-todos', `adivinanza-${i}`)).status).toBe(401);
        }
      }

      expect((await entrar(`198.51.100.65, ${BORDE}`, 'cajera-de-todos', CLAVE)).status).toBe(200);
      // Los cuatro que probaban sí siguen afuera.
      expect((await entrar(`203.0.113.61, ${BORDE}`, 'cajera-de-todos', CLAVE)).status).toBe(429);
    });
  });

  /**
   * Lo que devuelve la API son datos del negocio y de sus clientes. En el
   * computador compartido del local, una copia en la caché del navegador sigue
   * ahí después de cerrar la sesión.
   */
  describe('las respuestas no se guardan en caché', () => {
    it('una respuesta con sesión trae Cache-Control: no-store', async () => {
      await limpiarTablas(app);
      await sembrarConfiguracionDePruebas(app.get(DataSource));

      const respuesta = await entorno.http.get('/configuracion');

      expect(respuesta.status).toBe(200);
      expect(respuesta.headers['cache-control']).toBe('no-store');
    });

    it('un error, también', async () => {
      const respuesta = await entorno.http.get(`/clientes/${UUID_QUE_NO_EXISTE}`);

      expect(respuesta.status).toBe(404);
      expect(respuesta.headers['cache-control']).toBe('no-store');
    });

    it('y la boleta pública, que es la compra de una persona', async () => {
      const respuesta = await desde('203.0.113.99').get(`/publico/boletas/${UUID_QUE_NO_EXISTE}`);

      expect(respuesta.headers['cache-control']).toBe('no-store');
    });
  });
});
