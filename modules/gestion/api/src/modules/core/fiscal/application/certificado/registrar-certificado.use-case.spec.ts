import {
  CertificadoSubidoVencidoException,
  CertificadoVenceAntesQueElVigenteException,
} from '../../fiscal.exceptions';
import { InMemoryCertificadoRepository } from '../../infrastructure/persistence/in-memory/in-memory-certificado.repository';
import { RegistrarCertificadoUseCase } from './registrar-certificado.use-case';

/**
 * CARGAR EL CERTIFICADO ESCRIBIENDO SUS DATOS revisa lo mismo que subiendo el
 * archivo: uno vencido no se carga, y uno que vence antes que el vigente
 * (casi siempre el viejo) pide confirmarlo. Antes esta ruta dejaba pasar los
 * dos y el certificado bueno quedaba pisado.
 */
describe('RegistrarCertificadoUseCase', () => {
  const ahora = new Date('2026-10-23T12:00:00.000Z');
  let certificados: InMemoryCertificadoRepository;
  let registrar: RegistrarCertificadoUseCase;

  beforeEach(() => {
    certificados = new InMemoryCertificadoRepository();
    registrar = new RegistrarCertificadoUseCase(certificados);
  });

  const datos = (vence: string, reemplazarAunqueVenzaAntes?: boolean) => ({
    rutContribuyente: '76.123.456-0',
    serie: 'SERIE-1',
    notValidAfter: new Date(vence),
    reemplazarAunqueVenzaAntes,
  });

  it('carga uno vigente', async () => {
    await expect(registrar.execute(datos('2028-01-01T00:00:00.000Z'), ahora)).resolves.toEqual(expect.any(String));
  });

  it('no carga uno vencido', async () => {
    await expect(registrar.execute(datos('2026-10-20T00:00:00.000Z'), ahora)).rejects.toBeInstanceOf(
      CertificadoSubidoVencidoException,
    );
  });

  it('uno que vence antes que el vigente pide confirmarlo, y confirmado se carga', async () => {
    await registrar.execute(datos('2028-01-01T00:00:00.000Z'), ahora);

    await expect(registrar.execute(datos('2027-01-01T00:00:00.000Z'), ahora)).rejects.toBeInstanceOf(
      CertificadoVenceAntesQueElVigenteException,
    );
    await expect(registrar.execute(datos('2027-01-01T00:00:00.000Z', true), ahora)).resolves.toEqual(expect.any(String));
  });
});
