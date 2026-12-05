import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Controller, Get, INestApplication, Module, UseGuards } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { confiarEnElProxy, SALTOS_DE_PROXY } from './main-config';

/**
 * O2-RF12 · LOS TOPES POR MINUTO CUENTAN POR PERSONA, NO POR EL PROXY.
 *
 * Se arma una app mínima con el mismo `ThrottlerGuard` que protege el ingreso
 * y se le pega "desde" dos personas distintas detrás del proxy, con los
 * encabezados EXACTAMENTE como los entrega Railway (medido el 03-10-2026, ver
 * `SALTOS_DE_PROXY`): la IP de la persona y, a su derecha, la del borde por
 * donde entró, que es la misma para todos los que entran por Santiago.
 */
const BORDE_GRU1 = '46.151.194.130';
const comoLlegaDeRailway = (persona: string) => `${persona}, ${BORDE_GRU1}`;
@Controller('prueba')
class ControladorConTope {
  @Get('ip')
  ip(): string {
    return 'ok';
  }

  @Get('login')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 1, ttl: 60_000 } })
  login(): string {
    return 'ok';
  }
}

@Module({ imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1 }])], controllers: [ControladorConTope] })
class ModuloConTope {}

describe('main · confiar en el proxy de Railway', () => {
  async function app(confiar: boolean): Promise<INestApplication> {
    const modulo = await Test.createTestingModule({ imports: [ModuloConTope] }).compile();
    const nest = modulo.createNestApplication<NestExpressApplication>();
    if (confiar) confiarEnElProxy(nest);
    nest.use('/prueba/quien', (req: { ip?: string }, res: { json(cuerpo: unknown): void }) => res.json({ ip: req.ip }));
    await nest.init();
    return nest;
  }

  it('dos personas detrás del proxy tienen cada una su tope', async () => {
    const nest = await app(true);
    const servidor = nest.getHttpServer() as Parameters<typeof request>[0];

    const primera = await request(servidor).get('/prueba/login').set('X-Forwarded-For', comoLlegaDeRailway('203.0.113.7'));
    const segundaDeLaMisma = await request(servidor)
      .get('/prueba/login')
      .set('X-Forwarded-For', comoLlegaDeRailway('203.0.113.7'));
    // Otra persona que entra por el MISMO borde: con un salto de confianza
    // compartía el tope con la primera, porque Express tomaba la IP del borde.
    const deOtraPersona = await request(servidor)
      .get('/prueba/login')
      .set('X-Forwarded-For', comoLlegaDeRailway('198.51.100.23'));
    await nest.close();

    expect(primera.status).toBe(200);
    expect(segundaDeLaMisma.status).toBe(429);
    expect(deOtraPersona.status).toBe(200);
  });

  it('sin confiar en el proxy, todos comparten el tope (el problema que se arregla)', async () => {
    const nest = await app(false);
    const servidor = nest.getHttpServer() as Parameters<typeof request>[0];

    await request(servidor).get('/prueba/login').set('X-Forwarded-For', comoLlegaDeRailway('203.0.113.7'));
    const deOtraPersona = await request(servidor)
      .get('/prueba/login')
      .set('X-Forwarded-For', comoLlegaDeRailway('198.51.100.23'));
    await nest.close();

    expect(deOtraPersona.status).toBe(429);
  });

  it('la IP es la de la persona, no la del borde de Railway', async () => {
    const nest = await app(true);

    const respuesta = await request(nest.getHttpServer() as Parameters<typeof request>[0])
      .get('/prueba/quien')
      .set('X-Forwarded-For', comoLlegaDeRailway('190.5.33.172'));
    await nest.close();

    expect(respuesta.body).toEqual({ ip: '190.5.33.172' });
    expect(SALTOS_DE_PROXY).toBe(2);
  });

  it('un X-Forwarded-For inventado no cambia la IP: manda la que agregó Railway', async () => {
    // Railway borra el del cliente (medido), pero aunque lo dejara pasar
    // quedaría a la izquierda de las dos suyas, y no se mira.
    const nest = await app(true);

    const respuesta = await request(nest.getHttpServer() as Parameters<typeof request>[0])
      .get('/prueba/quien')
      .set('X-Forwarded-For', `1.2.3.4, ${comoLlegaDeRailway('203.0.113.7')}`);
    await nest.close();

    expect(respuesta.body).toEqual({ ip: '203.0.113.7' });
  });

  it('main.ts lo llama al arrancar', () => {
    const main = readFileSync(join(__dirname, 'main.ts'), 'utf8');
    expect(main).toMatch(/confiarEnElProxy\(app\)/);
  });
});
