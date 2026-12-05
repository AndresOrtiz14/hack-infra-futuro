import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ConfiguracionTenant } from '../../domain/entities/configuracion-tenant.entity';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { ActualizarDatosNegocioUseCase } from './actualizar-datos-negocio.use-case';
import { ConfirmarRutConElSiiUseCase } from './confirmar-rut-con-el-sii.use-case';
import { ConsultarConfiguracionUseCase } from './consultar-configuracion.use-case';

const TENANT = '00000000-0000-4000-8000-000000000001';
const ACEPTADO = new Date('2026-08-08T14:30:00.000Z');
const MAS_TARDE = new Date('2026-09-01T10:00:00.000Z');

/**
 * CÓMO SABEMOS QUE UN RUT ES DE VERDAD.
 *
 * El dígito verificador solo prueba que el número está bien escrito: hay RUTs
 * bien formados que no son de nadie. La única prueba de existencia la da el
 * SII, porque los folios se piden para un RUT concreto y con el certificado
 * digital de ese contribuyente. Un documento aceptado no pudo salir de un RUT
 * inventado.
 */
describe('ConfirmarRutConElSiiUseCase', () => {
  let configuraciones: InMemoryConfiguracionTenantRepository;
  let confirmar: ConfirmarRutConElSiiUseCase;
  let actualizar: ActualizarDatosNegocioUseCase;

  const leer = () =>
    new ConsultarConfiguracionUseCase(configuraciones).execute({ tenantId: TENANT });

  beforeEach(async () => {
    configuraciones = new InMemoryConfiguracionTenantRepository();
    await configuraciones.guardar(
      ConfiguracionTenant.crear(UniqueEntityId.desde(TENANT), Rubro.ALMACEN),
    );
    confirmar = new ConfirmarRutConElSiiUseCase(configuraciones);
    actualizar = new ActualizarDatosNegocioUseCase(configuraciones);
  });

  const cargarRut = (rut: string) => actualizar.execute({ tenantId: TENANT, rut });

  it('un RUT recién cargado está declarado, no confirmado', async () => {
    await cargarRut('12.345.678-5');

    // Pasa el dígito verificador y aun así no lo damos por bueno: nadie del
    // lado del SII dijo todavía que ese contribuyente exista.
    expect((await leer())?.rutVerificadoEl).toBeNull();
  });

  it('queda confirmado el día que el SII acepta un documento', async () => {
    await cargarRut('12.345.678-5');

    await confirmar.execute({ tenantId: TENANT, cuando: ACEPTADO, origen: 'dte_aceptado' });

    expect((await leer())?.rutVerificadoEl).toBe(ACEPTADO.toISOString());
  });

  it('conserva la PRIMERA fecha: interesa desde cuándo está probado', async () => {
    await cargarRut('12.345.678-5');

    await confirmar.execute({ tenantId: TENANT, cuando: ACEPTADO, origen: 'dte_aceptado' });
    await confirmar.execute({ tenantId: TENANT, cuando: MAS_TARDE, origen: 'dte_aceptado' });

    expect((await leer())?.rutVerificadoEl).toBe(ACEPTADO.toISOString());
  });

  it('sin RUT cargado no hay nada que confirmar', async () => {
    await confirmar.execute({ tenantId: TENANT, cuando: ACEPTADO, origen: 'dte_aceptado' });

    expect((await leer())?.rutVerificadoEl).toBeNull();
  });

  it('CAMBIAR EL RUT BORRA LA CONFIRMACIÓN', async () => {
    await cargarRut('12.345.678-5');
    await confirmar.execute({ tenantId: TENANT, cuando: ACEPTADO, origen: 'dte_aceptado' });

    // Lo que el SII probó fue el RUT anterior. Arrastrar el sello a un número
    // nuevo sería decir que el SII confirmó algo que nunca vio.
    await cargarRut('21.284.604-K');

    expect((await leer())?.rutVerificadoEl).toBeNull();
  });

  it('reescribir el MISMO RUT con otro formato no borra nada', async () => {
    await cargarRut('12.345.678-5');
    await confirmar.execute({ tenantId: TENANT, cuando: ACEPTADO, origen: 'dte_aceptado' });

    // Es el mismo número, escrito sin puntos: el sello sigue valiendo.
    await cargarRut('123456785');

    expect((await leer())?.rutVerificadoEl).toBe(ACEPTADO.toISOString());
  });

  it('EL PADRÓN PÚBLICO PRUEBA MENOS que el documento aceptado, y no lo pisa', async () => {
    // El padrón dice que el RUT existe; el documento aceptado prueba además que
    // el negocio TIENE el certificado digital de ese contribuyente. Bajar la
    // prueba de nivel sería perder información.
    await cargarRut('12.345.678-5');
    await confirmar.execute({ tenantId: TENANT, cuando: ACEPTADO, origen: 'dte_aceptado' });

    await confirmar.execute({ tenantId: TENANT, cuando: MAS_TARDE, origen: 'padron_dte' });

    const c = await leer();
    expect(c?.rutVerificadoPor).toBe('dte_aceptado');
    expect(c?.rutVerificadoEl).toBe(ACEPTADO.toISOString());
  });

  it('UNA PRUEBA MÁS FUERTE SÍ pisa a una más débil', async () => {
    await cargarRut('12.345.678-5');
    await confirmar.execute({ tenantId: TENANT, cuando: ACEPTADO, origen: 'padron_dte' });

    await confirmar.execute({ tenantId: TENANT, cuando: MAS_TARDE, origen: 'dte_aceptado' });

    const c = await leer();
    expect(c?.rutVerificadoPor).toBe('dte_aceptado');
    expect(c?.rutVerificadoEl).toBe(MAS_TARDE.toISOString());
  });

  it('NO SELLA con un papel del SII que es de otro RUT', async () => {
    // Subir el archivo de folios de otra empresa no puede confirmar el RUT
    // propio. Es justamente el caso que hay que atajar.
    await cargarRut('12.345.678-5');

    const resultado = await confirmar.execute({
      tenantId: TENANT,
      cuando: ACEPTADO,
      origen: 'caf',
      rutDelDocumento: '21.284.604-K',
    });

    expect(resultado).toBe('rut_no_coincide');
    expect((await leer())?.rutVerificadoEl).toBeNull();
  });

  it('un tenant sin configuración no rompe el veredicto del SII', async () => {
    await expect(
      confirmar.execute({
        tenantId: '00000000-0000-4000-8000-0000000000ff',
        cuando: ACEPTADO,
        origen: 'dte_aceptado',
      }),
    ).resolves.toBe('sin_rut');
  });
});
