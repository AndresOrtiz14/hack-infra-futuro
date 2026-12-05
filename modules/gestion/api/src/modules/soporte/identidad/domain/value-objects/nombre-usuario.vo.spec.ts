import { NombreUsuarioInvalidoException } from '../../identidad.exceptions';
import { NombreUsuario } from './nombre-usuario.vo';

describe('NombreUsuario (RN-01: 3-30 chars, minúsculas/dígitos/._-)', () => {
  it('acepta un nombre válido con dígitos y separadores', () => {
    const username = NombreUsuario.crear('tomas_2004.cl-1');
    expect(username.valor).toBe('tomas_2004.cl-1');
    expect(username.toString()).toBe('tomas_2004.cl-1');
  });

  it('normaliza mayúsculas y espacios de borde antes de validar', () => {
    expect(NombreUsuario.crear('  Tomas  ').valor).toBe('tomas');
  });

  it('rechaza menos de 3 caracteres', () => {
    expect(() => NombreUsuario.crear('ab')).toThrow(NombreUsuarioInvalidoException);
  });

  it('rechaza más de 30 caracteres', () => {
    expect(() => NombreUsuario.crear('a'.repeat(31))).toThrow(NombreUsuarioInvalidoException);
    expect(NombreUsuario.crear('a'.repeat(30)).valor).toHaveLength(30);
  });

  it('rechaza caracteres fuera de [a-z0-9._-]', () => {
    expect(() => NombreUsuario.crear('tomás')).toThrow(NombreUsuarioInvalidoException);
    expect(() => NombreUsuario.crear('to mas')).toThrow(NombreUsuarioInvalidoException);
    expect(() => NombreUsuario.crear('tomas!')).toThrow(NombreUsuarioInvalidoException);
  });

  it('rechaza vacío', () => {
    expect(() => NombreUsuario.crear('')).toThrow(NombreUsuarioInvalidoException);
  });

  it('la excepción lleva code NOMBRE_USUARIO_INVALIDO', () => {
    let capturada: unknown;
    try {
      NombreUsuario.crear('!!');
    } catch (e) {
      capturada = e;
    }
    expect(capturada).toBeInstanceOf(NombreUsuarioInvalidoException);
    expect((capturada as NombreUsuarioInvalidoException).code).toBe('NOMBRE_USUARIO_INVALIDO');
  });

  it('igualdad estructural: mismo valor normalizado → iguales', () => {
    expect(NombreUsuario.crear('Tomas').equals(NombreUsuario.crear('tomas'))).toBe(true);
    expect(NombreUsuario.crear('tomas').equals(NombreUsuario.crear('danilo'))).toBe(false);
  });
});
