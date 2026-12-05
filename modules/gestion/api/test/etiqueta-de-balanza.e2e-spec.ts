/**
 * La etiqueta de la balanza: qué trae adentro (peso o precio) y con cuántos
 * dígitos fijos empieza (2, como sale de fábrica la mayoría, o 1).
 *
 * La lectura de la etiqueta vive en el mostrador; acá se prueba que el negocio
 * guarde las dos cosas y que el front viejo, que solo manda el formato, no le
 * pise al dueño la forma que eligió probando una etiqueta.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  conClaveDeAdminE2E,
  sembrarConfiguracionDePruebas,
} from './utils/app-de-pruebas';

describe('Etiqueta de la balanza — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await conClaveDeAdminE2E(app);
    // Sin la columna en el INSERT: el negocio que ya existía toma el valor por defecto.
    await sembrarConfiguracionDePruebas(app.get(DataSource));
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  it('nace sin balanza, y lista para la forma de fábrica', async () => {
    const configuracion = await http.get('/configuracion');

    expect(configuracion.status).toBe(200);
    expect(configuracion.body.formatoBalanza).toBeNull();
    expect(configuracion.body.prefijoBalanza).toBe(2);
  });

  it('guarda qué trae la etiqueta y cómo empieza', async () => {
    const guardado = await http.patch('/configuracion/balanza').send({ formato: 'precio', prefijo: 1 });
    expect(guardado.status).toBe(200);

    const configuracion = await http.get('/configuracion');
    expect(configuracion.body.formatoBalanza).toBe('precio');
    expect(configuracion.body.prefijoBalanza).toBe(1);
  });

  it('el front viejo manda solo el formato, y la forma elegida se queda', async () => {
    await http.patch('/configuracion/balanza').send({ formato: 'precio', prefijo: 1 });

    const viejo = await http.patch('/configuracion/balanza').send({ formato: 'peso' });
    expect(viejo.status).toBe(200);

    const configuracion = await http.get('/configuracion');
    expect(configuracion.body.formatoBalanza).toBe('peso');
    expect(configuracion.body.prefijoBalanza).toBe(1);
  });

  it('una forma que no existe se rechaza', async () => {
    const malo = await http.patch('/configuracion/balanza').send({ formato: 'peso', prefijo: 3 });

    expect(malo.status).toBe(400);
  });
});
