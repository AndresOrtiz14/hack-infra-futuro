/**
 * Suite de integración HTTP del módulo `notificaciones` (generico): alta
 * manual, listado de no leídas, marcar leída (una o todas), y el flujo por
 * evento `stock.bajo-detectado` (inventario) -> notificación in-app, con su
 * ventana de idempotencia. Ver
 * `src/modules/generico/notificaciones/infrastructure/http/notificacion.controller.ts`
 * para las rutas y DTOs exactos que ejercitan estos tests.
 *
 * De los 4 handlers de eventos del módulo
 * (`src/modules/generico/notificaciones/infrastructure/events/`), solo
 * `OnStockBajoDetectadoHandler` (`stock.bajo-detectado`, inventario) es
 * alcanzable por API sin más infraestructura: `OnCafPorVencerHandler`,
 * `OnCertificadoPorVencerHandler` y `OnTrialVencidoHandler` reaccionan a
 * eventos del módulo `fiscal`/crons de vencimiento (`caf.por-vencer`,
 * `certificado.por-vencer`, `trial.vencido`) que no tienen un endpoint HTTP
 * que los dispare directo — son barridos periódicos, no una acción de un
 * caso de uso. `stock.bajo-detectado`, en cambio, lo dispara
 * `StockProducto.aplicarMovimiento` (inventario) al cruzar el mínimo hacia
 * abajo, y eso SÍ es alcanzable con `POST /productos` (con `stockMinimo`) +
 * `POST /inventario/stock/:id/salida`.
 *
 * Antes la ficha se abría DIRECTO con `POST /inventario/stock` para un
 * `productoId` que nunca pasó por catálogo. Desde el 29-11-2026 la ficha solo
 * se abre para productos del negocio (#111 de la lista: con un id ajeno se
 * mostraba el nombre y el costo del producto de otro negocio), así que acá se
 * crea el producto con su "avisar cuando queden" (`POST /productos` con
 * `stockMinimo`, que ya llega a Stock) y se le da la cantidad con una entrada.
 *
 * El bus de eventos entrega por el camino rápido (awaited antes de que el
 * controller responda), así que no hace falta ningún sleep/poll.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { NotificacionRepository } from '../src/modules/generico/notificaciones/domain/repositories/notificacion.repository';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA, USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';

describe('Notificaciones (alta, lectura y alerta de stock bajo por evento) — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  // La bandeja es la del usuario del token (#88): el de `firmarTokenDePruebas`.
  const usuarioId = USUARIO_ID_PRUEBA;
  const otroUsuarioId = '018f2c3d-4e5f-6789-abcd-ef0123456789';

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

  describe('POST /notificaciones', () => {
    // POST /notificaciones — crea una notificación manual (sin destinatario = para todo el tenant).
    it('crea una notificación para todo el tenant', async () => {
      const respuesta = await http.post('/notificaciones').send({
        tipo: 'stock_bajo',
        titulo: 'Stock bajo en Cerveza Cristal 1L',
        mensaje: 'Quedan 3 unidades, el mínimo es 6.',
      });

      expect(respuesta.status).toBe(201);
      // `creada: true` desde la auditoría 24-08: el guardado es un insert
      // condicional y la respuesta dice si de verdad insertó (el duplicado
      // dentro de RN-02 responde `creada: false` sin error).
      expect(respuesta.body).toEqual({ id: expect.any(String), creada: true });
    });

    // #88: crear avisos para otros es cosa del dueño. Los automáticos no pasan por HTTP.
    it('un usuario que no es administrador no puede crear notificaciones (403)', async () => {
      const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: false, modulos: [] });

      const respuesta = await http
        .post('/notificaciones')
        .set('Authorization', `Bearer ${token}`)
        .send({ tipo: 'stock_bajo', titulo: 'A nombre de otro', destinatarioId: usuarioId });

      expect(respuesta.status).toBe(403);
    });

    // POST /notificaciones — un tipo fuera del catálogo cerrado (CODIGOS_TIPO_NOTIFICACION) es
    // rechazado por el ValidationPipe (@IsIn).
    it('rechaza un tipo desconocido con 400', async () => {
      const respuesta = await http.post('/notificaciones').send({ tipo: 'tipo_inventado', titulo: 'Algo pasó' });

      expect(respuesta.status).toBe(400);
    });

    // POST /notificaciones — un título vacío es rechazado por el ValidationPipe (MinLength(1)).
    it('rechaza un título vacío con 400', async () => {
      const respuesta = await http.post('/notificaciones').send({ tipo: 'stock_bajo', titulo: '' });

      expect(respuesta.status).toBe(400);
    });
  });

  describe('GET /notificaciones — listado de no leídas', () => {
    // GET /notificaciones — una notificación SIN destinatario (para todo el
    // tenant) aparece en la bandeja de CUALQUIER usuario del tenant.
    it('lista una notificación del tenant para cualquier usuario', async () => {
      await http.post('/notificaciones').send({ tipo: 'stock_bajo', titulo: 'Stock bajo en Cerveza Cristal 1L' });

      const respuesta = await http.get('/notificaciones');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([
        expect.objectContaining({ tipo: 'stock_bajo', titulo: 'Stock bajo en Cerveza Cristal 1L', esParaTodoElTenant: true }),
      ]);
    });

    // GET /notificaciones — una notificación con OTRO destinatario puntual no
    // aparece en la bandeja de este usuario (RN-03).
    it('no lista una notificación dirigida a otro destinatario', async () => {
      await http.post('/notificaciones').send({ tipo: 'stock_bajo', titulo: 'Solo para otro', destinatarioId: otroUsuarioId });

      const respuesta = await http.get('/notificaciones');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([]);
    });

    // #88: pedir la bandeja de otro por el query ya no sirve. El front todavía manda
    // `usuarioId`; el servidor lo descarta y responde con la del token.
    it('ignora el usuarioId del query: muestra la bandeja de la sesión, no la pedida', async () => {
      await http.post('/notificaciones').send({ tipo: 'stock_bajo', titulo: 'Solo para otro', destinatarioId: otroUsuarioId });
      await http.post('/notificaciones').send({ tipo: 'stock_bajo', titulo: 'Para mí', destinatarioId: usuarioId });

      const respuesta = await http.get('/notificaciones').query({ usuarioId: otroUsuarioId });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([expect.objectContaining({ titulo: 'Para mí' })]);
    });

    it('un empleado no ve lo que le llega al dueño', async () => {
      await http.post('/notificaciones').send({ tipo: 'stock_bajo', titulo: 'Para el dueño', destinatarioId: usuarioId });
      const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: false, modulos: [] });

      const respuesta = await http
        .get('/notificaciones')
        .query({ usuarioId })
        .set('Authorization', `Bearer ${token}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([]);
    });
  });

  // #146 de la lista del 29-11: la campana traía todos los avisos sin leer de
  // una vez, sin tope.
  describe('GET /notificaciones/pagina — la campana con tope', () => {
    const sembrarAvisos = async (cuantos: number) => {
      // Por SQL y no por la ruta: 60 POST seguidos tocan el tope por IP.
      const ds = app.get(DataSource);
      await ds.query(
        `INSERT INTO notificaciones_notificaciones (id, tenant_id, tipo, titulo, mensaje, leida, occurred_on, solo_administradores)
         SELECT gen_random_uuid(), $1, 'stock_bajo', 'Aviso ' || i, '', false,
                timestamptz '2026-11-29 12:00:00+00' + i * interval '1 minute', false
           FROM generate_series(0, $2::int - 1) AS i`,
        [TENANT_ID_PRUEBA, cuantos],
      );
    };

    type Pagina = { total: number; avisos: Array<{ titulo: string }> };

    it('trae los 50 más nuevos y el total aparte', async () => {
      await sembrarAvisos(75);

      const respuesta = await http.get('/notificaciones/pagina');
      const pagina = respuesta.body as Pagina;

      expect(respuesta.status).toBe(200);
      expect(pagina.total).toBe(75);
      expect(pagina.avisos).toHaveLength(50);
      expect(pagina.avisos[0].titulo).toBe('Aviso 74');
    });

    it('pide los que siguen con saltar, y la ruta de siempre también trae 50', async () => {
      await sembrarAvisos(75);

      const siguientes = (await http.get('/notificaciones/pagina').query({ limite: 50, saltar: 50 })).body as Pagina;
      const deSiempre = (await http.get('/notificaciones')).body as unknown[];

      expect(siguientes.avisos.map((a) => a.titulo)).toEqual(Array.from({ length: 25 }, (_, i) => `Aviso ${24 - i}`));
      expect(deSiempre).toHaveLength(50);
    });

    it('no acepta un tope de más de 200', async () => {
      expect((await http.get('/notificaciones/pagina').query({ limite: 500 })).status).toBe(400);
    });
  });

  describe('marcar leída', () => {
    // POST /notificaciones/:id/leer — marca UNA notificación como leída; deja de listarse en las no leídas.
    it('marca una notificación como leída y deja de listarse', async () => {
      const creada = await http.post('/notificaciones').send({ tipo: 'stock_bajo', titulo: 'Stock bajo' });

      const marcada = await http.post(`/notificaciones/${creada.body.id}/leer`);
      expect(marcada.status).toBe(201);

      const respuesta = await http.get('/notificaciones');
      expect(respuesta.body).toEqual([]);
    });

    // #88: la notificación de otro usuario responde igual que una que no existe, y no se toca.
    it('no deja marcar como leída la notificación de otro usuario', async () => {
      const ajena = await http.post('/notificaciones').send({ tipo: 'stock_bajo', titulo: 'Para otro', destinatarioId: otroUsuarioId });

      const respuesta = await http.post(`/notificaciones/${ajena.body.id}/leer`);

      expect(respuesta.status).toBe(404);
    });

    // POST /notificaciones/:id/leer — id inexistente responde 404 (NotificacionNoEncontradaException).
    it('responde 404 si la notificación no existe', async () => {
      const respuesta = await http.post('/notificaciones/00000000-0000-4000-8000-000000000099/leer');

      expect(respuesta.status).toBe(404);
    });

    // POST /notificaciones/leer-todas — marca TODAS las notificaciones visibles del usuario
    // (propias + del tenant) como leídas de una vez.
    it('marca todas las notificaciones visibles del usuario como leídas', async () => {
      await http.post('/notificaciones').send({ tipo: 'stock_bajo', titulo: 'Alerta 1' });
      await http.post('/notificaciones').send({ tipo: 'stock_bajo', titulo: 'Alerta 2', destinatarioId: usuarioId });
      expect((await http.get('/notificaciones')).body).toHaveLength(2);

      // El front todavía manda `usuarioId` en el body: se descarta sin error.
      const respuesta = await http.post('/notificaciones/leer-todas').send({ usuarioId: otroUsuarioId });
      expect(respuesta.status).toBe(201);

      expect((await http.get('/notificaciones')).body).toEqual([]);
    });

    // Auditoría 19-10: "leído" era una sola marca por aviso y el cajero le
    // borraba al dueño el aviso del certificado con "Marcar todas".
    it('"Marcar todas" del cajero no le borra los avisos al dueño, y el cajero no ve lo fiscal', async () => {
      await http.post('/notificaciones').send({ tipo: 'stock_bajo', titulo: 'Quedan pocos' });
      await http.post('/notificaciones').send({ tipo: 'certificado_por_vencer', titulo: 'El certificado vence' });
      const cajero = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: false, modulos: [] });

      const delCajero = await http.get('/notificaciones').set('Authorization', `Bearer ${cajero}`);
      const titulos = (cuerpo: unknown) => (cuerpo as Array<{ titulo: string }>).map((n) => n.titulo).sort();
      expect(titulos(delCajero.body)).toEqual(['Quedan pocos']);

      await http.post('/notificaciones/leer-todas').set('Authorization', `Bearer ${cajero}`);
      expect((await http.get('/notificaciones').set('Authorization', `Bearer ${cajero}`)).body).toEqual([]);

      const delDueno = await http.get('/notificaciones');
      expect(titulos(delDueno.body)).toEqual(['El certificado vence', 'Quedan pocos']);
    });
  });

  describe('alerta de stock bajo por evento (inventario -> notificaciones)', () => {
    /**
     * Un producto del catálogo con su ficha de stock, un stockMinimo fijado y
     * esa cantidad, para poder cruzar el umbral con una salida. Antes la ficha
     * se abría directo con un id inventado; desde el 29-11 la ficha solo se
     * abre para productos del negocio (#111 de la lista).
     */
    async function abrirStockConMinimo(stockMinimo: number, cantidadInicial: number): Promise<string> {
      const producto = await http
        .post('/productos')
        .send({ nombre: 'Jugo Watts 1 L', precio: 1290, tasaIva: '19', stockMinimo });
      expect(producto.status).toBe(201);
      const { id: productoId } = producto.body as { id: string };
      const entrada = await http
        .post(`/inventario/stock/${productoId}/entrada`)
        .send({ cantidad: cantidadInicial, motivo: 'compra' });
      expect(entrada.status).toBe(201);
      return productoId;
    }

    // POST /inventario/stock/:id/salida cruzando el stockMinimo hacia abajo -> `stock.bajo-detectado`
    // -> OnStockBajoDetectadoHandler crea una notificación de tipo 'stock_bajo', consultable por
    // GET /notificaciones.
    it('una salida que cruza el stock mínimo genera una notificación de stock bajo', async () => {
      const productoId = await abrirStockConMinimo(5, 10);

      // 10 -> 4: cruza el mínimo (5) hacia abajo.
      const salida = await http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 6, motivo: 'venta' });
      expect(salida.status).toBe(201);

      const respuesta = await http.get('/notificaciones');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([
        expect.objectContaining({ tipo: 'stock_bajo', esParaTodoElTenant: true }),
      ]);
      // El aviso nombra el producto y nunca muestra el código.
      const [aviso] = respuesta.body as Array<{ titulo: string }>;
      expect(aviso.titulo).toBe('Quedan pocos: Jugo Watts 1 L');
      expect(aviso.titulo).not.toContain(productoId);
    });

    // El aviso decía "Producto 58f9905c-… por debajo del mínimo": el nombre lo pone inventario al
    // emitir el evento, leyendo el catálogo del mismo negocio.
    it('con el producto en el catálogo, el aviso dice su nombre', async () => {
      const producto = await http.post('/productos').send({ nombre: 'Pisco Capel 35° 1 L', precio: 6990, tasaIva: '19' });
      expect(producto.status).toBe(201);
      const { id: productoId } = producto.body as { id: string };
      expect((await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 10, motivo: 'compra' })).status).toBe(201);
      expect((await http.patch(`/inventario/stock/${productoId}/minimo`).send({ stockMinimo: 5 })).status).toBe(200);

      await http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 6, motivo: 'venta' }); // 10 -> 4, cruza

      const respuesta = await http.get('/notificaciones');
      expect(respuesta.body).toEqual([expect.objectContaining({ tipo: 'stock_bajo', titulo: 'Quedan pocos: Pisco Capel 35° 1 L' })]);
    });

    // Idempotencia (RN-02, ventana-idempotencia.ts): una salida que MANTIENE el stock bajo el
    // mínimo (sin volver a cruzarlo desde arriba) no repite la alerta -> sigue habiendo UNA sola
    // notificación de stock bajo, no dos.
    it('no duplica la notificación si el stock sigue bajo el mínimo tras otro movimiento', async () => {
      const productoId = await abrirStockConMinimo(5, 10);
      await http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 6, motivo: 'venta' }); // 10 -> 4, cruza

      // 4 -> 2: sigue bajo el mínimo, pero NO vuelve a cruzar desde arriba (estabaBajoMinimo ya era true).
      await http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 2, motivo: 'venta' });

      const respuesta = await http.get('/notificaciones');

      expect(respuesta.body).toHaveLength(1);
    });

    // Cruzar el mínimo, reponer stock por ENCIMA del mínimo (entrada) y volver a cruzarlo hacia
    // abajo SÍ re-arma la alerta: dos notificaciones de stock bajo, una por cada cruce.
    it('vuelve a notificar si el stock se repone por encima del mínimo y vuelve a bajar', async () => {
      const productoId = await abrirStockConMinimo(5, 10);
      await http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 6, motivo: 'venta' }); // 10 -> 4, cruza (1ra alerta)
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 10, motivo: 'compra' }); // 4 -> 14, supera el mínimo
      await http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 10, motivo: 'venta' }); // 14 -> 4, cruza de nuevo (2da alerta)

      const respuesta = await http.get('/notificaciones');

      expect(respuesta.body).toHaveLength(2);
    });
  });

  /**
   * EL ASEO DE LA CAMPANA (re-auditoría del 19-10): el aviso que leyó el cajero
   * no se le borra al dueño que no lo ha visto. Se borra cuando lo leyeron
   * todos los que lo ven, y hace más de un mes.
   */
  describe('el aseo diario de la campana', () => {
    const haceDosMeses = new Date(Date.now() - 60 * 24 * 3600_000);
    const haceUnMes = new Date(Date.now() - 30 * 24 * 3600_000);

    async function aviso(datos: { soloAdministradores?: boolean } = {}): Promise<string> {
      const filas: Array<{ id: string }> = await app.get(DataSource).query(
        `INSERT INTO notificaciones_notificaciones
           (id, tenant_id, tipo, titulo, mensaje, canal, leida, occurred_on, solo_administradores)
         VALUES (gen_random_uuid(), $1, 'stock_bajo', 'Stock bajo', 'Quedan 3', 'in_app', false, $2, $3)
         RETURNING id`,
        [TENANT_ID_PRUEBA, haceDosMeses, datos.soloAdministradores ?? false],
      );
      return filas[0].id;
    }

    async function cajero(): Promise<string> {
      const filas: Array<{ id: string }> = await app.get(DataSource).query(
        `INSERT INTO identidad_usuarios (id, tenant_id, username, nombre, password_hash, es_admin, activo, modulos_permitidos)
         VALUES (gen_random_uuid(), $1, $2, 'Cajero', 'no-se-usa', false, true, '[]'::jsonb) RETURNING id`,
        [TENANT_ID_PRUEBA, `c${Math.random().toString(36).slice(2, 10)}`],
      );
      return filas[0].id;
    }

    async function leyo(avisoId: string, usuario: string, cuando: Date): Promise<void> {
      await app.get(DataSource).query(
        `INSERT INTO notificaciones_lecturas (notificacion_id, usuario_id, tenant_id, leida_en) VALUES ($1, $2, $3, $4)`,
        [avisoId, usuario, TENANT_ID_PRUEBA, cuando],
      );
    }

    async function sigue(avisoId: string): Promise<boolean> {
      const filas: unknown[] = await app
        .get(DataSource)
        .query(`SELECT 1 FROM notificaciones_notificaciones WHERE id = $1`, [avisoId]);
      return filas.length > 0;
    }

    it('lo que leyó el cajero y no el dueño se queda', async () => {
      const elCajero = await cajero();
      const id = await aviso();
      await leyo(id, elCajero, haceDosMeses);

      await app.get(NotificacionRepository).caducarLeidasAntesDe(haceUnMes);

      expect(await sigue(id)).toBe(true);
    });

    it('lo que leyeron todos hace más de un mes se borra', async () => {
      const elCajero = await cajero();
      const id = await aviso();
      await leyo(id, elCajero, haceDosMeses);
      await leyo(id, usuarioId, haceDosMeses);

      await app.get(NotificacionRepository).caducarLeidasAntesDe(haceUnMes);

      expect(await sigue(id)).toBe(false);
    });

    it('lo que leyó el último hace menos de un mes se queda', async () => {
      const elCajero = await cajero();
      const id = await aviso();
      await leyo(id, elCajero, haceDosMeses);
      await leyo(id, usuarioId, new Date());

      await app.get(NotificacionRepository).caducarLeidasAntesDe(haceUnMes);

      expect(await sigue(id)).toBe(true);
    });

    it('el aviso de administración solo espera a los administradores', async () => {
      await cajero();
      const id = await aviso({ soloAdministradores: true });
      await leyo(id, usuarioId, haceDosMeses);

      await app.get(NotificacionRepository).caducarLeidasAntesDe(haceUnMes);

      expect(await sigue(id)).toBe(false);
    });
  });
});
