import { LockDeCron } from '@shared/infrastructure/nest/lock-de-cron';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';
import { CaducarAvisosCron } from './caducar-avisos.cron';

describe('CaducarAvisosCron', () => {
  const lock = { ejecutarSolo: (_n: string, fn: () => Promise<void>) => fn() } as unknown as LockDeCron;

  it('borra lo leído de hace más de 30 días', async () => {
    const caducar = jest.fn().mockResolvedValue(2);
    const repo = { caducarLeidasAntesDe: caducar } as unknown as NotificacionRepository;
    await new CaducarAvisosCron(repo, lock).manejar(new Date('2026-10-31T12:00:00Z'));
    expect(caducar).toHaveBeenCalledWith(new Date('2026-10-01T12:00:00Z'));
  });

  it('si falla no revienta el proceso', async () => {
    const repo = { caducarLeidasAntesDe: jest.fn().mockRejectedValue(new Error('base caída')) } as unknown as NotificacionRepository;
    await expect(new CaducarAvisosCron(repo, lock).manejar()).resolves.toBeUndefined();
  });
});
