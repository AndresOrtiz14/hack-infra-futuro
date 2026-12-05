import { PasswordHashVacioException } from '../../identidad.exceptions';
import { PasswordHash } from './password-hash.vo';

describe('PasswordHash (RN-03: VO opaco, nunca vacío)', () => {
  it('transporta el hash tal cual', () => {
    const hash = PasswordHash.crear('$argon2id$v=19$m=65536$abc');
    expect(hash.valor).toBe('$argon2id$v=19$m=65536$abc');
  });

  it('rechaza vacío y solo-espacios', () => {
    expect(() => PasswordHash.crear('')).toThrow(PasswordHashVacioException);
    expect(() => PasswordHash.crear('   ')).toThrow(PasswordHashVacioException);
  });

  it('toString() no filtra el hash (redactado para logs)', () => {
    expect(String(PasswordHash.crear('secreto-hash'))).toBe('[password-hash]');
  });

  it('igualdad estructural por valor', () => {
    expect(PasswordHash.crear('h1').equals(PasswordHash.crear('h1'))).toBe(true);
    expect(PasswordHash.crear('h1').equals(PasswordHash.crear('h2'))).toBe(false);
  });
});
