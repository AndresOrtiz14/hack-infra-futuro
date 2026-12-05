/**
 * LOS FOLIOS DE LA CAJA INSTALADA (30-10-2026).
 *
 * La caja vende sin internet e imprime la boleta con un folio que se apartó
 * antes (`POST /fiscal/folios/de-la-caja`). Cuando la venta sube por
 * `POST /ventas/de-la-caja` con ese folio, el documento ante el SII sale con
 * ESE folio, de ESE lote y con la fecha en que se hizo la venta. Lo que se
 * prueba acá, contra Postgres:
 *
 * - que una venta en línea normal no toma ninguno de los folios apartados;
 * - que la venta de la caja queda con su folio, su lote y su hora;
 * - que un folio de otra caja se rechaza sin gastar correlativo;
 * - que el cajero (módulo ventas, sin ser administrador) puede apartarlos.
 */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request, { Response } from 'supertest';
import { DataSource } from 'typeorm';
import {
  CLAVE_DE_ADMIN_E2E,
  ClienteDePruebas,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';

const cuerpo = <T>(respuesta: Response): T => respuesta.body as T;
const HOLGURA_MS = 5000;
const CAJA = randomUUID();
const OTRA_CAJA = randomUUID();

describe('Los folios de la caja instalada — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;

  const sql = <T = Record<string, unknown>>(texto: string, params: unknown[] = []): Promise<T[]> =>
    app.get(DataSource).query(texto, params);

  beforeAll(async () => {
    ({ app, http } = await crearAppDePruebas(TENANT_ID_PRUEBA));
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(app.get(DataSource));
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /**
   * Folios de boleta cargados en modo simulado. El simulador inventa el lote y
   * sigue contando entre pruebas, así que se devuelve dónde empieza.
   */
  async function cargarFolios(): Promise<{ cafId: string; primero: number }> {
    const respuesta = await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 100 });
    expect(respuesta.status).toBe(201);
    const cafId = cuerpo<{ id: string }>(respuesta).id;
    const [lote] = await sql<{ rango_desde: number }>(
      `SELECT rango_desde FROM cafs WHERE id = $1`,
      [cafId],
    );
    return { cafId, primero: lote.rango_desde };
  }

  async function localConCaja(): Promise<void> {
    const cuenta = await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja' });
    expect(cuenta.status).toBe(201);
    const destino = await http
      .put('/cuentas/destino-por-medio')
      .send({ destinos: [{ medio: 'efectivo', cuentaId: cuerpo<{ id: string }>(cuenta).id }] });
    expect(destino.status).toBe(200);
    await sql(
      `INSERT INTO clientes_clientes (id, tenant_id, nombre, razon_social, es_consumidor_final, activo, notas)
       VALUES (gen_random_uuid(), $1, 'Consumidor Final', 'Consumidor Final', true, true, '')`,
      [TENANT_ID_PRUEBA],
    );
  }

  /** La boleta del mostrador web de siempre: borrador, línea y emitir. */
  async function ventaEnLinea(): Promise<string> {
    const cliente = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId: cuerpo<{ id: string }>(cliente).id,
      fecha: new Date().toISOString(),
      formaPago: 'contado',
    });
    const ventaId = cuerpo<{ id: string }>(borrador).id;
    await http.post(`/ventas/${ventaId}/lineas`).send({
      linea: { descripcion: 'Pan', cantidad: 1, precioUnitario: 1000, tasaIva: '19' },
    });
    expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
    return ventaId;
  }

  function ventaDeLaCaja(cambios: Record<string, unknown> = {}) {
    const ahora = new Date();
    return {
      claveIdempotencia: `caja-${randomUUID()}`,
      hechaEn: ahora.toISOString(),
      enviadaEn: ahora.toISOString(),
      tipoDocumento: 'boleta',
      lineas: [
        { descripcion: 'Pan amasado', cantidad: 1, precioUnitarioBruto: 2000, tasaIva: '19' },
      ],
      pagos: [{ medioPago: 'efectivo', monto: 2000 }],
      ...cambios,
    };
  }

  it('la venta de la caja sube con SU folio, su lote y su hora; la venta en línea no toma los apartados', async () => {
    const { cafId, primero: p } = await cargarFolios();
    await localConCaja();

    // La caja se aparta cinco folios.
    const apartados = await http
      .post('/fiscal/folios/de-la-caja')
      .send({ dispositivoId: CAJA, tipoDte: 39, cantidad: 5, claveIdempotencia: 'pedido-1' });
    expect(apartados.status).toBe(201);
    expect(cuerpo(apartados)).toMatchObject({
      tipoDte: 39,
      desde: p,
      hasta: p + 4,
      cafId,
      yaExistia: false,
    });

    // El mismo pedido repetido devuelve el mismo bloque.
    const repetido = await http
      .post('/fiscal/folios/de-la-caja')
      .send({ dispositivoId: CAJA, tipoDte: 39, cantidad: 5, claveIdempotencia: 'pedido-1' });
    expect(cuerpo(repetido)).toMatchObject({ desde: p, hasta: p + 4, yaExistia: true });

    // Mientras la caja está sin internet, el mostrador web vende: toma el
    // siguiente a los apartados, no uno de ellos.
    const enLinea = await ventaEnLinea();
    const [dteEnLinea] = await sql<{ folio: number }>(
      `SELECT folio FROM documentos_tributarios WHERE documento_origen_id = $1`,
      [enLinea],
    );
    expect(dteEnLinea.folio).toBe(p + 5);

    // La caja sube la boleta que imprimió hace dos horas con el tercero.
    const ahora = new Date();
    const haceDosHoras = new Date(ahora.getTime() - 2 * 60 * 60 * 1000);
    const laBoleta = ventaDeLaCaja({
      hechaEn: haceDosHoras.toISOString(),
      enviadaEn: ahora.toISOString(),
      folio: p + 2,
      dispositivoId: CAJA,
    });
    const subida = await http.post('/ventas/de-la-caja').send(laBoleta);
    expect(subida.status).toBe(201);
    const { ventaId } = cuerpo<{ ventaId: string }>(subida);

    const [dte] = await sql<{
      folio: number;
      estado: string;
      ambiente: string;
      fecha_emision: string;
    }>(
      `SELECT folio, estado, ambiente, datos_origen->>'fechaEmision' AS fecha_emision
         FROM documentos_tributarios WHERE documento_origen_id = $1`,
      [ventaId],
    );
    expect(dte).toMatchObject({ folio: p + 2, estado: 'timbrado', ambiente: 'certificacion' });
    expect(Math.abs(new Date(dte.fecha_emision).getTime() - haceDosHoras.getTime())).toBeLessThan(
      HOLGURA_MS,
    );

    // El folio quedó en esa venta, y es del lote que se cargó.
    const [anotado] = await sql<{ caf_id: string; venta_id: string }>(
      `SELECT caf_id, venta_id FROM fiscal_folios_de_la_caja WHERE folio = $1 AND tipo_dte = 39`,
      [p + 2],
    );
    expect(anotado).toEqual({ caf_id: cafId, venta_id: ventaId });
    const [lote] = await sql<{
      rango_desde: number;
      rango_hasta: number;
      ultimo_folio_asignado: number;
    }>(`SELECT rango_desde, rango_hasta, ultimo_folio_asignado FROM cafs WHERE id = $1`, [cafId]);
    expect(lote.rango_desde).toBeLessThanOrEqual(p + 2);
    expect(lote.rango_hasta).toBeGreaterThanOrEqual(p + 2);
    // Cinco apartados más uno en línea: la boleta de la caja no gastó otro.
    expect(lote.ultimo_folio_asignado).toBe(p + 5);

    // Y la caja ve que le quedan cuatro.
    const lista = await http.get(`/fiscal/folios/de-la-caja?dispositivoId=${CAJA}`);
    expect(lista.status).toBe(200);
    expect(cuerpo(lista)).toEqual([
      expect.objectContaining({ desde: p, hasta: p + 4, usados: [p + 2], quedan: 4 }),
    ]);

    // Repetir la subida no cambia nada.
    const reintento = await http
      .post('/ventas/de-la-caja')
      .send({ ...laBoleta, enviadaEn: new Date().toISOString() });
    expect(reintento.status).toBe(201);
    expect(cuerpo(reintento)).toMatchObject({ ventaId, yaExistia: true });
  });

  it('en modo consulta, la boleta que la caja ya imprimió con su folio sube igual; sin folio propio, no (28-11-2026)', async () => {
    const { primero: p } = await cargarFolios();
    await localConCaja();
    const apartados = await http
      .post('/fiscal/folios/de-la-caja')
      .send({ dispositivoId: CAJA, tipoDte: 39, cantidad: 2, claveIdempotencia: 'pedido-consulta' });
    expect(apartados.status).toBe(201);
    // Mientras la caja vendía sin internet, el negocio pasó a modo consulta.
    await sql(
      `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado)
       VALUES ($1, 'Almacén de Pruebas', 'pruebas-caja-consulta', 'almacen', 'inicio', 'solo_lectura')
       ON CONFLICT (id) DO UPDATE SET estado = 'solo_lectura'`,
      [TENANT_ID_PRUEBA],
    );
    app.get(VigenciaDelPlanCache).olvidar(TENANT_ID_PRUEBA);

    // Sin folio propio es un documento nuevo: eso el modo consulta no lo deja.
    const sinFolio = await http.post('/ventas/de-la-caja').send(ventaDeLaCaja());
    expect(sinFolio.status).toBe(402);

    // La que el cliente ya se llevó con su folio sube y sale al SII con ese folio.
    const conFolio = await http.post('/ventas/de-la-caja').send(ventaDeLaCaja({ folio: p, dispositivoId: CAJA }));
    expect(conFolio.status).toBe(201);
    const [dte] = await sql<{ folio: number }>(
      `SELECT folio FROM documentos_tributarios WHERE documento_origen_id = $1`,
      [cuerpo<{ ventaId: string }>(conFolio).ventaId],
    );
    expect(dte.folio).toBe(p);
  });

  it('un folio apartado para OTRA caja se rechaza, y la venta no gasta correlativo', async () => {
    const { primero: p } = await cargarFolios();
    await localConCaja();
    await http.post('/fiscal/folios/de-la-caja').send({ dispositivoId: CAJA, cantidad: 2 });
    const deLaOtra = await http
      .post('/fiscal/folios/de-la-caja')
      .send({ dispositivoId: OTRA_CAJA, cantidad: 2 });
    expect(cuerpo(deLaOtra)).toMatchObject({ desde: p + 2, hasta: p + 3 });

    const respuesta = await http
      .post('/ventas/de-la-caja')
      .send(ventaDeLaCaja({ folio: p + 2, dispositivoId: CAJA }));

    expect(respuesta.status).toBe(409);
    expect(cuerpo(respuesta)).toMatchObject({ code: 'FOLIO_DE_LA_CAJA_NO_VALE' });
    expect(cuerpo<{ message: string }>(respuesta).message).toMatch(/apartado para otra caja/);
    const ventas = await sql<{ correlativo: number | null }>(
      `SELECT correlativo FROM comprobantes_venta`,
    );
    expect(ventas.map((v) => v.correlativo)).toEqual([null]);
    expect(await sql(`SELECT 1 FROM documentos_tributarios`)).toEqual([]);
  });

  it('sin folios cargados contesta 409 para una persona', async () => {
    const respuesta = await http
      .post('/fiscal/folios/de-la-caja')
      .send({ dispositivoId: CAJA, cantidad: 5 });

    expect(respuesta.status).toBe(409);
    expect(cuerpo(respuesta)).toMatchObject({ code: 'SIN_FOLIOS_PARA_LA_CAJA' });
  });

  it('una caja con 60 apartados sin usar no se lleva más: 409 que dice qué hacer, y el lote no se mueve', async () => {
    const { cafId } = await cargarFolios();
    const primero = await http
      .post('/fiscal/folios/de-la-caja')
      .send({ dispositivoId: CAJA, cantidad: 60 });
    expect(primero.status).toBe(201);

    const respuesta = await http
      .post('/fiscal/folios/de-la-caja')
      .send({ dispositivoId: CAJA, cantidad: 30 });

    expect(respuesta.status).toBe(409);
    expect(cuerpo(respuesta)).toMatchObject({ code: 'DEMASIADOS_FOLIOS_SIN_USAR' });
    expect(cuerpo<{ message: string }>(respuesta).message).toMatch(/Sube las ventas que tiene pendientes/);
    const [lote] = await sql<{ ultimo_folio_asignado: number; rango_desde: number }>(
      `SELECT ultimo_folio_asignado, rango_desde FROM cafs WHERE id = $1`,
      [cafId],
    );
    expect(lote.ultimo_folio_asignado).toBe(lote.rango_desde + 59);
  });

  it('el cajero, con el módulo de ventas y sin ser administrador, aparta folios', async () => {
    const { primero: p } = await cargarFolios();
    const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, {
      esAdmin: false,
      modulos: ['ventas'],
    });

    const respuesta = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/fiscal/folios/de-la-caja')
      .set('X-Tenant', TENANT_ID_PRUEBA)
      .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
      .set('Authorization', `Bearer ${token}`)
      .send({ dispositivoId: CAJA, cantidad: 3 });

    expect(respuesta.status).toBe(201);
    expect(cuerpo(respuesta)).toMatchObject({ desde: p, hasta: p + 2 });
  });

  /**
   * LA BOLETA IMPRESA BAJO LA LISTA SE ACEPTA, PERO SE AVISA (hallazgo R2.4 del
   * ciclo fiscal, 02-12-2026). Un cajero, con el permiso de vender, aparta
   * folios y sube con folio un queso de $10.000 a $100: la boleta queda
   * emitida (ya está en manos del cliente), el administrador recibe un aviso y
   * la bitácora anota al cajero, el folio y el descuento.
   */
  describe('la boleta de la caja bajo la lista', () => {
    async function comoCajero(): Promise<(ruta: string, cuerpoDeLaVenta: object) => Promise<Response>> {
      const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: false, modulos: ['ventas'] });
      await sql(`UPDATE identidad_usuarios SET nombre = 'Pedro de la caja' WHERE nombre = 'Usuario de pruebas' AND NOT es_admin`);
      return (ruta, enviar) =>
        request(app.getHttpServer() as Parameters<typeof request>[0])
          .post(ruta)
          .set('X-Tenant', TENANT_ID_PRUEBA)
          .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
          .set('Authorization', `Bearer ${token}`)
          .send(enviar);
    }

    async function queso(precio: number): Promise<string> {
      const respuesta = await http.post('/productos').send({ nombre: 'Queso mantecoso', precio, tasaIva: '19' });
      expect(respuesta.status).toBe(201);
      return cuerpo<{ id: string }>(respuesta).id;
    }

    const avisos = () =>
      sql<{ titulo: string; mensaje: string; solo_administradores: boolean }>(
        `SELECT titulo, mensaje, solo_administradores FROM notificaciones_notificaciones WHERE tipo = 'venta_bajo_la_lista'`,
      );
    const enLaBitacora = () =>
      sql<{ usuario_nombre: string; detalle: string; objeto_id: string; datos: Record<string, unknown> }>(
        `SELECT usuario_nombre, detalle, objeto_id, datos FROM identidad_auditoria WHERE que = 'venta.bajo-la-lista'`,
      );

    it('el cajero sube a $100 un queso de $10.000 con folio: se emite, avisa al administrador y queda en la bitácora', async () => {
      const { primero: p } = await cargarFolios();
      await localConCaja();
      const productoId = await queso(10000);
      const post = await comoCajero();
      expect((await post('/fiscal/folios/de-la-caja', { dispositivoId: CAJA, cantidad: 2 })).status).toBe(201);

      const laBoleta = ventaDeLaCaja({
        folio: p,
        dispositivoId: CAJA,
        lineas: [{ productoId, descripcion: 'Queso mantecoso', cantidad: 1, precioUnitarioBruto: 100, tasaIva: '19' }],
        pagos: [{ medioPago: 'efectivo', monto: 100 }],
      });
      const subida = await post('/ventas/de-la-caja', laBoleta);

      expect(subida.status).toBe(201);
      const { ventaId } = cuerpo<{ ventaId: string }>(subida);
      const [dte] = await sql<{ folio: number }>(`SELECT folio FROM documentos_tributarios WHERE documento_origen_id = $1`, [ventaId]);
      expect(dte.folio).toBe(p);

      const [aviso, ...otros] = await avisos();
      expect(otros).toEqual([]);
      expect(aviso.solo_administradores).toBe(true);
      expect(aviso.titulo).toBe(`La boleta N° ${p} de la caja se cobró bajo el precio de lista`);
      expect(aviso.mensaje).toContain('Queso mantecoso, 99% bajo la lista');
      // Quien la subió, sin culparlo como quien la cobró (hallazgo R3.3).
      expect(aviso.mensaje).toContain('y fue subida por Pedro de la caja, que no siempre es quien la cobró');
      expect(aviso.mensaje).toMatch(/La caja la vendió sin internet el \d{2}-\d{2}-\d{4} a las \d{2}:\d{2}/);

      const [fila, ...mas] = await enLaBitacora();
      expect(mas).toEqual([]);
      expect(fila).toMatchObject({
        usuario_nombre: 'Pedro de la caja',
        objeto_id: ventaId,
      });
      expect(fila.detalle).toMatch(
        new RegExp(
          `^Subió la boleta N° ${p}, que la caja vendió sin internet el \\d{2}-\\d{2}-\\d{4} a las \\d{2}:\\d{2}, ` +
            'con Queso mantecoso 99% bajo la lista \\(el tope es 20%\\)\\. Quien la sube no siempre es quien la cobró$',
        ),
      );
      expect(fila.datos).toMatchObject({ folio: p, dispositivoId: CAJA, tope: 20 });

      // El reintento de la misma subida no avisa ni anota dos veces.
      const reintento = await post('/ventas/de-la-caja', { ...laBoleta, enviadaEn: new Date().toISOString() });
      expect(cuerpo(reintento)).toMatchObject({ ventaId, yaExistia: true });
      expect(await avisos()).toHaveLength(1);
      expect(await enLaBitacora()).toHaveLength(1);
    });

    it('si el dueño subió el precio después de la venta, la boleta al precio de antes no avisa', async () => {
      const { primero: p } = await cargarFolios();
      await localConCaja();
      const productoId = await queso(7000);
      await http.post('/fiscal/folios/de-la-caja').send({ dispositivoId: CAJA, cantidad: 2 });
      const ahora = new Date();
      const haceDosHoras = new Date(ahora.getTime() - 2 * 60 * 60 * 1000);
      // Mientras la caja estaba sin internet, el queso pasó de $7.000 a $10.000.
      expect((await http.patch(`/productos/${productoId}/precio`).send({ precio: 10000 })).status).toBe(200);

      const subida = await http.post('/ventas/de-la-caja').send(
        ventaDeLaCaja({
          hechaEn: haceDosHoras.toISOString(),
          enviadaEn: ahora.toISOString(),
          folio: p,
          dispositivoId: CAJA,
          lineas: [{ productoId, descripcion: 'Queso mantecoso', cantidad: 1, precioUnitarioBruto: 7000, tasaIva: '19' }],
          pagos: [{ medioPago: 'efectivo', monto: 7000 }],
        }),
      );

      expect(subida.status).toBe(201);
      expect(await avisos()).toEqual([]);
      expect(await enLaBitacora()).toEqual([]);
    });

    /**
     * Hallazgo R3.2 del ciclo fiscal (02-12-2026): el administrador puso su
     * clave para el descuento y el aviso igual decía "nadie lo autorizó".
     */
    it('con la autorización de un administrador que cubre la venta, no avisa', async () => {
      const { primero: p } = await cargarFolios();
      await localConCaja();
      await conClaveDeAdminE2E(app);
      const productoId = await queso(10000);
      const post = await comoCajero();
      expect((await post('/fiscal/folios/de-la-caja', { dispositivoId: CAJA, cantidad: 2 })).status).toBe(201);
      const autorizada = await http
        .post('/mostrador/autorizar-descuento')
        .send({ clave: CLAVE_DE_ADMIN_E2E, porcentaje: 99, monto: 9900, sobre: 'Queso mantecoso' });
      expect(autorizada.status).toBe(200);
      const { autorizacionId } = cuerpo<{ autorizacionId: string }>(autorizada);

      const subida = await post(
        '/ventas/de-la-caja',
        ventaDeLaCaja({
          folio: p,
          dispositivoId: CAJA,
          autorizacionDescuentoId: autorizacionId,
          lineas: [{ productoId, descripcion: 'Queso mantecoso', cantidad: 1, precioUnitarioBruto: 100, tasaIva: '19' }],
          pagos: [{ medioPago: 'efectivo', monto: 100 }],
        }),
      );

      expect(subida.status).toBe(201);
      expect(await avisos()).toEqual([]);
      expect(await enLaBitacora()).toEqual([]);
      // La gastó esta venta: otra no la puede usar.
      const [usada] = await sql<{ usada_por: string | null }>(
        `SELECT usada_por FROM ventas_autorizaciones_descuento WHERE id = $1`,
        [autorizacionId],
      );
      expect(usada.usada_por).toMatch(/^cobro:caja-/);
    });

    /**
     * Hallazgo R3.1 del ciclo fiscal (02-12-2026): la caja bajó la lista a las
     * 9 con el queso a $7.000, el dueño lo subió a $10.000 a las 10 y la caja,
     * sin internet, lo vendió a las 11 a $7.000. A las 11 la lista ya decía
     * $10.000: el aviso culpaba al cajero de un 30% de descuento.
     */
    it('si el dueño subió el precio ANTES de la venta, con la caja sin internet, no avisa', async () => {
      const { primero: p } = await cargarFolios();
      await localConCaja();
      const productoId = await queso(7000);
      await http.post('/fiscal/folios/de-la-caja').send({ dispositivoId: CAJA, cantidad: 2 });
      const ahora = new Date();
      const hora = 60 * 60 * 1000;
      // A las 10 (hace dos horas) el dueño subió el queso a $10.000.
      expect((await http.patch(`/productos/${productoId}/precio`).send({ precio: 10000 })).status).toBe(200);
      await sql(`UPDATE catalogo_historial_precios SET fecha = $2 WHERE producto_id = $1`, [
        productoId,
        new Date(ahora.getTime() - 2 * hora),
      ]);

      // A las 11 (hace una hora) la caja lo vendió a $7.000, con la lista de las 9.
      const subida = await http.post('/ventas/de-la-caja').send(
        ventaDeLaCaja({
          hechaEn: new Date(ahora.getTime() - hora).toISOString(),
          enviadaEn: ahora.toISOString(),
          folio: p,
          dispositivoId: CAJA,
          lineas: [{ productoId, descripcion: 'Queso mantecoso', cantidad: 1, precioUnitarioBruto: 7000, tasaIva: '19' }],
          pagos: [{ medioPago: 'efectivo', monto: 7000 }],
        }),
      );

      expect(subida.status).toBe(201);
      expect(await avisos()).toEqual([]);
      expect(await enLaBitacora()).toEqual([]);
    });
  });
});
