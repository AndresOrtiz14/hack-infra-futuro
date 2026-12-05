/**
 * "VER QUIÉN LO TOCÓ": LA BITÁCORA DE PUNTA A PUNTA.
 *
 * La tabla existía desde siempre y nadie la escribía. Lo que se prueba acá es
 * lo que el dueño va a mirar: que cada acción que importa deje UNA fila (ni
 * cero ni dos), con el nombre de la persona y el local, y que lo que no pasó
 * (una respuesta 4xx) no deje nada.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { RegistrarAccionAuditoriaUseCase } from '@modules/identidad/application/auditoria/registrar-accion-auditoria.use-case';
import { ProcesarOutboxPendienteUseCase } from '@shared/infrastructure/outbox/procesar-outbox-pendiente.use-case';
import { BcryptHashService } from '@modules/identidad/infrastructure/nest/bcrypt-hash.service';

describe('Bitácora (auditoría) — E2E HTTP', () => {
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

  async function filas(): Promise<Array<Record<string, unknown>>> {
    return app
      .get(DataSource)
      .query(`SELECT * FROM identidad_auditoria WHERE tenant_id = $1 ORDER BY occurred_on`, [entorno.tenantId]);
  }

  async function como(permisos: { esAdmin?: boolean; modulos?: string[] }) {
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, permisos);
    const servidor = app.getHttpServer() as Parameters<typeof request>[0];
    return (url: string) =>
      request(servidor)
        .get(url)
        .set('X-Tenant', entorno.tenantId)
        .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
        .set('Authorization', `Bearer ${token}`);
  }

  describe('lo que devuelve', () => {
    beforeEach(async () => {
      await TenantContext.run(entorno.tenantId, () =>
        app.get(RegistrarAccionAuditoriaUseCase).execute({
          accion: 'anular',
          entidad: 'Venta',
          objetoId: 'venta-1',
          que: 'venta.anulada',
          usuarioId: USUARIO_ID_PRUEBA,
          sucursalId: SUCURSAL_ID_PRUEBA,
          detalle: 'Boleta N° 12',
        }),
      );
    });

    it('el historial de una ficha trae el nombre de la persona y del local, y "venta" encuentra lo de "Venta"', async () => {
      const respuesta = await http.get('/auditoria/venta/venta-1');
      expect(respuesta.status).toBe(200);
      const cuerpo = respuesta.body as Array<Record<string, unknown>>;
      expect(cuerpo).toHaveLength(1);
      expect(cuerpo[0]).toMatchObject({
        accion: 'anular',
        que: 'venta.anulada',
        entidad: 'venta',
        usuarioNombre: 'Usuario de pruebas',
        sucursalNombre: 'Casa matriz',
        detalle: 'Boleta N° 12',
      });
    });

    it('la bitácora entera la ve el admin', async () => {
      const respuesta = await http.get('/auditoria?que=venta');
      expect(respuesta.status).toBe(200);
      const pagina = respuesta.body as { registros: unknown[]; siguiente: string | null };
      expect(pagina.registros).toHaveLength(1);
      expect(pagina.siguiente).toBeNull();
    });

    it('a quien no es admin, aunque tenga el módulo, la bitácora entera le responde 403', async () => {
      const get = await como({ esAdmin: false, modulos: ['auditoria'] });
      expect((await get('/auditoria')).status).toBe(403);
      // El historial de la ficha sí, con el módulo.
      expect((await get('/auditoria/venta/venta-1')).status).toBe(200);
    });

    it('una fecha que no se entiende responde 400 y no 500', async () => {
      expect((await http.get('/auditoria?desde=ayer')).status).toBe(400);
    });
  });

  it('el mismo hecho con la misma clave se anota una sola vez en la base', async () => {
    const registrar = () =>
      TenantContext.run(entorno.tenantId, () =>
        app.get(RegistrarAccionAuditoriaUseCase).execute({
          accion: 'anular',
          entidad: 'venta',
          objetoId: 'venta-1',
          claveUnica: 'comprobante.anulado:venta-1:2026-10-18T12:00:00.000Z',
        }),
      );
    await Promise.all([registrar(), registrar()]);
    await registrar();
    expect(await filas()).toHaveLength(1);
  });

  describe('acciones con @Auditar', () => {
    async function cajaAbierta(saldoInicial: number): Promise<string> {
      const cuenta = await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja', saldoInicial });
      expect(cuenta.status).toBe(201);
      const cuentaId = (cuenta.body as { id: string }).id;
      expect((await http.post('/cierre-caja').send({ cuentaId })).status).toBe(201);
      return cuentaId;
    }

    const retiros = async () => (await filas()).filter((f) => f.que === 'caja.retiro');

    it('sacar plata deja UNA fila con el nombre de la persona, el local y el monto', async () => {
      const cuentaId = await cajaAbierta(50000);
      const respuesta = await http
        .post(`/cuentas/${cuentaId}/retiros`)
        .send({ monto: 12500, motivo: 'Pago al gásfiter', claveDeRetiro: 'retiro-0001' });
      expect(respuesta.status).toBe(201);
      // El doble toque con la misma clave no saca dos veces ni anota dos veces.
      expect((await http.post(`/cuentas/${cuentaId}/retiros`).send({ monto: 12500, motivo: 'Pago al gásfiter', claveDeRetiro: 'retiro-0001' })).status).toBe(201);

      const anotadas = await retiros();
      expect(anotadas).toHaveLength(1);
      expect(anotadas[0]).toMatchObject({
        usuario_id: USUARIO_ID_PRUEBA,
        usuario_nombre: 'Usuario de pruebas',
        sucursal_id: SUCURSAL_ID_PRUEBA,
        entidad: 'cuenta',
        objeto_id: cuentaId,
        origen: 'accion',
        detalle: 'Sacó $12.500 del cajón: Pago al gásfiter',
      });
      // Abrir la caja también quedó anotado, una vez.
      expect((await filas()).filter((f) => f.que === 'caja.abierta')).toHaveLength(1);
    });

    it('un 4xx no deja fila: sacar más de lo que hay responde 4xx y la bitácora queda igual', async () => {
      const cuentaId = await cajaAbierta(1000);
      const respuesta = await http.post(`/cuentas/${cuentaId}/retiros`).send({ monto: 5000, motivo: 'No alcanza' });
      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(await retiros()).toHaveLength(0);
    });
  });

  describe('eventos de dominio', () => {
    beforeEach(async () => {
      await sembrarConfiguracionDePruebas(app.get(DataSource));
    });

    async function borradorAnulado(): Promise<string> {
      const cliente = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
      expect(cliente.status).toBe(201);
      const borrador = await http.post('/ventas').send({
        tipoDocumento: 'boleta',
        clienteId: (cliente.body as { id: string }).id,
        fecha: new Date().toISOString(),
        formaPago: 'contado',
      });
      expect(borrador.status).toBe(201);
      const ventaId = (borrador.body as { id: string }).id;
      expect((await http.post(`/ventas/${ventaId}/anular`)).status).toBe(201);
      return ventaId;
    }

    /** Lo que haría el poller: vuelve a dejar pendientes las filas del buzón de esa venta y las procesa. */
    async function reentregar(ventaId: string): Promise<void> {
      const dataSource = app.get(DataSource);
      await dataSource.query(
        `UPDATE outbox_events SET published_at = NULL, attempts = 0, next_attempt_at = NULL, created_at = now() - interval '1 hour'
          WHERE aggregate_id = $1`,
        [ventaId],
      );
      await app.get(ProcesarOutboxPendienteUseCase).execute(50);
    }

    // Un borrador anulado se anota como descartado: no tiene número.
    const anulaciones = async (ventaId: string) =>
      (await filas()).filter((f) => f.objeto_id === ventaId && f.que === 'venta.descartada');

    it('anular una venta deja UNA fila con el nombre de la persona, aunque el buzón la vuelva a entregar', async () => {
      const ventaId = await borradorAnulado();
      await reentregar(ventaId);

      const anotadas = await anulaciones(ventaId);
      expect(anotadas).toHaveLength(1);
      expect(anotadas[0]).toMatchObject({
        usuario_id: USUARIO_ID_PRUEBA,
        usuario_nombre: 'Usuario de pruebas',
        sucursal_id: SUCURSAL_ID_PRUEBA,
        entidad: 'venta',
        origen: 'evento',
      });
      // Y se ve en la ficha de la venta.
      const historial = await http.get(`/auditoria/venta/${ventaId}`);
      expect(historial.body).toEqual([expect.objectContaining({ que: 'venta.descartada', usuarioNombre: 'Usuario de pruebas' })]);
    });

    it('si el camino rápido no alcanzó a anotar, el buzón la anota con quién fue (el actorId del payload)', async () => {
      const ventaId = await borradorAnulado();
      await app.get(DataSource).query(`DELETE FROM identidad_auditoria WHERE objeto_id = $1`, [ventaId]);
      await reentregar(ventaId);

      const anotadas = await anulaciones(ventaId);
      expect(anotadas).toHaveLength(1);
      expect(anotadas[0]).toMatchObject({ usuario_id: USUARIO_ID_PRUEBA, usuario_nombre: 'Usuario de pruebas' });
    });
  });

  /**
   * EL RASTRO DEL CAJERO. El carrito vive en la pantalla, así que vaciar una
   * cuenta o quitar un renglón solo quedaba en la analítica. El dueño con plata
   * de más en el cajón no tenía dónde mirar.
   */
  describe('el rastro del mostrador', () => {
    const delMostrador = async (que: string) => (await filas()).filter((f) => f.que === que);

    it('vaciar una cuenta sin cobrarla deja UNA fila con lo que había, aunque se reintente', async () => {
      const cuerpo = {
        renglones: [
          { descripcion: 'Coca-Cola 1,5 L', cantidad: 2, total: 3000 },
          { descripcion: 'Pan amasado', cantidad: 0.5, total: 1250 },
        ],
        total: 4250,
        clave: 'vaciada-0001',
      };
      expect((await http.post('/mostrador/cuenta-vaciada').send(cuerpo)).status).toBe(204);
      expect((await http.post('/mostrador/cuenta-vaciada').send(cuerpo)).status).toBe(204);

      const anotadas = await delMostrador('mostrador.cuenta-vaciada');
      expect(anotadas).toHaveLength(1);
      expect(anotadas[0]).toMatchObject({
        usuario_id: USUARIO_ID_PRUEBA,
        sucursal_id: SUCURSAL_ID_PRUEBA,
        detalle: 'Vació una cuenta de 2 productos por $4.250 sin cobrarla',
      });
    });

    it('quitar un renglón deja la fila con el producto y lo que valía', async () => {
      const respuesta = await http
        .post('/mostrador/renglon-quitado')
        .send({ descripcion: 'Cerveza Escudo', cantidad: 6, total: 7200, clave: 'quitado-0001' });

      expect(respuesta.status).toBe(204);
      const [fila] = await delMostrador('mostrador.renglon-quitado');
      expect(fila.detalle).toBe('Quitó Cerveza Escudo (6) por $7.200 de la cuenta');
    });

    it('el descuento sobre el tope: con la clave de un admin queda anotado, sin la clave', async () => {
      const hash = await app.get(BcryptHashService).hashear('clave-del-jefe');
      await app
        .get(DataSource)
        .query(`UPDATE identidad_usuarios SET password_hash = $1, es_admin = true WHERE id = $2`, [hash, USUARIO_ID_PRUEBA]);

      const mala = await http
        .post('/mostrador/autorizar-descuento')
        .send({ clave: 'otra', porcentaje: 40, monto: 2000, sobre: 'Queso mantecoso' });
      expect(mala.status).toBe(409);
      expect((mala.body as { code: string }).code).toBe('CLAVE_INCORRECTA');
      expect(await delMostrador('mostrador.descuento-autorizado')).toHaveLength(0);

      const buena = await http
        .post('/mostrador/autorizar-descuento')
        .send({ clave: 'clave-del-jefe', porcentaje: 40, monto: 2000, sobre: 'Queso mantecoso' });
      expect(buena.status).toBe(200);
      const [fila] = await delMostrador('mostrador.descuento-autorizado');
      // Nombra a quien escribió la clave (flujos del 02-12-2026); acá es el mismo de la sesión.
      expect(fila.detalle).toBe('Usuario de pruebas autorizó con su clave un descuento de $2.000 (40%) sobre Queso mantecoso');
      expect(JSON.stringify(fila.datos)).not.toContain('clave-del-jefe');
    });
  });
});
