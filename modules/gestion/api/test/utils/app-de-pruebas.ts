/**
 * Infraestructura común de los tests de integración (E2E HTTP). Cada suite
 * en `test/**\/*.e2e-spec.ts` usa `crearAppDePruebas()` para levantar la app
 * Nest REAL (mismo AppModule que `src/main.ts`, con Postgres real contra la
 * base `gestio_test`) y `limpiarTablas()` / `cerrarApp()` para aislar tests
 * y cerrar todo sin dejar handles colgados. Ver `test/salud.e2e-spec.ts`
 * como plantilla de uso.
 */
import 'reflect-metadata';
// Importar este módulo primero asegura (de forma defensiva; el mecanismo
// real es `setupFiles` en jest-e2e.config.js) que las variables de entorno
// de prueba estén seteadas antes de tocar cualquier cosa de la app.
import {
  TENANT_ID_PRUEBA,
  DATABASE_URL_TEST,
  JWT_SECRET_TEST,
  USUARIO_ID_PRUEBA,
  SUCURSAL_ID_PRUEBA,
} from './variables-de-entorno';

import { NestExpressApplication } from '@nestjs/platform-express';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { Client } from 'pg';
import request from 'supertest';
import jwt from 'jsonwebtoken';

import { AppModule } from '../../src/app.module';
import { BcryptHashService } from '@modules/identidad/infrastructure/nest/bcrypt-hash.service';
import { ErrorDeNegocioFilter } from '@shared/infrastructure/nest/error-de-negocio.filter';
import { AppDataSource } from '@shared/infrastructure/nest/typeorm-datasource';
import { excepcionDeValidacionEnEspanol } from '@shared/infrastructure/nest/validacion-en-espanol';
import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';

/** Cliente HTTP de pruebas: como supertest pero con `X-Tenant` ya seteado. */
export interface ClienteDePruebas {
  get(url: string): request.Test;
  post(url: string): request.Test;
  patch(url: string): request.Test;
  put(url: string): request.Test;
  delete(url: string): request.Test;
}

export interface AppDePruebas {
  app: INestApplication;
  http: ClienteDePruebas;
  tenantId: string;
}

/**
 * Verifica que exista la base `gestio_test` (separada de `gestio`, la de
 * desarrollo) y la crea si falta. Se conecta a la base de mantención
 * `postgres` del mismo servidor porque no se puede estar conectado a la
 * base que se quiere crear.
 */
async function asegurarBaseDeDatosDeTest(): Promise<void> {
  const urlTest = new URL(DATABASE_URL_TEST);
  const nombreBase = urlTest.pathname.replace(/^\//, '');

  const urlAdmin = new URL(DATABASE_URL_TEST);
  urlAdmin.pathname = '/postgres';

  const cliente = new Client({ connectionString: urlAdmin.toString() });
  await cliente.connect();
  try {
    const { rowCount } = await cliente.query('SELECT 1 FROM pg_database WHERE datname = $1', [nombreBase]);
    if (rowCount === 0) {
      // No se puede parametrizar el nombre en CREATE DATABASE (no acepta
      // placeholders); `nombreBase` se arma en el propio código a partir de
      // `JEST_WORKER_ID`, que pone Jest y es un número, no input externo, así
      // que no hay riesgo de inyección.
      await cliente.query(`CREATE DATABASE "${nombreBase}"`);
    }
  } finally {
    await cliente.end();
  }
}

/**
 * Corre las migraciones contra `gestio_test` usando el mismo `AppDataSource`
 * que usa la CLI de TypeORM (`npm run migration:run`). `runMigrations()` ya
 * es idempotente por sí sola (se salta las que ya están en la tabla
 * `migrations`), así que no hace falta chequear pendientes a mano.
 */
async function correrMigracionesDeTest(): Promise<void> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }
  try {
    await AppDataSource.runMigrations();
  } finally {
    await AppDataSource.destroy();
  }
}

/**
 * Firma un JWT válido para el guard global (`JwtGuard` vía APP_GUARD en
 * `app.module.ts`). El payload espeja exactamente lo que `jwt.strategy.ts`
 * valida: `{ usuarioId, tenantId, esAdmin, modulos }`.
 *
 * Se emite acá en vez de hacer login por HTTP a propósito: así ninguna suite
 * necesita sembrar un usuario ni depender del módulo de identidad para probar
 * lo suyo. `auth.e2e-spec.ts` sí ejercita el login real.
 *
 * Por defecto firma un ADMIN: el `ModuloGuard` lo deja pasar a todo, que es lo
 * que necesitan las suites que prueban otra cosa. Para ejercitar los permisos
 * por módulo se pasa `{ esAdmin: false, modulos: [...] }`.
 */
export function firmarTokenDePruebas(
  tenantId: string,
  opciones: { esAdmin?: boolean; modulos?: string[] } = {},
): string {
  return jwt.sign(
    {
      usuarioId: USUARIO_ID_PRUEBA,
      tenantId,
      esAdmin: opciones.esAdmin ?? true,
      modulos: opciones.modulos ?? [],
    },
    JWT_SECRET_TEST,
    { expiresIn: '1h' },
  );
}

/**
 * Envuelve un `request(app)` de supertest para que cada verbo mande `X-Tenant`
 * y el `Authorization: Bearer`. Sin el token, el guard global responde 401 a
 * todo lo que no esté marcado `@Public()`.
 */
function crearClienteHttp(app: INestApplication, tenantId: string): ClienteDePruebas {
  const agente = request(app.getHttpServer());
  const token = firmarTokenDePruebas(tenantId);
  // `X-Sucursal` va siempre, igual que lo manda el front cuando el usuario está
  // parado en un local. Sin él la request queda en consolidado y toda escritura
  // (venta, caja, stock) falla con `SIN_SUCURSAL_ACTIVA`, que es el diseño.
  const conCabeceras = (req: request.Test) =>
    req
      .set('X-Tenant', tenantId)
      .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
      .set('Authorization', `Bearer ${token}`);
  return {
    get: (url) => conCabeceras(agente.get(url)),
    post: (url) => conCabeceras(agente.post(url)),
    patch: (url) => conCabeceras(agente.patch(url)),
    put: (url) => conCabeceras(agente.put(url)),
    delete: (url) => conCabeceras(agente.delete(url)),
  };
}

/**
 * Levanta la app de punta a punta para un test de integración: asegura
 * `gestio_test`, corre migraciones, compila el `AppModule` real vía
 * `@nestjs/testing` (el `TenantMiddleware` de `AppModule.configure()` se
 * aplica igual que en `src/main.ts`, createNestApplication pasa por el mismo
 * `NestApplication.init()`), y le pone los mismos pipes/filtros globales que
 * el bootstrap real.
 *
 * `tenantId` es configurable por si un test necesita más de un tenant (para
 * probar aislamiento multi-tenant); por defecto usa `TENANT_ID_PRUEBA`.
 *
 * `personalizar` permite reemplazar proveedores antes de compilar, para lo que
 * de otra forma no se puede ejercitar: hoy, la verificación del token de Google,
 * que exige un token firmado por Google de verdad. Se sustituye ESE punto y
 * nada más, así el resto del camino (endpoint, guards, contexto de negocio,
 * base de datos) es el mismo que en producción.
 */
export async function crearAppDePruebas(
  tenantId: string = TENANT_ID_PRUEBA,
  personalizar?: (constructor: TestingModuleBuilder) => TestingModuleBuilder,
): Promise<AppDePruebas> {
  await asegurarBaseDeDatosDeTest();
  await correrMigracionesDeTest();

  const base = Test.createTestingModule({ imports: [AppModule] });
  const moduleRef = await (personalizar ? personalizar(base) : base).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  // Igual que en `src/main.ts`: el importador manda hasta 2.000 filas de una.
  app.useBodyParser('json', { limit: '2mb' });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, exceptionFactory: excepcionDeValidacionEnEspanol }),
  );
  app.useGlobalFilters(new ErrorDeNegocioFilter());
  await app.init();
  // LA API DE PRUEBAS ESCUCHA EN UN PUERTO PROPIO DE 127.0.0.1, UNA SOLA VEZ.
  //
  // Sin esto, supertest abre un puerto al azar PARA CADA PETICIÓN, en todas las
  // direcciones (`listen(0)`), le habla por `127.0.0.1:<ese puerto>` y lo cierra
  // al recibir la respuesta. El sistema operativo puede entregar un número que
  // otro programa ya tiene tomado en 127.0.0.1 (lo permite porque uno escucha
  // en todas las direcciones y el otro en una sola), y entonces la conexión le
  // llega al otro, que es el más específico. La prueba recibe la respuesta de
  // un programa ajeno: un 404, o un cuerpo que no es lo que esperaba.
  //
  // Pasó el 14-11-2026 corriendo los recorridos con varias sesiones abiertas
  // (cada una escucha en un par de puertos de 127.0.0.1): tres fallas en 1.555
  // pruebas, en archivos que nadie había tocado, y que al repetirlas pasaban.
  // Con un programa ocupando a propósito un cuarto de esos puertos fallaban 26
  // de las 34 pruebas de clientes.
  //
  // Escuchando de antemano en 127.0.0.1, supertest reusa este puerto y no abre
  // ninguno. Y nadie más puede tomar la misma dirección con el mismo puerto.
  await app.listen(0, '127.0.0.1');
  // `unref`: que el puerto abierto no mantenga vivo el proceso. Antes no había
  // nada escuchando entre una petición y otra, así que una suite que olvidara
  // `cerrarApp` igual terminaba; sin esto se quedaría colgada al final.
  app.getHttpServer().unref();
  await sembrarUsuarioDePruebas(app.get(DataSource));
  await sembrarCasaMatrizDePruebas(app.get(DataSource));

  return { app, http: crearClienteHttp(app, tenantId), tenantId };
}

/**
 * Trunca las tablas de negocio para aislar tests entre sí (`RESTART IDENTITY
 * CASCADE`: reinicia secuencias y arrastra dependientes por FK). Por defecto
 * trunca TODAS las tablas del schema `public` salvo `migrations`; se puede
 * pasar una lista explícita para limpiar solo un subconjunto (más rápido en
 * suites grandes que no tocan todos los módulos).
 */
export async function limpiarTablas(app: INestApplication, tablas?: string[]): Promise<void> {
  const dataSource = app.get(DataSource);
  const nombres =
    tablas ??
    (
      await dataSource.query<Array<{ tablename: string }>>(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'migrations'`,
      )
    ).map((fila) => fila.tablename);

  if (nombres.length === 0) {
    return;
  }
  const listado = nombres.map((nombre) => `"${nombre}"`).join(', ');
  await dataSource.query(`TRUNCATE TABLE ${listado} RESTART IDENTITY CASCADE`);
  // El plan, el estado y los módulos de cada negocio se recuerdan medio minuto
  // (lo leen los guards en cada pedido). El TRUNCATE los borra por detrás del
  // caché: sin olvidarlos, un test heredaría el negocio Pyme que sembró el
  // anterior y que ya no existe.
  app.get(VigenciaDelPlanCache, { strict: false }).olvidarTodo();
  // El TRUNCATE se lleva puesto al usuario de pruebas, así que hay que
  // resembrarlo: desde que `JwtStrategy` valida contra la base, un token de un
  // usuario que no existe es 401 y toda la suite se cae.
  await sembrarUsuarioDePruebas(dataSource);
  await sembrarCasaMatrizDePruebas(dataSource);
}

/**
 * Crea la configuración del tenant de pruebas.
 *
 * NO se llama desde `limpiarTablas` a propósito: sembrarla antes de CADA test
 * de TODAS las suites rompió `tenancy.e2e-spec`, que prueba justamente qué pasa
 * cuando un tenant no tiene configuración y además crea tenants propios. La
 * llama la suite que la necesita, y nada más.
 */
/*
 * `emiteConSii: true`: el negocio de pruebas SÍ emite.
 *
 * Desde que la emisión es por negocio y no de toda la instalación, un tenant
 * sin ese módulo encendido no emite nada, que es justo lo que buscamos en
 * producción. Para las suites que prueban el ciclo del DTE, el negocio tiene
 * que ser uno de los que emiten: si no, estarían comprobando el camino del que
 * todavía no contrató.
 */
export async function sembrarConfiguracionDePruebas(dataSource: DataSource): Promise<void> {
  await dataSource.query(
    `INSERT INTO tenancy_configuraciones
       (id, tenant_id, rubro, jsonb_terminologia, jsonb_colores, jsonb_modulos, moneda, jsonb_negocio)
     VALUES (
       '00000000-0000-4000-8000-0000000000c1', $1, 'generico',
       '{"terminoProducto":"Producto","terminoUnidad":"Unidad","terminoCliente":"Cliente","terminoVenta":"Venta","terminoRemito":"Remito"}'::jsonb,
       '{"primario":"#0070F3","secundario":"#00D4FF"}'::jsonb,
       '{"stockActivo":true,"usaRemitos":false,"usaProduccion":false,"emiteConSii":true}'::jsonb,
       'CLP', '{}'::jsonb
     )
     ON CONFLICT (id) DO NOTHING`,
    [TENANT_ID_PRUEBA],
  );
}

/**
 * Crea la casa matriz del tenant de pruebas.
 *
 * El TRUNCATE de `limpiarTablas` se la lleva puesta igual que al usuario, y sin
 * local no se puede escribir nada: la suite entera respondería 409
 * `SIN_SUCURSAL_ACTIVA`.
 */
export async function sembrarCasaMatrizDePruebas(dataSource: DataSource): Promise<void> {
  // Hay a lo más UNA casa matriz por tenant (índice único parcial). Si quedó
  // otra de una corrida anterior —o la creó una migración con id aleatorio— se
  // saca primero, porque el cliente HTTP manda un id fijo en `X-Sucursal`.
  await dataSource.query(
    `DELETE FROM tenancy_sucursales WHERE tenant_id = $2 AND es_casa_matriz AND id <> $1`,
    [SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA],
  );
  await dataSource.query(
    `INSERT INTO tenancy_sucursales (id, tenant_id, nombre, codigo_sii, direccion, es_casa_matriz, activa)
     VALUES ($1, $2, 'Casa matriz', NULL, NULL, true, true)
     ON CONFLICT (id) DO NOTHING`,
    [SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA],
  );
}

/**
 * Crea en la base el usuario con el que se firman los tokens de la suite.
 *
 * Antes no existía: el helper firmaba tokens de un `usuarioId` inventado y
 * andaba igual, porque la validación solo miraba la firma. Desde que
 * `JwtStrategy` consulta la base —para que desactivar a alguien le corte la
 * sesión de verdad— ese token pasó a ser inválido, que es exactamente lo que se
 * quería. El usuario se siembra como ADMIN para no cambiar lo que la suite
 * podía hacer hasta ahora; los tests que ejercitan permisos firman su propio
 * token con `firmarTokenDePruebas(tenantId, { esAdmin: false, modulos })`.
 */
export async function sembrarUsuarioDePruebas(dataSource: DataSource): Promise<void> {
  await dataSource.query(
    `INSERT INTO identidad_usuarios (id, tenant_id, username, nombre, email, password_hash, es_admin, activo, modulos_permitidos)
     VALUES ($1, $2, 'tester', 'Usuario de pruebas', NULL, 'no-se-usa', true, true, '[]'::jsonb)
     ON CONFLICT (id) DO NOTHING`,
    [USUARIO_ID_PRUEBA, TENANT_ID_PRUEBA],
  );
}

/**
 * LA CLAVE DE ADMINISTRADOR DEL USUARIO DE PRUEBAS. El usuario se siembra con
 * un hash que no corresponde a ninguna clave; las acciones que piden la clave
 * de un admin (desactivar o eliminar una cuenta, reabrir un cierre) la
 * necesitan de verdad. Va después de `limpiarTablas`, que vuelve a sembrar.
 */
export const CLAVE_DE_ADMIN_E2E = 'clave-de-admin-e2e';
let hashDeLaClaveDeAdmin: string | null = null;

export async function conClaveDeAdminE2E(app: INestApplication): Promise<void> {
  hashDeLaClaveDeAdmin ??= await app.get(BcryptHashService).hashear(CLAVE_DE_ADMIN_E2E);
  await app
    .get(DataSource)
    .query(`UPDATE identidad_usuarios SET password_hash = $1 WHERE id = $2`, [hashDeLaClaveDeAdmin, USUARIO_ID_PRUEBA]);
}

/**
 * Token de un usuario REAL con los permisos que se pidan.
 *
 * Desde que `JwtStrategy` lee `esAdmin` y `modulos` de la BASE, los claims del
 * token ya no deciden nada: firmar "soy cajero con el módulo ventas" sobre un
 * usuario que en la base es admin da un admin. Eso es exactamente lo que se
 * quería (sacarle un permiso a alguien tiene efecto ahora), y obliga a que los
 * tests de permisos creen el usuario de verdad.
 */
export async function tokenDeUsuarioCon(
  app: INestApplication,
  tenantId: string,
  permisos: { esAdmin?: boolean; modulos?: string[] } = {},
): Promise<string> {
  const dataSource = app.get(DataSource);
  const filas: Array<{ id: string }> = await dataSource.query(
    `INSERT INTO identidad_usuarios (id, tenant_id, username, nombre, email, password_hash, es_admin, activo, modulos_permitidos)
     VALUES (gen_random_uuid(), $1, $2, 'Usuario de pruebas', NULL, 'no-se-usa', $3, true, $4::jsonb)
     RETURNING id`,
    [
      tenantId,
      `u${Math.random().toString(36).slice(2, 10)}`,
      permisos.esAdmin ?? false,
      JSON.stringify(permisos.modulos ?? []),
    ],
  );
  return jwt.sign(
    { usuarioId: filas[0].id, tenantId, esAdmin: permisos.esAdmin ?? false, modulos: permisos.modulos ?? [] },
    JWT_SECRET_TEST,
    { expiresIn: '1h' },
  );
}

/**
 * Token de un administrador REAL de otro tenant.
 *
 * `firmarTokenDePruebas` sirve para el tenant por defecto, cuyo usuario se
 * siembra en `limpiarTablas`. Para un tenant creado dentro del test hace falta
 * un usuario que exista en ESE tenant: si no, `JwtStrategy` responde 401, y con
 * razón. Usa el `admin` que `OnTenantCreadoHandler` crea con el alta, y si no
 * está (tenants inventados a mano) siembra uno.
 */
export async function tokenDeAdminDe(app: INestApplication, tenantId: string): Promise<string> {
  const dataSource = app.get(DataSource);
  const filas: Array<{ id: string }> = await dataSource.query(
    `SELECT id FROM identidad_usuarios WHERE tenant_id = $1 AND es_admin = true AND activo = true LIMIT 1`,
    [tenantId],
  );
  let usuarioId = filas[0]?.id;
  if (!usuarioId) {
    const nuevos: Array<{ id: string }> = await dataSource.query(
      `INSERT INTO identidad_usuarios (id, tenant_id, username, nombre, email, password_hash, es_admin, activo, modulos_permitidos)
       VALUES (gen_random_uuid(), $1, 'tester', 'Usuario de pruebas', NULL, 'no-se-usa', true, true, '[]'::jsonb)
       RETURNING id`,
      [tenantId],
    );
    usuarioId = nuevos[0].id;
  }
  return jwt.sign(
    { usuarioId, tenantId, esAdmin: true, modulos: [] },
    JWT_SECRET_TEST,
    { expiresIn: '1h' },
  );
}

/**
 * Teardown completo: `app.close()` corre el ciclo de shutdown de Nest
 * (`onModuleDestroy` → `beforeApplicationShutdown` → `onApplicationShutdown`)
 * en todos los módulos, lo que: (a) cierra el `DataSource` de
 * `@nestjs/typeorm` (pool de conexiones a Postgres), y (b) hace que
 * `SchedulerOrchestrator` de `@nestjs/schedule` limpie los cron jobs
 * registrados (`FiscalCronsService`, `OutboxSchedulerService`) — no hace
 * falta `--forceExit` ni tocar `enableShutdownHooks()` (eso es solo para
 * señales POSIX en producción, no para un `app.close()` explícito como este).
 */
export async function cerrarApp(app: INestApplication): Promise<void> {
  await app.close();
}
