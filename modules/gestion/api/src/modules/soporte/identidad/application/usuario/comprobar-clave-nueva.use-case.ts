import { exigirClaveSegura } from '@shared/domain/politica-de-claves';
import { DirectorioDeNegociosPort } from '../ports/directorio-de-negocios.port';

export interface ComprobarClaveNuevaInput {
  clave: string;
  /** Con qué entra la persona que va a usar la clave. */
  username: string;
  /** El negocio, para no aceptar una clave que lleve su dirección. `null` = no se sabe. */
  negocioId: string | null;
}

/**
 * ¿SIRVE ESTA CLAVE NUEVA? Corta con `CLAVE_INSEGURA` (400) si no.
 *
 * La regla vive en `@shared/domain/politica-de-claves.ts`; esto solo junta lo
 * que la regla necesita y que identidad no tiene a mano: la dirección del
 * negocio, que es de tenancy.
 *
 * Se usa en todos los lugares donde se pone una clave nueva (crear un usuario,
 * el admin que le pone una a otro, cambiarse la propia, reponerla con el
 * enlace del correo) y en ninguno donde se escribe para entrar.
 *
 * Sin directorio (los tests que no lo necesitan) igual se comprueban las más
 * usadas y el nombre de usuario: lo único que se salta es la dirección.
 */
export class ComprobarClaveNuevaUseCase {
  constructor(private readonly negocios?: DirectorioDeNegociosPort) {}

  async execute(input: ComprobarClaveNuevaInput): Promise<void> {
    let subdominio: string | null = null;
    if (input.negocioId !== null && this.negocios !== undefined) {
      const [negocio] = await this.negocios.buscarPorIds([input.negocioId]);
      subdominio = negocio?.subdominio ?? null;
    }
    exigirClaveSegura(input.clave, { username: input.username, subdominio });
  }
}
