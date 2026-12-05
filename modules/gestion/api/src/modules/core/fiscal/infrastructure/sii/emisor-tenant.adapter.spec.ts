import { EmisorFiscal } from '../../domain/datos-dte-origen';
import { EmisorNoConfiguradoException } from '../../fiscal.exceptions';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { EmisorRepository } from '../../domain/repositories/emisor.repository';
import { EmisorTenantAdapter } from './emisor-tenant.adapter';

const DEL_SERVIDOR = { rut: '76123456-0', razonSocial: 'EMPRESA DEL SERVIDOR' } as EmisorFiscal;
const DEL_NEGOCIO = { rut: '78467868-7', razonSocial: 'GESTIO SPA' } as EmisorFiscal;

const repositorio = (emisor: EmisorFiscal | null) =>
  ({ buscar: jest.fn().mockResolvedValue(emisor) }) as unknown as EmisorRepository;

const respaldoDelEntorno = {
  obtenerEmisor: jest.fn().mockResolvedValue(DEL_SERVIDOR),
} as unknown as DatosEmisorPort;

/**
 * CON QUÉ RUT SALE EL DOCUMENTO.
 *
 * Es la pregunta más cara de todo el módulo: si sale con el RUT equivocado, el
 * documento igual se emite, el cliente igual lo recibe, y el problema aparece
 * semanas después ante el SII.
 *
 * Mientras el sistema atendía a un solo contribuyente, no tener datos fiscales
 * cargados se resolvía con el emisor de las variables de entorno. En un SaaS
 * con varios clientes eso es emitir A NOMBRE DE OTRO.
 */
describe('EmisorTenantAdapter', () => {
  const entornoOriginal = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = entornoOriginal;
  });

  it('usa los datos fiscales del negocio', async () => {
    process.env.NODE_ENV = 'production';
    const adapter = new EmisorTenantAdapter(repositorio(DEL_NEGOCIO), respaldoDelEntorno);

    expect(await adapter.obtenerEmisor()).toEqual(DEL_NEGOCIO);
  });

  it('EN PRODUCCIÓN, SIN DATOS CARGADOS, FALLA', async () => {
    // No emite con el emisor del servidor: eso pondría el RUT de otro
    // contribuyente en el documento, y saldría igual.
    process.env.NODE_ENV = 'production';
    const adapter = new EmisorTenantAdapter(repositorio(null), respaldoDelEntorno);

    await expect(adapter.obtenerEmisor()).rejects.toThrow(EmisorNoConfiguradoException);
  });

  it('fuera de producción sigue el respaldo, para la demo local', async () => {
    process.env.NODE_ENV = 'test';
    const adapter = new EmisorTenantAdapter(repositorio(null), respaldoDelEntorno);

    expect(await adapter.obtenerEmisor()).toEqual(DEL_SERVIDOR);
  });
});
