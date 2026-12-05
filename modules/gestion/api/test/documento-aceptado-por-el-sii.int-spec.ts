import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DocumentoAceptadoPorElSiiPort } from '@modules/tenancy/domain/ports/documento-aceptado-por-el-sii.port';

/**
 * LO QUE LA FICHA DEL NEGOCIO LEE DEL DOCUMENTO ACEPTADO (F10 del 12-11): el
 * ambiente en que se timbró y el RUT emisor, para sellar "RUT confirmado" solo
 * con un documento de verdad. Contra Postgres porque es SQL a mano.
 */
describe('el documento aceptado, visto desde la ficha del negocio', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  async function documento(tenantId: string, ambiente: string | null): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO documentos_tributarios (id, tenant_id, tipo_dte, documento_origen_id, estado, folio, ambiente, datos_origen)
       VALUES ($1, $2, 33, gen_random_uuid(), 'aceptado', 10, $3,
               '{"emisor":{"rut":"76123456-0","razonSocial":"Almacén"}}'::jsonb)`,
      [id, tenantId, ambiente],
    );
    return id;
  }

  const buscar = (id: string) =>
    TenantContext.run(TENANT_ID_PRUEBA, () => app.get(DocumentoAceptadoPorElSiiPort).buscar(id));

  beforeAll(async () => {
    app = (await crearAppDePruebas()).app;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  it('trae el ambiente y el RUT emisor del documento', async () => {
    expect(await buscar(await documento(TENANT_ID_PRUEBA, 'produccion'))).toEqual({
      ambiente: 'produccion',
      rutEmisor: '76123456-0',
    });
    expect(await buscar(await documento(TENANT_ID_PRUEBA, null))).toEqual({ ambiente: null, rutEmisor: '76123456-0' });
  });

  it('el documento de otro negocio no se ve', async () => {
    expect(await buscar(await documento(randomUUID(), 'produccion'))).toBeNull();
  });
});
