import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ConfiguracionTenant } from '../../domain/entities/configuracion-tenant.entity';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { DatosDelPadron, PadronDeContribuyentesPort } from '../../domain/ports/padron-de-contribuyentes.port';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { ActualizarDatosNegocioUseCase } from './actualizar-datos-negocio.use-case';
import { ConsultarConfiguracionUseCase } from './consultar-configuracion.use-case';
import { VerificarRutEnElSiiUseCase } from './verificar-rut-en-el-sii.use-case';

const TENANT = '00000000-0000-4000-8000-000000000001';
const AHORA = new Date('2026-08-08T14:30:00.000Z');

/** Padrón de mentira: devuelve lo que cada test necesita, sin salir a la red. */
class PadronFalso extends PadronDeContribuyentesPort {
  constructor(private readonly respuesta: DatosDelPadron | null) {
    super();
  }
  async consultar(): Promise<DatosDelPadron | null> {
    return this.respuesta;
  }
}

const FIGURA: DatosDelPadron = {
  autorizado: true,
  razonSocial: 'COMERCIAL LOS ANDES SPA',
  documentosAutorizados: [33, 39, 61],
};
const NO_FIGURA: DatosDelPadron = { autorizado: false, razonSocial: null, documentosAutorizados: [] };

/**
 * COMPROBAR EL RUT ANTES DE EMITIR NADA.
 *
 * El SII publica abierto el padrón de contribuyentes autorizados a emitir
 * documentos electrónicos. Preguntarle es lo único que puede decir, en el
 * momento del alta, si ese número es de alguien de verdad.
 */
describe('VerificarRutEnElSiiUseCase', () => {
  let configuraciones: InMemoryConfiguracionTenantRepository;

  const leer = () =>
    new ConsultarConfiguracionUseCase(configuraciones).execute({ tenantId: TENANT });

  const verificarCon = (respuesta: DatosDelPadron | null) =>
    new VerificarRutEnElSiiUseCase(configuraciones, new PadronFalso(respuesta)).execute({
      tenantId: TENANT,
      ahora: AHORA,
    });

  beforeEach(async () => {
    configuraciones = new InMemoryConfiguracionTenantRepository();
    await configuraciones.guardar(
      ConfiguracionTenant.crear(UniqueEntityId.desde(TENANT), Rubro.ALMACEN),
    );
  });

  const cargar = (datos: { rut?: string; razonSocial?: string; tipoContribuyente?: 'persona' | 'empresa' }) =>
    new ActualizarDatosNegocioUseCase(configuraciones).execute({ tenantId: TENANT, ...datos });

  it('si el RUT figura en el SII, queda sellado con la razón social', async () => {
    await cargar({ rut: '76.123.456-0' });

    const resultado = await verificarCon(FIGURA);

    expect(resultado).toMatchObject({
      resultado: 'figura',
      razonSocialSii: 'COMERCIAL LOS ANDES SPA',
    });
    expect(await leer()).toMatchObject({
      rutVerificadoEl: AHORA.toISOString(),
      rutVerificadoPor: 'padron_dte',
      razonSocialSii: 'COMERCIAL LOS ANDES SPA',
    });
  });

  it('UN RUT BIEN ESCRITO QUE NO ES DE NADIE no queda sellado', async () => {
    // 12.345.678-5 pasa el dígito verificador. Es exactamente lo que la cuenta
    // del módulo 11 no puede atrapar, y lo que esta consulta sí.
    await cargar({ rut: '12.345.678-5' });

    expect(await verificarCon(NO_FIGURA)).toMatchObject({ resultado: 'no_figura' });
    expect((await leer())?.rutVerificadoEl).toBeNull();
  });

  it('si el SII no responde NO se inventa un veredicto', async () => {
    // "No pudimos preguntar" no es "no existe". Confundirlos mandaría al
    // comerciante a corregir un RUT que estaba bien.
    await cargar({ rut: '76.123.456-0' });

    expect(await verificarCon(null)).toMatchObject({ resultado: 'sin_respuesta' });
    expect((await leer())?.rutVerificadoEl).toBeNull();
  });

  it('avisa cuando la razón social escrita NO es la que tiene el SII', async () => {
    await cargar({ rut: '76.123.456-0', razonSocial: 'Almacén Doña Rosa' });

    expect(await verificarCon(FIGURA)).toMatchObject({ razonSocialDifiere: true });
  });

  it('mayúsculas, tildes y puntos NO cuentan como diferencia', async () => {
    // Nadie escribe la razón social igual que el SII, y marcarle una diferencia
    // que no existe lo manda a buscar un problema que no tiene.
    await cargar({ rut: '76.123.456-0', razonSocial: 'Comercial Los Andes S.p.A.' });

    expect(await verificarCon(FIGURA)).toMatchObject({ razonSocialDifiere: false });
  });

  /**
   * LA PERSONA NATURAL. El SII la tiene con los apellidos primero
   * ("PEREZ SOTO ROSA MARIA") y ella escribe su nombre como lo dice
   * ("Rosa Pérez Soto"). Es la misma persona.
   */
  describe('cuando el negocio es una persona y no una empresa', () => {
    const PERSONA: DatosDelPadron = {
      autorizado: true,
      razonSocial: 'PEREZ SOTO ROSA MARIA',
      documentosAutorizados: [33, 61],
    };

    it('el nombre al derecho y al revés es EL MISMO NOMBRE', async () => {
      await cargar({
        rut: '12.345.678-5',
        razonSocial: 'Rosa María Pérez Soto',
      });

      const resultado = await verificarCon(PERSONA);

      expect(resultado).toMatchObject({ resultado: 'figura', razonSocialDifiere: false });
    });

    it('pero un nombre DE VERDAD distinto sí se avisa', async () => {
      // Que el orden no importe no puede convertirse en que nada importe: si el
      // RUT es de otra persona, hay que decirlo.
      await cargar({ rut: '12.345.678-5', razonSocial: 'Juan González Díaz' });

      expect(await verificarCon(PERSONA)).toMatchObject({ razonSocialDifiere: true });
    });

    it('un nombre incompleto tampoco pasa por igual', async () => {
      await cargar({ rut: '12.345.678-5', razonSocial: 'Rosa Pérez' });

      expect(await verificarCon(PERSONA)).toMatchObject({ razonSocialDifiere: true });
    });
  });

  /**
   * EL QUE TODAVÍA NO FIGURA NO SE PUEDE QUEDAR COLGADO.
   *
   * Es el caso más común: alguien que recién parte pide la autorización de
   * facturación electrónica al SII y aparece semanas después. Que se anote la
   * consulta es lo que permite volver a preguntar solos, sin que él se acuerde.
   */
  describe('el que todavía no figura', () => {
    it('queda anotado que ya le preguntamos, para poder reconsultarlo solos', async () => {
      await cargar({ rut: '12.345.678-5' });

      await verificarCon(NO_FIGURA);

      expect((await leer())?.rutConsultadoEl).toBe(AHORA.toISOString());
    });

    it('si no pudimos ni preguntar, NO se anota: hay que reintentar pronto', async () => {
      // Anotarlo mandaría la reconsulta a una semana por un problema de red que
      // dura minutos.
      await cargar({ rut: '12.345.678-5' });

      await verificarCon(null);

      expect((await leer())?.rutConsultadoEl).toBeNull();
    });

    it('cambiar el RUT olvida que preguntamos: el número es otro', async () => {
      await cargar({ rut: '12.345.678-5' });
      await verificarCon(NO_FIGURA);

      await cargar({ rut: '76.123.456-0' });

      expect((await leer())?.rutConsultadoEl).toBeNull();
    });
  });

  it('sin RUT cargado no hay nada que preguntar', async () => {
    expect(await verificarCon(FIGURA)).toMatchObject({ resultado: 'sin_respuesta', rut: null });
  });
});
