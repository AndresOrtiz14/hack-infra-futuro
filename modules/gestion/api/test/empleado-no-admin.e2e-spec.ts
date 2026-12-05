/**
 * LO QUE EL DUEÑO LE DIO AL EMPLEADO TIENE QUE FUNCIONAR ENTERO.
 *
 * Un permiso a medias es peor que no darlo: la pantalla abre, la persona la usa
 * todo el día y el que se entera del problema es el dueño, a fin de mes. Los
 * tres casos de acá son los del mostrador de don Claudio, donde el que atiende
 * tiene Ventas (o Gastos) y no tiene Caja:
 *
 *  - el cajero no podía saber si la caja estaba abierta, así que el POS le
 *    avisaba que estaba cerrada todo el día, abierta o no;
 *  - el cajero no podía anotar las monedas del redondeo, así que el cajón
 *    cerraba descuadrado y el POS se comía el error en silencio;
 *  - el que tiene Gastos no podía ver de qué cuenta sale la plata, así que no
 *    podía anotar ni un gasto;
 *  - y el que fiaba desde el mostrador sin el permiso de Fiado no tiene que
 *    perder el fiado el día que el POS deja de ofrecérselo a quien no lo tiene.
 *
 * Lo que se prueba es el TOKEN CONTRA LA API, que es el único permiso de
 * verdad: esconder el botón es comodidad, no seguridad.
 */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  CLAVE_DE_ADMIN_E2E,
  conClaveDeAdminE2E,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA } from './utils/variables-de-entorno';
import { diaChileno } from '../src/shared/domain/dia-chileno';
import { ElQueYaFiabaSigueFiando1785660000000 } from '../src/shared/infrastructure/nest/migrations/1785660000000-ElQueYaFiabaSigueFiando';

describe('El empleado que no es admin — E2E HTTP', () => {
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
    await sembrarConfiguracionDePruebas(app.get(DataSource));
    await conClaveDeAdminE2E(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /**
   * Un usuario REAL con esos módulos y nada más (los permisos se leen de la
   * base, así que un token firmado a mano con permisos inventados no prueba
   * nada).
   */
  async function como(modulos: string[]) {
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos });
    const servidor = app.getHttpServer() as Parameters<typeof request>[0];
    const con = (r: request.Test) =>
      r
        .set('X-Tenant', entorno.tenantId)
        .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
        .set('Authorization', `Bearer ${token}`);
    // El id va adentro del token: sirve para mirar después qué quedó en la base.
    const { usuarioId } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { usuarioId: string };
    return {
      usuarioId,
      get: (url: string) => con(request(servidor).get(url)),
      post: (url: string, body: Record<string, unknown>) => con(request(servidor).post(url)).send(body),
      patch: (url: string, body: Record<string, unknown>) => con(request(servidor).patch(url)).send(body),
      put: (url: string, body: Record<string, unknown>) => con(request(servidor).put(url)).send(body),
    };
  }

  /** Una cuenta que no es el cajón, como la del banco. */
  async function crearBanco(): Promise<string> {
    const respuesta = await http.post('/cuentas').send({ nombre: 'Banco', tipo: 'banco', saldoInicial: 800000 });
    expect(respuesta.status).toBe(201);
    return (respuesta.body as { id: string }).id;
  }

  /**
   * Una venta cobrada en efectivo hacia esa caja, como la deja el mostrador
   * justo antes de anotar su redondeo. El redondeo es de esa venta y de
   * ninguna otra (auditoría del 12-11).
   */
  async function ventaCobradaEnEfectivo(cuentaId: string): Promise<string> {
    const base = app.get(DataSource);
    const ventaId = randomUUID();
    const cobroId = randomUUID();
    await base.query(
      `INSERT INTO tesoreria_cobros (id, tenant_id, cliente_id, cuenta_destino_id, medio_pago, fecha, estado)
       VALUES ($1, $2, $3, $4, 'efectivo', now(), 'pagado')`,
      [cobroId, entorno.tenantId, randomUUID(), cuentaId],
    );
    await base.query(`INSERT INTO tesoreria_imputaciones_cobro (id, cobro_id, venta_id, monto) VALUES ($1, $2, $3, 1234)`, [
      randomUUID(),
      cobroId,
      ventaId,
    ]);
    return ventaId;
  }

  /** La caja del negocio, creada por el dueño como en la vida real. */
  async function crearCaja(): Promise<string> {
    const respuesta = await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja', saldoInicial: 50000 });
    expect(respuesta.status).toBe(201);
    return (respuesta.body as { id: string }).id;
  }

  describe('El cajero y la caja del local', () => {
    it('puede preguntar si la caja está abierta, que es lo que el POS avisa', async () => {
      const cajero = await como(['ventas']);

      const respuesta = await cajero.get('/cierre-caja/hay-turno');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual({ abierto: false, usaCaja: false });
    });

    it('y la respuesta dice la verdad cuando el dueño abrió la caja', async () => {
      const cuentaId = await crearCaja();
      expect((await http.post('/cierre-caja').send({ cuentaId })).status).toBe(201);

      const respuesta = await (await como(['ventas'])).get('/cierre-caja/hay-turno');

      expect(respuesta.body).toEqual({ abierto: true, usaCaja: true });
    });

    /**
     * Saber que hay turno no es ver el turno: con cuánta plata se abrió la caja
     * es un número de Caja, y el que no tiene Caja no lo ve.
     */
    it('pero no se entera de con cuánto se abrió la caja', async () => {
      expect((await (await como(['ventas'])).get('/cierre-caja/abierta')).status).toBe(403);
    });
  });

  describe('Las monedas del redondeo', () => {
    it('el cajero anota la diferencia del efectivo y el cajón queda explicado', async () => {
      const cuentaId = await crearCaja();
      const cajero = await como(['ventas']);

      const respuesta = await cajero.post(`/cuentas/${cuentaId}/redondeos`, {
        delta: -4,
        concepto: 'Redondeo en efectivo (Boleta 12)',
        referenciaId: `redondeo:${await ventaCobradaEnEfectivo(cuentaId)}`,
      });

      expect(respuesta.status).toBe(201);
      const cuenta = (await http.get(`/cuentas/${cuentaId}`)).body as { saldo: number };
      expect(cuenta.saldo).toBe(49996);
    });

    it('dos veces el mismo redondeo es un solo redondeo', async () => {
      const cuentaId = await crearCaja();
      const cajero = await como(['ventas']);
      const venta = await ventaCobradaEnEfectivo(cuentaId);
      const cuerpo = { delta: -4, concepto: 'Redondeo en efectivo (Boleta 12)', referenciaId: `redondeo:${venta}` };

      await cajero.post(`/cuentas/${cuentaId}/redondeos`, cuerpo);
      await cajero.post(`/cuentas/${cuentaId}/redondeos`, cuerpo);

      expect(((await http.get(`/cuentas/${cuentaId}`)).body as { saldo: number }).saldo).toBe(49996);
    });

    /**
     * Auditoría del 12-11: el tope de $5 valía por llamada, y con una
     * referencia inventada cada vez el cajero lo repetía cuantas veces
     * quisiera. Dos mil veces eran $10.000 menos esperados en el cajón.
     */
    it('sin una venta cobrada en efectivo detrás no se anota: no se puede sacar de a cinco pesos', async () => {
      const cuentaId = await crearCaja();
      const cajero = await como(['ventas']);

      for (const referenciaId of ['redondeo:venta-12', `redondeo:${randomUUID()}`, 'cualquier-cosa']) {
        const respuesta = await cajero.post(`/cuentas/${cuentaId}/redondeos`, {
          delta: -5,
          concepto: 'Redondeo en efectivo',
          referenciaId,
        });
        expect(respuesta.status).toBe(409);
        expect((respuesta.body as { code: string }).code).toBe('REDONDEO_SIN_VENTA_EN_EFECTIVO');
      }
      expect(((await http.get(`/cuentas/${cuentaId}`)).body as { saldo: number }).saldo).toBe(50000);
    });

    /**
     * EL TOPE ES EL PUNTO. Anotar monedas no es mover la caja: si el redondeo
     * fuera un movimiento cualquiera, el cajero tendría dónde escribir el
     * número que quisiera y nadie lo vería hasta el arqueo.
     */
    it('no sirve para meter plata: más de $5 se rechaza', async () => {
      const cuentaId = await crearCaja();
      const cajero = await como(['ventas']);

      const respuesta = await cajero.post(`/cuentas/${cuentaId}/redondeos`, {
        delta: 90000,
        concepto: 'Redondeo',
      });

      expect(respuesta.status).toBe(400);
      expect(((await http.get(`/cuentas/${cuentaId}`)).body as { saldo: number }).saldo).toBe(50000);
    });

    it('y el movimiento libre de la caja le sigue estando negado', async () => {
      const cuentaId = await crearCaja();
      const cajero = await como(['ventas']);

      const respuesta = await cajero.post(`/cuentas/${cuentaId}/movimientos`, {
        delta: 90000,
        concepto: 'Un ingreso cualquiera',
      });

      expect(respuesta.status).toBe(403);
    });

    /**
     * Con Caja, el movimiento libre movía plata del cajón sin motivo, sin turno
     * y con el medio que quisiera. Lo de la pantalla va por `:id/ajustes`.
     */
    it('con el módulo Caja tampoco: el movimiento libre es solo del administrador', async () => {
      const cuentaId = await crearCaja();
      const cajero = await como(['tesoreria']);

      const respuesta = await cajero.post(`/cuentas/${cuentaId}/movimientos`, {
        delta: -20000,
        concepto: 'Sacó plata',
        medioPago: 'debito',
      });

      expect(respuesta.status).toBe(403);
      expect(((await http.get(`/cuentas/${cuentaId}`)).body as { saldo: number }).saldo).toBe(50000);
    });

    /**
     * Auditoría del 12-11: con Caja, el cajero mandaba el efectivo a otra
     * cuenta, creaba una cuenta con saldo inventado o movía los topes del
     * cajón, sin clave y sin rastro.
     */
    it('con el módulo Caja no decide adónde va la plata: eso es del administrador y queda en la bitácora', async () => {
      const cuentaId = await crearCaja();
      const bancoId = await crearBanco();
      const cajero = await como(['tesoreria']);
      const destinos = { destinos: [{ medio: 'efectivo', cuentaId }, { medio: 'transferencia', cuentaId: bancoId }] };
      expect((await cajero.put('/cuentas/destino-por-medio', destinos)).status).toBe(403);
      expect((await cajero.post('/cuentas', { nombre: 'Mía', tipo: 'banco', saldoInicial: 1000000 })).status).toBe(403);
      expect((await cajero.patch(`/cuentas/${cuentaId}/topes`, { fondoFijo: 0 })).status).toBe(403);
      expect((await cajero.patch(`/cuentas/${cuentaId}/activar`, {})).status).toBe(403);

      // El administrador sí, y queda anotado.
      expect((await http.put('/cuentas/destino-por-medio').send(destinos)).status).toBe(200);
      const filas = await app
        .get(DataSource)
        .query<Array<{ que: string }>>(`SELECT que FROM identidad_auditoria WHERE que IN ('caja.destino-por-medio', 'caja.cuenta-creada') ORDER BY que`);
      expect(filas.map((f) => f.que)).toEqual(['caja.cuenta-creada', 'caja.cuenta-creada', 'caja.destino-por-medio']);
    });

    /**
     * El redondeo existe porque no hay monedas, y eso solo pasa en el cajón.
     * Sin este candado, el que solo tiene Ventas le anotaba cinco pesos a la
     * cuenta del banco.
     */
    it('solo va al cajón: a la cuenta del banco se rechaza', async () => {
      const bancoId = await crearBanco();
      const cajero = await como(['ventas']);

      const respuesta = await cajero.post(`/cuentas/${bancoId}/redondeos`, {
        delta: -4,
        concepto: 'Redondeo en efectivo (Boleta 12)',
        referenciaId: `redondeo:${await ventaCobradaEnEfectivo(await crearCaja())}`,
      });

      expect(respuesta.status).toBe(409);
      expect((respuesta.body as { code: string }).code).toBe('REDONDEO_FUERA_DEL_CAJON');
      expect(((await http.get(`/cuentas/${bancoId}`)).body as { saldo: number }).saldo).toBe(800000);
    });

    /**
     * Sin referencia, el mismo redondeo reintentado quedaba anotado dos veces.
     * El mostrador la manda siempre, así que pedirla no le cambia nada.
     */
    it('pide la referencia, que es lo que lo hace uno solo', async () => {
      const cuentaId = await crearCaja();
      const cajero = await como(['ventas']);

      const respuesta = await cajero.post(`/cuentas/${cuentaId}/redondeos`, {
        delta: -4,
        concepto: 'Redondeo en efectivo (Boleta 12)',
      });

      expect(respuesta.status).toBe(400);
      expect(((await http.get(`/cuentas/${cuentaId}`)).body as { saldo: number }).saldo).toBe(50000);
    });
  });

  describe('El que anota los gastos', () => {
    /**
     * El formulario de Gastos pregunta de qué cuenta sale la plata. Sin la
     * lista contestaba "Crea una cuenta en Caja antes de anotar gastos" aunque
     * la cuenta existiera, y el permiso de Gastos no alcanzaba para nada.
     */
    it('ve de qué cuenta sale la plata', async () => {
      await crearCaja();

      const respuesta = await (await como(['gastos'])).get('/cuentas');

      expect(respuesta.status).toBe(200);
      expect((respuesta.body as unknown[]).length).toBe(1);
    });

    /**
     * VER LA LISTA NO ES PODER ANOTAR EL GASTO. Lo que el dueño le dio es
     * "anota lo que sale", y eso son cuatro pedidos seguidos: la categoría, la
     * cuenta, el gasto, y que la plata salga del cajón de verdad. Probar solo
     * el primero dejaría pasar un permiso que se corta en el tercero, que es
     * exactamente la forma del problema que este arreglo cierra.
     */
    it('y anota el gasto de punta a punta: la plata sale del cajón', async () => {
      const cuentaId = await crearCaja();
      const deGastos = await como(['gastos']);

      const categoria = await deGastos.post('/categorias-gasto', { nombre: 'Luz' });
      expect(categoria.status).toBe(201);

      const gasto = await deGastos.post('/gastos', {
        categoriaId: (categoria.body as { id: string }).id,
        descripcion: 'Cuenta de la luz',
        monto: 12000,
        fecha: new Date().toISOString(),
        cuentaId,
        medioPago: 'efectivo',
      });
      expect(gasto.status).toBe(201);

      expect((await deGastos.get('/gastos')).body).toHaveLength(1);
      expect(((await http.get(`/cuentas/${cuentaId}`)).body as { saldo: number }).saldo).toBe(38000);
    });

    /**
     * NOMBRAR LA CUENTA NO ES MIRAR CUÁNTA PLATA HAY. La pantalla ya no le
     * mostraba el saldo, pero con el token en un curl lo veía igual.
     */
    it('pero la lista le llega sin la plata: ni saldo, ni fondo fijo, ni tope', async () => {
      await crearCaja();

      const cuentas = (await (await como(['gastos'])).get('/cuentas')).body as Array<Record<string, unknown>>;

      expect(cuentas[0]).toMatchObject({ nombre: 'Caja', tipo: 'caja', activa: true });
      expect(cuentas[0]).not.toHaveProperty('saldo');
      expect(cuentas[0]).not.toHaveProperty('fondoFijo');
      expect(cuentas[0]).not.toHaveProperty('topeDeEfectivo');
    });

    /**
     * El que tiene Ventas ve el banco con su saldo, pero no el del cajón: el
     * saldo de la caja es lo que debería haber, y el cajero cuenta a ciegas
     * (18-10-2026). Antes la ficha del Resumen se lo mostraba.
     */
    it('y el que tiene Ventas ve el saldo del banco, pero no el del cajón', async () => {
      await crearCaja();
      await crearBanco();

      const cuentas = (await (await como(['ventas', 'gastos'])).get('/cuentas')).body as Array<{ tipo: string; saldo: number | null }>;

      expect(cuentas.find((c) => c.tipo === 'caja')?.saldo).toBeNull();
      expect(cuentas.find((c) => c.tipo === 'banco')?.saldo).toBe(800000);
    });

    it('pero eso no le abre la caja', async () => {
      const cuentaId = await crearCaja();
      const deGastos = await como(['gastos']);

      expect((await deGastos.get('/cierre-caja')).status).toBe(403);
      expect((await deGastos.post(`/cuentas/${cuentaId}/redondeos`, { delta: -4, concepto: 'x' })).status).toBe(403);
    });
  });

  /**
   * LAS PROMOCIONES QUE EL SERVIDOR VA A PONER EN LA BOLETA.
   *
   * El servidor aplica las promos al emitir. Si el cajero no las ve, la pantalla
   * cobra el precio lleno, la boleta sale con descuento y el cobro no calza con
   * la venta. El cajero ve las vigentes, y nada más.
   */
  describe('El cajero y las promociones', () => {
    async function promo(activa: boolean): Promise<string> {
      const producto = await http.post('/productos').send({ nombre: 'Fideos 400 g', precio: 990, tasaIva: '19' });
      expect(producto.status).toBe(201);
      const respuesta = await http.post('/promociones').send({
        productoId: (producto.body as { id: string }).id,
        nombre: activa ? 'Llevando 3, $2.500' : 'La del 18',
        tipo: 'llevando',
        cantidad: 3,
        precio: 2500,
      });
      expect(respuesta.status).toBe(201);
      const id = (respuesta.body as { id: string }).id;
      if (!activa) expect((await http.patch(`/promociones/${id}/estado`).send({ activa: false })).status).toBe(200);
      return id;
    }

    it('ve las que corren hoy, que son las que va a llevar la boleta', async () => {
      const vigente = await promo(true);
      await promo(false);

      const respuesta = await (await como(['ventas'])).get('/promociones/vigentes');

      expect(respuesta.status).toBe(200);
      expect((respuesta.body as Array<{ id: string }>).map((p) => p.id)).toEqual([vigente]);
    });

    it('pero no la lista completa ni puede cargar una', async () => {
      const cajero = await como(['ventas']);

      expect((await cajero.get('/promociones')).status).toBe(403);
      expect((await cajero.post('/promociones', { nombre: 'x', tipo: 'porcentaje', porcentaje: 50 })).status).toBe(403);
    });

    it('y el que no vende tampoco las lee', async () => {
      expect((await (await como(['gastos'])).get('/promociones/vigentes')).status).toBe(403);
    });
  });

  /**
   * EL QUE YA FIABA NO PIERDE EL FIADO DE UN DÍA PARA OTRO.
   *
   * El POS deja de ofrecer "Fiado" a quien no tiene el permiso de Fiado, porque
   * fiaba a ciegas: la lista de deudores le contestaba 403. Pero el cajero que
   * fía todos los días no puede enterarse el lunes, con el cliente adelante.
   * La migración le da el permiso a quien ya fiaba, y solo a él.
   */
  describe('El cajero que ya fiaba', () => {
    const dataSource = () => app.get(DataSource);

    async function correrLaMigracion(sentido: 'up' | 'down' = 'up'): Promise<void> {
      const queryRunner = dataSource().createQueryRunner();
      try {
        await new ElQueYaFiabaSigueFiando1785660000000()[sentido](queryRunner);
      } finally {
        await queryRunner.release();
      }
    }

    async function modulosDe(usuarioId: string): Promise<string[]> {
      const filas: Array<{ modulos_permitidos: string[] }> = await dataSource().query(
        `SELECT modulos_permitidos FROM identidad_usuarios WHERE id = $1`,
        [usuarioId],
      );
      return filas[0].modulos_permitidos;
    }

    /** Fía como fía el POS: una venta a crédito a nombre del cliente. */
    async function fiar(cajero: Awaited<ReturnType<typeof como>>): Promise<void> {
      const cliente = await http.post('/clientes').send({ nombre: 'Vecina del 3' });
      expect(cliente.status).toBe(201);
      const venta = await cajero.post('/ventas', {
        tipoDocumento: 'boleta',
        clienteId: (cliente.body as { id: string }).id,
        fecha: new Date().toISOString(),
        formaPago: 'credito',
      });
      expect(venta.status).toBe(201);
    }

    it('al que fiaba se le da el permiso de Fiado, y con eso ve la deuda antes de fiar', async () => {
      const cajero = await como(['ventas']);
      await fiar(cajero);
      // Antes: fiaba, pero la deuda del cliente no la podía ver.
      expect((await cajero.get('/cuentas-corrientes/deudores')).status).toBe(403);

      await correrLaMigracion();

      expect(await modulosDe(cajero.usuarioId)).toEqual(['ventas', 'cuenta_corriente']);
      expect((await cajero.get('/cuentas-corrientes/deudores')).status).toBe(200);
    });

    it('al que nunca fió no se le da nada: no pierde un botón que no usaba', async () => {
      const cajero = await como(['ventas']);
      const deContado = await cajero.post('/ventas', {
        tipoDocumento: 'boleta',
        clienteId: ((await http.post('/clientes').send({ nombre: 'Al paso' })).body as { id: string }).id,
        fecha: new Date().toISOString(),
        formaPago: 'contado',
      });
      expect(deContado.status).toBe(201);

      await correrLaMigracion();

      expect(await modulosDe(cajero.usuarioId)).toEqual(['ventas']);
    });

    it('correrla dos veces no le duplica el permiso', async () => {
      const cajero = await como(['ventas']);
      await fiar(cajero);

      await correrLaMigracion();
      await correrLaMigracion();

      expect(await modulosDe(cajero.usuarioId)).toEqual(['ventas', 'cuenta_corriente']);
    });

    /**
     * EL DUEÑO SE ENTERA. El permiso lo maneja él: si alguien lo tiene sin que
     * él lo haya marcado, la pantalla de Usuarios se lo cuenta con nombre.
     */
    it('el dueño ve a quién se le dio, y deja de verlo cuando se lo saca', async () => {
      const cajero = await como(['ventas']);
      await fiar(cajero);
      await correrLaMigracion();

      const aviso = await http.get('/usuarios/fiado-por-costumbre');
      expect(aviso.status).toBe(200);
      expect(aviso.body).toEqual([expect.objectContaining({ usuarioId: cajero.usuarioId, nombre: 'Usuario de pruebas' })]);

      expect((await http.patch(`/usuarios/${cajero.usuarioId}/revocar-modulos`).send({ modulos: ['cuenta_corriente'] })).status).toBe(200);
      expect((await http.get('/usuarios/fiado-por-costumbre')).body).toEqual([]);
    });

    it('y el aviso es solo para el dueño', async () => {
      expect((await (await como(['ventas', 'cuenta_corriente'])).get('/usuarios/fiado-por-costumbre')).status).toBe(403);
    });

    it('el down() le saca justo lo que dio la migración, y nada más', async () => {
      const fiaba = await como(['ventas']);
      await fiar(fiaba);
      const yaLoTenia = await como(['ventas', 'cuenta_corriente']);
      await correrLaMigracion();

      try {
        await correrLaMigracion('down');

        expect(await modulosDe(fiaba.usuarioId)).toEqual(['ventas']);
        expect(await modulosDe(yaLoTenia.usuarioId)).toEqual(['ventas', 'cuenta_corriente']);
      } finally {
        // La tabla vuelve, para las pruebas que vienen después.
        await correrLaMigracion();
      }
    });
  });

  describe('El que despacha los pedidos y no es el dueño', () => {
    it('puede elegir a quién se lo da, aunque la lista de usuarios sea del dueño', async () => {
      // Revisión del front del 15-09: la pantalla pedía GET /usuarios, cerrado
      // con AdminGuard, y al que atiende el mostrador le llegaba vacía.
      const mostrador = await como(['pedidos']);

      const cerrada = await mostrador.get('/usuarios');
      const abierta = await mostrador.get('/pedidos/repartidores');

      expect(cerrada.status).toBe(403);
      expect(abierta.status).toBe(200);
      const gente = abierta.body as Array<Record<string, unknown>>;
      expect(gente.length).toBeGreaterThan(0);
      // Solo el id y el nombre: ni correos ni permisos.
      expect(Object.keys(gente[0]).sort()).toEqual(['id', 'nombre']);
    });

    it('sin el módulo de pedidos ni rutas, no la ve', async () => {
      expect((await (await como(['ventas'])).get('/pedidos/repartidores')).status).toBe(403);
    });
  });

  /**
   * EL CAJERO CUENTA A CIEGAS TAMBIÉN POR LA API. La pantalla ya escondía lo
   * que debería haber, pero el arqueo y las cuentas se lo mandaban entero al
   * navegador: con la sesión del cajero en un curl se leía antes de contar.
   */
  describe('El cajero no lee lo esperado por la API', () => {
    /** Un turno abierto por el dueño con $50.000 y una venta de $12.000 en efectivo en el cajón. */
    async function turnoConVentas(): Promise<{ cajaId: string; turnoId: string }> {
      const cajaId = await crearCaja();
      const turno = await http.post('/cierre-caja').send({ cuentaId: cajaId, contado: 50000 });
      expect(turno.status).toBe(201);
      const venta = await http.post(`/cuentas/${cajaId}/movimientos`).send({
        delta: 12000,
        concepto: 'Cobro de venta',
        medioPago: 'efectivo',
        referenciaId: 'venta-en-efectivo',
      });
      expect(venta.status).toBe(201);
      return { cajaId, turnoId: (turno.body as { id: string }).id };
    }

    it('el arqueo le llega sin lo que debería haber ni lo que lo compone; al dueño, entero', async () => {
      const { turnoId } = await turnoConVentas();
      const cajero = await como(['tesoreria', 'ventas']);

      const aCiegas = await cajero.get(`/cierre-caja/${turnoId}/arqueo`);

      expect(aCiegas.status).toBe(200);
      expect(aCiegas.body).toMatchObject({
        aCiegas: true,
        saldoInicial: 50000,
        enCajon: null,
        entradas: null,
        entradasEfectivo: null,
        salidasEfectivo: null,
        ventasDelDia: null,
        sugerenciaDeLevantada: null,
      });
      expect(JSON.stringify(aCiegas.body)).not.toContain('62000');
      const lineas = (aCiegas.body as { lineas: Array<{ medio: string; esperado: number | null }> }).lineas;
      expect(lineas.find((l) => l.medio === 'efectivo')?.esperado).toBeNull();

      const delDueno = await http.get(`/cierre-caja/${turnoId}/arqueo`);
      expect((delDueno.body as { enCajon: number }).enCajon).toBe(62000);
      expect(delDueno.body).not.toHaveProperty('aCiegas');
    });

    it('la caja, su kardex y lo que contesta sacar plata le llegan sin el saldo del cajón', async () => {
      const { cajaId } = await turnoConVentas();
      const bancoId = await crearBanco();
      const cajero = await como(['tesoreria', 'ventas']);

      const saldoDe = (r: request.Response) => (r.body as { saldo: number | null }).saldo;
      expect(saldoDe(await cajero.get(`/cuentas/${cajaId}`))).toBeNull();
      expect(saldoDe(await cajero.get(`/cuentas/${bancoId}`))).toBe(800000);
      const kardex = (await cajero.get(`/cuentas/${cajaId}/movimientos`)).body as Array<{ saldoResultante: number | null }>;
      expect(kardex.length).toBeGreaterThan(0);
      expect(kardex.every((m) => m.saldoResultante === null)).toBe(true);

      const retiro = await cajero.post(`/cuentas/${cajaId}/retiros`, { monto: 1, motivo: 'probar cuánto queda' });
      expect(retiro.status).toBe(201);
      expect(saldoDe(retiro)).toBeNull();
      const aOtra = await cajero.post(`/cuentas/${cajaId}/levantadas`, { destinoId: bancoId, monto: 1000, motivo: 'al banco' });
      expect(aOtra.status).toBe(201);
      expect(aOtra.body).toMatchObject({ saldoOrigen: null, saldoDestino: 801000 });
      // El dueño sigue viendo todo.
      expect(saldoDe(await http.get(`/cuentas/${cajaId}`))).toBe(60999);
    });

    /**
     * SUMANDO EL KARDEX SE LLEGABA A LO ESPERADO: el saldo iba escondido, pero
     * los montos de las ventas no.
     */
    it('con el turno abierto, el kardex del cajón le llega sin el monto de las ventas; sus retiros, con monto', async () => {
      const { cajaId } = await turnoConVentas();
      const cajero = await como(['tesoreria', 'ventas']);
      expect((await cajero.post(`/cuentas/${cajaId}/retiros`, { monto: 2000, motivo: 'pan' })).status).toBe(201);

      type Fila = { referenciaId: string | null; delta: number | null; concepto: string };
      const kardex = (await cajero.get(`/cuentas/${cajaId}/movimientos`)).body as Fila[];
      const delDueno = (await http.get(`/cuentas/${cajaId}/movimientos`)).body as Fila[];

      expect(kardex.find((m) => m.referenciaId === 'venta-en-efectivo')).toMatchObject({ concepto: 'Cobro de venta', delta: null });
      expect(kardex.find((m) => m.referenciaId?.startsWith('retiro:'))?.delta).toBe(-2000);
      expect(JSON.stringify(kardex)).not.toContain('12000');
      expect(delDueno.find((m) => m.referenciaId === 'venta-en-efectivo')?.delta).toBe(12000);
    });

    it('el detalle del turno abierto no le llega; cerrado, sí', async () => {
      const { turnoId } = await turnoConVentas();
      const cajero = await como(['tesoreria', 'ventas']);

      const abierto = await cajero.get(`/cierre-caja/${turnoId}`);
      expect(abierto.status).toBe(409);
      expect((abierto.body as { code: string }).code).toBe('DETALLE_DE_TURNO_ABIERTO');
      expect((await http.get(`/cierre-caja/${turnoId}`)).status).toBe(200);

      expect((await cajero.patch(`/cierre-caja/${turnoId}/cerrar`, { contado: 62000 })).status).toBe(200);
      expect((await cajero.get(`/cierre-caja/${turnoId}`)).status).toBe(200);
    });

    /**
     * Eliminar una cuenta exige que esté en $0, y sin el saldo la pantalla del
     * cajero dejaba el botón apagado para siempre.
     */
    it('del cajón sabe si está en cero, sin saber cuánto tiene', async () => {
      const { cajaId } = await turnoConVentas();
      const nueva = await http.post('/cuentas').send({ nombre: 'Caja vacía', tipo: 'caja' });
      expect(nueva.status).toBe(201);
      const vacia = (nueva.body as { id: string }).id;
      const cajero = await como(['tesoreria', 'ventas']);

      const conPlata = (await cajero.get(`/cuentas/${cajaId}`)).body as { saldo: number | null; enCero?: boolean };
      const sinPlata = (await cajero.get(`/cuentas/${vacia}`)).body as { saldo: number | null; enCero?: boolean };
      const enLaLista = ((await cajero.get('/cuentas')).body as Array<{ id: string; enCero?: boolean }>).find((c) => c.id === vacia);

      expect(conPlata).toMatchObject({ saldo: null, enCero: false });
      expect(sinPlata).toMatchObject({ saldo: null, enCero: true });
      expect(enLaLista?.enCero).toBe(true);
    });

    it('y cierra igual: el resultado le llega después de cerrar', async () => {
      const { turnoId } = await turnoConVentas();
      const cajero = await como(['tesoreria', 'ventas']);

      const cierre = await cajero.patch(`/cierre-caja/${turnoId}/cerrar`, { contado: 61000 });

      expect(cierre.status).toBe(200);
      expect((cierre.body as { descuadre: number }).descuadre).toBe(-1000);
    });
  });
  /**
   * EL GASTO DE HOY LO ANULA QUIEN LO ANOTÓ. Antes cualquiera con Gastos
   * anulaba el gasto de un compañero y la plata volvía a la cuenta sin que
   * nadie lo autorizara; y uno pagado del cajón se anulaba aunque esa caja ya
   * se hubiera cerrado contando.
   */
  describe('Anular un gasto de hoy', () => {
    async function categoria(): Promise<string> {
      const respuesta = await http.post('/categorias-gasto').send({ nombre: 'Aseo' });
      expect(respuesta.status).toBe(201);
      return (respuesta.body as { id: string }).id;
    }

    it('el que no lo anotó necesita la clave de un administrador; el que lo anotó, no', async () => {
      const banco = await crearBanco();
      const categoriaId = await categoria();
      const ana = await como(['gastos']);
      const luis = await como(['gastos']);
      const anotado = await ana.post('/gastos', {
        categoriaId,
        descripcion: 'Cloro',
        monto: 5000,
        fecha: diaChileno(new Date()),
        cuentaId: banco,
        medioPago: 'transferencia',
      });
      expect(anotado.status).toBe(201);
      const id = (anotado.body as { id: string }).id;

      const ajeno = await luis.patch(`/gastos/${id}/anular`, {});
      expect(ajeno.status).toBe(409);
      expect((ajeno.body as { code: string }).code).toBe('CLAVE_PARA_ANULAR_GASTO');
      expect(((await http.get(`/cuentas/${banco}`)).body as { saldo: number }).saldo).toBe(795000);

      expect((await ana.patch(`/gastos/${id}/anular`, {})).status).toBe(200);
      expect(((await http.get(`/cuentas/${banco}`)).body as { saldo: number }).saldo).toBe(800000);
    });

    it('pagado del cajón y con la caja ya cerrada, ni quien lo anotó lo anula sin la clave', async () => {
      const caja = await crearCaja();
      const categoriaId = await categoria();
      const abierta = await http.post('/cierre-caja').send({ cuentaId: caja, contado: 50000 });
      expect(abierta.status).toBe(201);
      const cajera = await como(['tesoreria', 'gastos']);
      const pagado = await cajera.post(`/cuentas/${caja}/gastos-del-cajon`, { monto: 3000, categoriaId, descripcion: 'Pan' });
      expect(pagado.status).toBe(201);
      const id = (pagado.body as { gastoId: string }).gastoId;
      await new Promise((r) => setTimeout(r, 30));
      expect((await http.patch(`/cierre-caja/${(abierta.body as { id: string }).id}/cerrar`).send({ contado: 47000 })).status).toBe(200);

      const sinClave = await cajera.patch(`/gastos/${id}/anular`, {});
      expect(sinClave.status).toBe(409);
      expect((sinClave.body as { code: string; message: string }).message).toMatch(/ya se cerró contando/);

      expect((await cajera.patch(`/gastos/${id}/anular`, { clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200);
    });
  });
});
