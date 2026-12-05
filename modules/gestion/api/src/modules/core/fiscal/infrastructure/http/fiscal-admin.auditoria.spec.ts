import { AUDITAR_KEY, OpcionesDeAuditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { FiscalAdminController } from './fiscal-admin.controller';

/**
 * Re-auditoría del 19-10: pedir y cargar folios y cambiar el certificado son
 * trámites a nombre del negocio, y no quedaban en la bitácora.
 */
describe('los trámites con el SII desde Configuración quedan en la bitácora', () => {
  const opciones = (metodo: keyof FiscalAdminController) =>
    Reflect.getMetadata(AUDITAR_KEY, FiscalAdminController.prototype[metodo]) as OpcionesDeAuditar | undefined;

  it.each([
    ['pedirCaf', 'sii.folios-pedidos'],
    ['cargarCafManualEndpoint', 'sii.folios-cargados'],
    ['leerCertificado', 'sii.certificado'],
    ['guardarCertificado', 'sii.certificado'],
  ] as const)('%s se anota como %s', (metodo, que) => {
    expect(opciones(metodo)).toMatchObject({ que, accion: 'fiscal' });
  });

  it('la bitácora del certificado no guarda la contraseña ni el archivo', () => {
    const datos = opciones('leerCertificado')?.datos?.({
      params: {},
      body: { pfxBase64: 'QUJD', password: 'secreta' },
      respuesta: { id: 'c', rutTitular: '76.123.456-7', serie: 'AB', validoHasta: '2027-01-01' },
    });
    expect(JSON.stringify(datos)).not.toContain('secreta');
    expect(JSON.stringify(datos)).not.toContain('QUJD');
  });
});
