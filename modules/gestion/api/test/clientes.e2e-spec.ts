/**
 * Suite de integración HTTP del módulo `clientes` (soporte): alta, listado,
 * detalle, RUT, renombrar, contacto, datos fiscales y activación/desactivación.
 * Ver `src/modules/soporte/clientes/infrastructure/http/cliente.controller.ts`
 * para las rutas y DTOs exactos que ejercitan estos tests.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppDePruebas, ClienteDePruebas, cerrarApp, crearAppDePruebas, firmarTokenDePruebas, limpiarTablas, tokenDeAdminDe } from './utils/app-de-pruebas';

describe('Clientes (cartera del tenant) — E2E HTTP', () => {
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
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Registra un cliente vía la API y devuelve su id: precondición del resto de los tests. */
  async function registrarCliente(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const respuesta = await http.post('/clientes').send({
      nombre: 'Comercial Los Andes SpA',
      ...overrides,
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  describe('POST /clientes', () => {
    // POST /clientes — registra un cliente en la cartera del tenant y devuelve su id.
    it('registra un cliente y devuelve el id', async () => {
      const respuesta = await http.post('/clientes').send({ nombre: 'Comercial Los Andes SpA' });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toEqual({ id: expect.any(String) });
    });

    // POST /clientes — nombre vacío es rechazado por el ValidationPipe (MinLength(1)).
    it('rechaza un nombre vacío con 400', async () => {
      const respuesta = await http.post('/clientes').send({ nombre: '' });

      expect(respuesta.status).toBe(400);
    });
  });

  describe('GET /clientes — listado de la cartera', () => {
    // GET /clientes — lista todos los clientes del tenant.
    it('lista los clientes registrados', async () => {
      const id = await registrarCliente({ nombre: 'Comercial Los Andes SpA', rut: '76.123.456-0' });

      const respuesta = await http.get('/clientes');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toHaveLength(1);
      expect(respuesta.body[0]).toMatchObject({
        id,
        nombre: 'Comercial Los Andes SpA',
        rut: '76123456-0',
        esConsumidorFinal: false,
        activo: true,
      });
    });

    // GET /clientes?activos=true — filtra los clientes desactivados.
    it('con ?activos=true excluye a los clientes desactivados', async () => {
      const activo = await registrarCliente({ nombre: 'Comercial Los Andes SpA' });
      const desactivado = await registrarCliente({ nombre: 'Almacén Cerrado' });
      await http.delete(`/clientes/${desactivado}`);

      const respuesta = await http.get('/clientes').query({ activos: 'true' });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([expect.objectContaining({ id: activo, activo: true })]);
    });
  });

  describe('GET /clientes/:id — detalle', () => {
    // GET /clientes/:id — devuelve el resumen del cliente.
    it('consulta un cliente por id', async () => {
      const id = await registrarCliente({ nombre: 'Comercial Los Andes SpA', rut: '76.123.456-0' });

      const respuesta = await http.get(`/clientes/${id}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({
        id,
        nombre: 'Comercial Los Andes SpA',
        rut: '76123456-0',
        esConsumidorFinal: false,
        activo: true,
      });
    });

    // GET /clientes/:id — id inexistente responde 404 (ClienteNoEncontradoException).
    it('responde 404 si el cliente no existe', async () => {
      const respuesta = await http.get('/clientes/00000000-0000-4000-8000-000000000099');

      expect(respuesta.status).toBe(404);
      expect(respuesta.body.code).toBe('CLIENTE_NO_ENCONTRADO');
    });
  });

  describe('GET /clientes/contraparte — consultar por RUT', () => {
    // GET /clientes/contraparte?rut=... — resuelve la contraparte por RUT; expone el shape {id, nombre, esConsumidorFinal}.
    it('resuelve un cliente registrado con RUT', async () => {
      const id = await registrarCliente({ nombre: 'Comercial Los Andes SpA', rut: '76.123.456-0' });

      const respuesta = await http.get('/clientes/contraparte').query({ rut: '76.123.456-0' });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual({ id, nombre: 'Comercial Los Andes SpA', esConsumidorFinal: false });
    });

    // GET /clientes/contraparte (sin rut) — cae al Consumidor Final, sembrado antes vía POST /clientes/consumidor-final.
    it('sin rut cae al Consumidor Final si ya fue sembrado', async () => {
      const sembrado = await http.post('/clientes/consumidor-final');
      expect(sembrado.status).toBe(201);

      const respuesta = await http.get('/clientes/contraparte');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({ nombre: 'Consumidor Final', esConsumidorFinal: true });
    });
  });

  describe('PATCH /clientes/:id/rut', () => {
    // PATCH /clientes/:id/rut — asigna un RUT válido a un cliente sin RUT.
    it('asigna un RUT válido', async () => {
      const id = await registrarCliente();

      const respuesta = await http.patch(`/clientes/${id}/rut`).send({ rut: '76.123.456-0' });

      expect(respuesta.status).toBe(200);
      const resuelto = await http.get('/clientes/contraparte').query({ rut: '76.123.456-0' });
      expect(resuelto.body.id).toBe(id);
    });

    // PATCH /clientes/:id/rut — un RUT con dígito verificador incorrecto es inválido a nivel de
    // dominio (Rut.crear -> RutInvalidoException); el ErrorDeNegocioFilter lo traduce a un 4xx
    // (409, código RUT_INVALIDO — no matchea el patrón "NO_ENCONTRADO" del filtro).
    it('rechaza un RUT con dígito verificador inválido con un 4xx', async () => {
      const id = await registrarCliente();

      const respuesta = await http.patch(`/clientes/${id}/rut`).send({ rut: '76.123.456-9' });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('RUT_INVALIDO');
    });

    // PATCH /clientes/:id/rut — id inexistente responde 404 (ClienteNoEncontradoException).
    it('responde 404 si el cliente no existe', async () => {
      const respuesta = await http.patch('/clientes/00000000-0000-4000-8000-000000000099/rut').send({ rut: '76.123.456-0' });

      expect(respuesta.status).toBe(404);
    });
  });

  describe('PATCH /clientes/:id/nombre', () => {
    // PATCH /clientes/:id/nombre — renombra un cliente.
    it('renombra un cliente', async () => {
      const id = await registrarCliente({ nombre: 'Comercial Los Andes SpA' });

      const respuesta = await http.patch(`/clientes/${id}/nombre`).send({ nuevoNombre: 'Comercial Los Andes Limitada' });

      expect(respuesta.status).toBe(200);
    });
  });

  describe('PATCH /clientes/:id/contacto', () => {
    // PATCH /clientes/:id/contacto — edita los datos de contacto de un cliente.
    it('edita los datos de contacto', async () => {
      const id = await registrarCliente();

      const respuesta = await http.patch(`/clientes/${id}/contacto`).send({
        contacto: { direccion: 'Av. Providencia 1234', telefono: '+56 9 1234 5678', email: 'contacto@empresa.cl' },
      });

      expect(respuesta.status).toBe(200);
    });

    // PATCH /clientes/:id/contacto — usa null para vaciar los datos de contacto (permitido por el DTO).
    it('acepta contacto null para vaciar los datos', async () => {
      const id = await registrarCliente();
      await http.patch(`/clientes/${id}/contacto`).send({ contacto: { direccion: 'Av. Providencia 1234' } });

      const respuesta = await http.patch(`/clientes/${id}/contacto`).send({ contacto: null });

      expect(respuesta.status).toBe(200);
    });
  });

  describe('datos fiscales', () => {
    // PATCH /clientes/:id/datos-fiscales + GET /clientes/:id/datos-fiscales — actualiza y luego
    // consulta los datos fiscales de un cliente con RUT (RN-10: apto para factura).
    it('actualiza y consulta los datos fiscales completos de un cliente', async () => {
      const id = await registrarCliente({ rut: '76.123.456-0' });

      const actualizado = await http.patch(`/clientes/${id}/datos-fiscales`).send({
        razonSocial: 'Comercializadora Ltda',
        giro: 'Venta al por mayor',
        direccion: 'Av. Las Condes 1234',
        comuna: 'Las Condes',
        ciudad: 'Santiago',
      });
      expect(actualizado.status).toBe(200);

      const respuesta = await http.get(`/clientes/${id}/datos-fiscales`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual({
        rut: '76123456-0',
        razonSocial: 'Comercializadora Ltda',
        giro: 'Venta al por mayor',
        direccion: 'Av. Las Condes 1234',
        comuna: 'Las Condes',
        ciudad: 'Santiago',
      });
    });

    // GET /clientes/:id/datos-fiscales — un cliente SIN RUT/datos completos no es "apto para
    // factura" (RN-10): ConsultarDatosFiscalesClienteUseCase lanza DatosTributariosIncompletosException.
    // Antes del fix de esta suite (ver datos-tributarios-incompletos.exception.ts) esa excepción
    // extendía `Error` a secas y el ErrorDeNegocioFilter la dejaba caer al catch-all de 500; ahora
    // extiende ErrorDeClientes y el filtro la traduce a un 4xx (409, código
    // DATOS_TRIBUTARIOS_INCOMPLETOS).
    it('responde 4xx (no 500) si el cliente no tiene datos tributarios completos', async () => {
      const id = await registrarCliente(); // sin rut/razonSocial completos

      const respuesta = await http.get(`/clientes/${id}/datos-fiscales`);

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('DATOS_TRIBUTARIOS_INCOMPLETOS');
    });

    // GET /clientes/:id/datos-fiscales — id inexistente: el caso de uso devuelve `null` (200 sin
    // cuerpo), no un 404 — el controller no distingue "no existe" de "existe pero sin datos".
    it('responde 200 sin cuerpo si el cliente no existe', async () => {
      const respuesta = await http.get('/clientes/00000000-0000-4000-8000-000000000099/datos-fiscales');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual({});
    });
  });

  describe('PATCH /clientes/:id — corregir la ficha completa', () => {
    /**
     * Un cliente con la ficha llena, que es donde duele perder datos. Los datos
     * de factura se completan aparte porque `POST /clientes` solo recibe nombre,
     * RUT, contacto y notas.
     */
    async function clienteCompleto(): Promise<string> {
      const id = await registrarCliente({
        rut: '76.123.456-0',
        contacto: { direccion: 'Bodega Los Aromos 55', telefono: '912345678', email: 'pagos@andes.cl' },
      });
      await http.patch(`/clientes/${id}/datos-fiscales`).send({
        razonSocial: 'Comercializadora Ltda',
        giro: 'Venta al por mayor',
        direccion: 'Av. Las Condes 1234',
        comuna: 'Las Condes',
        ciudad: 'Santiago',
      });
      return id;
    }

    // El bug de fondo: corregir un campo borraba el resto.
    it('corregir el giro no borra el resto de los datos de la factura', async () => {
      const id = await clienteCompleto();

      const respuesta = await http.patch(`/clientes/${id}`).send({ giro: 'Venta al por menor' });

      expect(respuesta.status).toBe(200);
      const c = (await http.get(`/clientes/${id}`)).body;
      expect(c.giro).toBe('Venta al por menor');
      expect(c.razonSocial).toBe('Comercializadora Ltda');
      expect(c.direccionFiscal).toBe('Av. Las Condes 1234');
      expect(c.comuna).toBe('Las Condes');
      expect(c.ciudad).toBe('Santiago');
    });

    it('corregir el teléfono no borra el correo ni la dirección de entrega', async () => {
      const id = await clienteCompleto();

      await http.patch(`/clientes/${id}`).send({ contacto: { telefono: '987654321' } });

      const c = (await http.get(`/clientes/${id}`)).body;
      expect(c.telefono).toBe('987654321');
      expect(c.email).toBe('pagos@andes.cl');
      expect(c.direccion).toBe('Bodega Los Aromos 55');
    });

    it('null borra el dato a propósito', async () => {
      const id = await clienteCompleto();

      await http.patch(`/clientes/${id}`).send({ contacto: { email: null }, giro: null });

      const c = (await http.get(`/clientes/${id}`)).body;
      expect(c.email).toBeNull();
      expect(c.telefono).toBe('912345678');
      expect(c.giro).toBeNull();
    });

    it('reenviar el mismo RUT no choca contra sí mismo', async () => {
      const id = await clienteCompleto();

      const respuesta = await http.patch(`/clientes/${id}`).send({ rut: '76.123.456-0', giro: 'Otro' });

      expect(respuesta.status).toBe(200);
    });

    it('no deja ponerle a un cliente el RUT de otro', async () => {
      await registrarCliente({ nombre: 'Otra empresa', rut: '76.123.456-0' });
      const id = await registrarCliente({ nombre: 'Comercial Sur' });

      const respuesta = await http.patch(`/clientes/${id}`).send({ rut: '76.123.456-0' });

      expect(respuesta.status).toBe(409);
    });

    it('404 si el cliente no existe', async () => {
      const respuesta = await http
        .patch('/clientes/00000000-0000-4000-8000-000000000099')
        .send({ nombre: 'X' });

      expect(respuesta.status).toBe(404);
    });
  });

  describe('GET /clientes — la ficha completa viaja en el listado', () => {
    // Sin esto el formulario de edición abría vacío y al guardar borraba todo.
    it('el listado trae contacto y datos de factura', async () => {
      const id = await registrarCliente({
        rut: '76.123.456-0',
        contacto: { telefono: '912345678', email: 'pagos@andes.cl' },
      });
      await http.patch(`/clientes/${id}`).send({ giro: 'Venta al por mayor', comuna: 'Las Condes' });

      const respuesta = await http.get('/clientes');

      const c = respuesta.body.find((x: { rut: string | null }) => x.rut === '76123456-0');
      expect(c).toMatchObject({
        telefono: '912345678',
        email: 'pagos@andes.cl',
        giro: 'Venta al por mayor',
        comuna: 'Las Condes',
      });
    });
  });

  describe('desactivar/reactivar', () => {
    // DELETE /clientes/:id — desactiva un cliente (soft delete, RN-04/RN-05).
    it('desactiva un cliente', async () => {
      const id = await registrarCliente();

      const respuesta = await http.delete(`/clientes/${id}`);

      expect(respuesta.status).toBe(200);
    });

    // POST /clientes/:id/reactivar — reactiva un cliente previamente desactivado.
    it('reactiva un cliente desactivado', async () => {
      const id = await registrarCliente();
      await http.delete(`/clientes/${id}`);

      const respuesta = await http.post(`/clientes/${id}/reactivar`);

      expect(respuesta.status).toBe(201);
    });

    // DELETE /clientes/:id — el Consumidor Final es intocable: no se puede desactivar (RN-04).
    // ConsumidorFinalIntocableException ya extiende ErrorDeClientes, así que el filtro responde 409.
    it('rechaza desactivar al Consumidor Final con un 4xx', async () => {
      const sembrado = await http.post('/clientes/consumidor-final');
      const consumidorFinalId = sembrado.body.id;

      const respuesta = await http.delete(`/clientes/${consumidorFinalId}`);

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('CONSUMIDOR_FINAL_INTOCABLE');
    });
  });

  /**
   * Sin el Consumidor Final, una empresa recién creada NO PUEDE VENDER: el POS
   * le asigna toda venta de mostrador y, al no existir, cae al primer cliente de
   * la lista — que está vacía. El cobro falla con "necesitas un cliente con RUT"
   * aunque sea una boleta, y en cuanto cargan su primer cliente todas las
   * boletas se le anotan a esa persona.
   */
  describe('Consumidor Final al crear la empresa', () => {
    it('una empresa recién creada ya tiene su Consumidor Final', async () => {
      const tenant = await http.post('/tenants').send({
        nombre: 'Botillería Nueva',
        subdominio: `nueva${Math.random().toString(36).slice(2, 8)}`,
        rubro: 'botilleria',
      });
      expect(tenant.status).toBe(201);

      const clientes = await request(app.getHttpServer())
        .get('/clientes')
        .set('X-Tenant', tenant.body.id)
        .set('Authorization', `Bearer ${await tokenDeAdminDe(app, tenant.body.id)}`);

      expect(clientes.status).toBe(200);
      expect(clientes.body).toEqual([
        expect.objectContaining({ esConsumidorFinal: true, activo: true }),
      ]);
    });

    it('no lo duplica si el evento se reentrega', async () => {
      const tenant = await http.post('/tenants').send({
        nombre: 'Botillería Nueva',
        subdominio: `nueva${Math.random().toString(36).slice(2, 8)}`,
        rubro: 'botilleria',
      });
      const cabeceras = {
        'X-Tenant': tenant.body.id,
        Authorization: `Bearer ${await tokenDeAdminDe(app, tenant.body.id)}`,
      };

      // El endpoint es el mismo camino que usa el handler: es idempotente.
      const segunda = await request(app.getHttpServer())
        .post('/clientes/consumidor-final')
        .set(cabeceras);
      expect(segunda.status).toBe(201);
      expect(segunda.body.creado).toBe(false);

      const clientes = await request(app.getHttpServer()).get('/clientes').set(cabeceras);
      expect(clientes.body.filter((c: { esConsumidorFinal: boolean }) => c.esConsumidorFinal)).toHaveLength(1);
    });
  });


  /**
   * La importación de la cartera: la otra mitad del gancho de migración.
   *
   * Lo que se protege: que se reconozca por RUT, que una fila mala no voltee el
   * archivo, y que actualizar NO borre los datos fiscales que se cargaron a
   * mano para poder facturar.
   */
  describe('POST /clientes/importar', () => {
    async function importar(filas: unknown[]) {
      const respuesta = await http.post('/clientes/importar').send({ filas });
      expect(respuesta.status).toBe(201);
      return respuesta.body;
    }

    it('carga la cartera completa de una', async () => {
      const resumen = await importar([
        { nombre: 'Comercial Los Andes SpA', rut: '76.123.456-0', email: 'pagos@andes.cl' },
        { nombre: 'Almacén Doña Rosa', telefono: '+56 9 1234 5678' },
      ]);

      expect(resumen.creados).toBe(2);
      expect(resumen.errores).toBe(0);
      const cartera = await http.get('/clientes');
      expect(cartera.body).toHaveLength(2);
    });

    it('un RUT inválido no voltea el archivo: se reporta y sigue', async () => {
      const resumen = await importar([
        { nombre: 'Comercial Los Andes SpA', rut: '76.123.456-0' },
        // DV inventado: el de 76.123.456 es 0, no 5.
        { nombre: 'RUT malo', rut: '76.123.456-5' },
        { nombre: 'Almacén Doña Rosa' },
      ]);

      expect(resumen.creados).toBe(2);
      expect(resumen.errores).toBe(1);
      expect(resumen.filas.find((f: { fila: number }) => f.fila === 2).resultado).toBe('error');
    });

    it('reconoce al cliente por su RUT aunque cambie el nombre', async () => {
      // El RUT es el identificador de verdad de quien factura.
      await importar([{ nombre: 'Los Andes', rut: '76.123.456-0' }]);

      const segunda = await importar([
        { nombre: 'Comercial Los Andes SpA', rut: '76123456-0', telefono: '229876543' },
      ]);

      expect(segunda.actualizados).toBe(1);
      const cartera = await http.get('/clientes');
      expect(cartera.body).toHaveLength(1);
    });

    it('subir el mismo archivo dos veces no duplica nada', async () => {
      const filas = [{ nombre: 'Almacén Doña Rosa', telefono: '229876543' }];
      await importar(filas);

      const segunda = await importar(filas);

      expect(segunda.creados).toBe(0);
      expect(segunda.actualizados).toBe(1);
    });

    it('actualizar NO borra los datos fiscales cargados a mano', async () => {
      // Son los que el comerciante completó para poder facturarle; un Excel de
      // contactos los borraría de un saque.
      const registrado = await http
        .post('/clientes')
        .send({ nombre: 'Comercial Los Andes SpA', rut: '76.123.456-0' });
      await http.patch(`/clientes/${registrado.body.id}/datos-fiscales`).send({
        razonSocial: 'Comercial Los Andes SpA',
        giro: 'Venta al por mayor',
        direccion: 'Av. Las Condes 1234',
        comuna: 'Las Condes',
        ciudad: 'Santiago',
      });

      await importar([{ nombre: 'Comercial Los Andes SpA', rut: '76.123.456-0', telefono: '229876543' }]);

      const fiscales = await http.get(`/clientes/${registrado.body.id}/datos-fiscales`);
      expect(fiscales.body.giro).toBe('Venta al por mayor');
      expect(fiscales.body.comuna).toBe('Las Condes');
    });
  });

});
