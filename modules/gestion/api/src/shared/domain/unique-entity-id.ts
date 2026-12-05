import { createHash, randomUUID } from 'node:crypto';
import { IdInvalidoException } from '@shared/shared.exceptions';

/**
 * Identidad de entidades/agregados. UUID v4 generado en el dominio
 * (no dependemos de la base de datos para identidad).
 */
export class UniqueEntityId {
  private constructor(private readonly valor: string) {}

  static crear(): UniqueEntityId {
    return new UniqueEntityId(randomUUID());
  }

  /**
   * El MISMO id para la misma semilla, siempre.
   *
   * Sirve para que un reintento no cree un registro nuevo: si el wifi se cortó
   * y el mozo toca cobrar otra vez, el segundo intento llega con el mismo id y
   * la base lo reconoce como el mismo acto en vez de cobrar dos veces.
   *
   * Es un UUID armado con el hash de la semilla, con el formato de versión 5
   * para que sea un uuid válido en cualquier lado.
   */
  static derivado(semilla: string): UniqueEntityId {
    const hash = createHash('sha1').update(semilla).digest('hex');
    const uuid = [
      hash.slice(0, 8),
      hash.slice(8, 12),
      `5${hash.slice(13, 16)}`,
      ((parseInt(hash.slice(16, 18), 16) & 0x3f) | 0x80).toString(16) + hash.slice(18, 20),
      hash.slice(20, 32),
    ].join('-');
    return new UniqueEntityId(uuid);
  }

  /** Rehidrata un id existente (persistencia, requests). */
  static desde(valor: string): UniqueEntityId {
    if (typeof valor !== 'string' || valor.trim() === '') {
      throw new IdInvalidoException(valor);
    }
    return new UniqueEntityId(valor);
  }

  toString(): string {
    return this.valor;
  }

  equals(otro?: UniqueEntityId | null): boolean {
    return otro != null && this.valor === otro.toString();
  }
}
