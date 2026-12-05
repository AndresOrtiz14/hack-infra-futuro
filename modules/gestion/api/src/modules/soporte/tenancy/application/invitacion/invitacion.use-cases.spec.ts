import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryCodigoInvitacionRepository } from '../../infrastructure/persistence/in-memory/in-memory-codigo-invitacion.repository';
import { CodigoInvitacionAgotadoException, CodigoInvitacionNoEncontradoException } from '../../tenancy.exceptions';
import { CrearCodigoInvitacionUseCase } from './crear-codigo-invitacion.use-case';
import { CanjearCodigoInvitacionUseCase } from './canjear-codigo-invitacion.use-case';
import { DesactivarCodigoInvitacionUseCase } from './desactivar-codigo-invitacion.use-case';

describe('CódigoInvitación · casos de uso', () => {
  let repo: InMemoryCodigoInvitacionRepository;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    repo = new InMemoryCodigoInvitacionRepository();
    publisher = new InMemoryEventPublisher();
  });

  const crear = (usosMaximos = 2) =>
    new CrearCodigoInvitacionUseCase(repo).execute({ codigo: 'BIENVENIDA', usosMaximos });

  it('crea y canjea un código, publicando codigo-invitacion.canjeado', async () => {
    await crear(2);
    const { usosRestantes } = await new CanjearCodigoInvitacionUseCase(repo, publisher).execute({
      codigo: 'BIENVENIDA',
    });
    expect(usosRestantes).toBe(1);
    expect(publisher.nombres).toEqual(['codigo-invitacion.canjeado']);
  });

  it('se agota al superar los usos máximos', async () => {
    await crear(1);
    const uc = new CanjearCodigoInvitacionUseCase(repo, publisher);
    await uc.execute({ codigo: 'BIENVENIDA' });
    await expect(uc.execute({ codigo: 'BIENVENIDA' })).rejects.toThrow(CodigoInvitacionAgotadoException);
  });

  it('dos canjes CONCURRENTES del último uso: uno entra, el otro recibe "agotado" (P5, auditoría 24-08)', async () => {
    await crear(1);
    const uc = new CanjearCodigoInvitacionUseCase(repo, publisher);
    // Los dos leen la misma foto (usos = 0) antes de que ninguno escriba: es
    // exactamente la carrera del formulario de alta compartido. El consumo
    // atómico decide un solo ganador; con el leer-validar-guardar viejo
    // entraban los dos y este test fallaba.
    const resultados = await Promise.allSettled([
      uc.execute({ codigo: 'BIENVENIDA' }),
      uc.execute({ codigo: 'BIENVENIDA' }),
    ]);

    const exitos = resultados.filter((r) => r.status === 'fulfilled');
    const fracasos = resultados.filter((r) => r.status === 'rejected');
    expect(exitos).toHaveLength(1);
    expect(fracasos).toHaveLength(1);
    expect((fracasos[0]).reason).toBeInstanceOf(
      CodigoInvitacionAgotadoException,
    );
    expect((exitos[0] as PromiseFulfilledResult<{ usosRestantes: number }>).value.usosRestantes).toBe(0);
    // El contador dice la verdad: un canje, un uso.
    const final = await repo.buscarPorCodigo('BIENVENIDA');
    expect(final?.usos).toBe(1);
    expect(publisher.nombres).toEqual(['codigo-invitacion.canjeado']);
  });

  it('un código desactivado no se puede canjear', async () => {
    await crear(2);
    await new DesactivarCodigoInvitacionUseCase(repo).execute({ codigo: 'BIENVENIDA' });
    await expect(
      new CanjearCodigoInvitacionUseCase(repo, publisher).execute({ codigo: 'BIENVENIDA' }),
    ).rejects.toThrow();
  });

  it('lanza si el código no existe', async () => {
    await expect(
      new CanjearCodigoInvitacionUseCase(repo, publisher).execute({ codigo: 'NO-EXISTE' }),
    ).rejects.toThrow(CodigoInvitacionNoEncontradoException);
  });
});
