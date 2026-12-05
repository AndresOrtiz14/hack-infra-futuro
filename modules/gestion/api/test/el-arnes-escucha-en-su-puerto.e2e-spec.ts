/**
 * LA API DE PRUEBAS ESCUCHA EN UN PUERTO PROPIO, Y LAS PETICIONES NO SE DESVÍAN.
 *
 * Si la API no está escuchando, supertest abre un puerto al azar para cada
 * petición, en todas las direcciones, le habla por `127.0.0.1` y lo cierra al
 * recibir la respuesta. Cuando el número que le toca ya lo tiene otro programa
 * en 127.0.0.1 (otra sesión, un servidor de desarrollo, el navegador), la
 * conexión le llega a ese programa y la prueba recibe su respuesta: un 404 en
 * una ruta que existe, o un cuerpo que no es lo que esperaba. Falla una prueba
 * cualquiera, de un archivo que nadie tocó, y al repetirla pasa.
 *
 * Lo que impide eso es que `crearAppDePruebas` deje la API escuchando de
 * antemano en 127.0.0.1. Acá se cuida que siga siendo así: sin esa línea no hay
 * nada escuchando antes de la primera petición, y estas pruebas fallan.
 */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { AppDePruebas, cerrarApp, crearAppDePruebas } from './utils/app-de-pruebas';

describe('El arnés de recorridos: un puerto propio en 127.0.0.1', () => {
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
  });

  afterAll(async () => {
    await cerrarApp(entorno.app);
  });

  const servidor = () => entorno.app.getHttpServer() as Server;
  const direccion = () => servidor().address() as AddressInfo | null;

  it('ya escucha en 127.0.0.1 antes de la primera petición', () => {
    const donde = direccion();

    expect(donde).not.toBeNull();
    expect(donde?.address).toBe('127.0.0.1');
    expect(donde?.port).toBeGreaterThan(0);
  });

  it('las peticiones reusan ese puerto: ni el cliente del arnés ni supertest a mano abren otro', async () => {
    const puerto = direccion()?.port;

    // El cliente del arnés, con sesión.
    const conSesion = await entorno.http.get('/productos');
    expect(conSesion.status).toBe(200);
    expect(direccion()?.port).toBe(puerto);

    // Supertest armado a mano sobre el mismo servidor, como hacen las suites de
    // permisos. Sin sesión responde 401, y lo responde ESTA API.
    const sinSesion = await request(servidor()).get('/productos');
    expect(sinSesion.status).toBe(401);
    expect(direccion()?.port).toBe(puerto);

    // Y sigue escuchando: supertest no lo cerró al terminar.
    expect(servidor().listening).toBe(true);
  });
});
