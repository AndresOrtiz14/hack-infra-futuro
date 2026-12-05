import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { cerrarApp, crearAppDePruebas } from './utils/app-de-pruebas';
import { TABLAS_DEL_SERVIDOR_DE_ANTES } from './fixtures/lo-que-lee-el-servidor-de-antes';

/**
 * LA SUBIDA ES SEGURA CON EL SERVIDOR DE ANTES ATENDIENDO (revisión del
 * 24-10-2026).
 *
 * Railway corre las migraciones mientras el servidor de antes sigue
 * atendiendo, hasta 300 segundos o para siempre si el nuevo no pasa el chequeo
 * de salud. Con la base ya migrada, cada tabla y columna que lee ese servidor
 * tiene que seguir ahí, y nada nuevo en sus tablas le puede exigir un dato que
 * él no manda. Desde este despliegue "el de antes" es el de la ola 4: lo que
 * leía solo el de origin/main (el salón, la comanda de la venta, el horario
 * del alcohol, las vistas de las recetas) sale en
 * `1787800000000-LoViejoSaleDespuesDeLaOlaCuatro`, y lo prueba
 * `limpieza-despues-de-la-ola-4.e2e-spec.ts`.
 */
describe('la subida con el servidor de antes atendiendo', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    const entorno = await crearAppDePruebas();
    app = entorno.app;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  it('cada tabla y columna que lee el servidor de antes sigue en la base', async () => {
    const filas: Array<{ tabla: string; columna: string }> = await dataSource.query(
      `SELECT table_name AS tabla, column_name AS columna FROM information_schema.columns WHERE table_schema = 'public'`,
    );
    const hay = new Set(filas.map((f) => `${f.tabla}.${f.columna}`));
    const faltan = Object.entries(TABLAS_DEL_SERVIDOR_DE_ANTES).flatMap(([tabla, columnas]) =>
      columnas
        .filter((columna) => !hay.has(`${tabla}.${columna}`))
        .map((columna) => `${tabla}.${columna}`),
    );
    expect(faltan).toEqual([]);
  });

  it('nada nuevo en sus tablas le exige un dato que él no manda', async () => {
    const filas: Array<{ tabla: string; columna: string }> = await dataSource.query(
      `SELECT c.table_name AS tabla, c.column_name AS columna
         FROM information_schema.columns c
         JOIN information_schema.tables t ON t.table_name = c.table_name AND t.table_schema = c.table_schema
        WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
          AND c.is_nullable = 'NO' AND c.column_default IS NULL AND c.is_identity = 'NO'`,
    );
    const exigidas = filas.filter(
      (f) =>
        TABLAS_DEL_SERVIDOR_DE_ANTES[f.tabla] !== undefined &&
        !TABLAS_DEL_SERVIDOR_DE_ANTES[f.tabla].includes(f.columna),
    );
    expect(exigidas).toEqual([]);
  });
});
