import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';
import { TenantNoEncontradoException, SubdominioNoDisponibleException } from '../../tenancy.exceptions';
import { DOMINIO_BASE } from './registrar-tenant.use-case';

export interface CambiarSubdominioTenantInput {
  tenantId: string;
  /** El nuevo, sin el dominio: `donclaudiominimarket`, no la dirección entera. */
  subdominio: string;
}

export interface CambiarSubdominioTenantOutput {
  /** La dirección nueva, para poder mostrarla y para que el front redirija. */
  hostname: string;
}

/**
 * CAMBIARLE LA DIRECCIÓN A UN NEGOCIO.
 *
 * Es lo que hace falta cuando un negocio se renombra: pasa de
 * `minimarket.higestio.com` a `donclaudiominimarket.higestio.com` sin que se
 * mueva nada de lo que tiene adentro, porque todo cuelga de su identificador y
 * no de su nombre.
 *
 * LA ALTERNATIVA ERA MUCHO PEOR. Crear una empresa nueva y copiarle los datos
 * significa identificador nuevo, y entonces hay que copiar producto por
 * producto y movimiento por movimiento; lo que quede sin copiar no avisa, solo
 * falta. Renombrar no copia nada.
 *
 * DOS COSAS QUE SE ROMPEN, y hay que decirlas antes de hacerlo:
 *
 * 1. La dirección vieja deja de existir. Quien la tenga guardada recibe "no
 *    encontramos esa empresa", que es el mensaje correcto pero igual de
 *    incómodo.
 * 2. Los enlaces de correos ya enviados (verificar el correo, recuperar la
 *    clave) apuntan a la dirección vieja y dejan de funcionar. Los tokens
 *    siguen vivos: hay que pedirlos de nuevo desde la dirección nueva.
 */
export class CambiarSubdominioTenantUseCase {
  constructor(private readonly tenants: TenantRepository) {}

  async execute(input: CambiarSubdominioTenantInput): Promise<CambiarSubdominioTenantOutput> {
    const tenant = await this.tenants.buscarPorId(UniqueEntityId.desde(input.tenantId));
    if (tenant == null) {
      throw new TenantNoEncontradoException(input.tenantId);
    }

    // Valida formato y palabras reservadas, y normaliza a minúsculas: quien
    // escriba "DonClaudioMinimarket" termina en `donclaudiominimarket`.
    const nuevo = Subdominio.crear(input.subdominio);
    const hostname = `${nuevo.valor}.${DOMINIO_BASE}`;

    // Pedir el mismo que ya tiene no es un error: es una repetición del pedido
    // (un botón apretado dos veces) y contestar que "está tomado" cuando el que
    // lo tiene es él mismo sería mentirle.
    if (nuevo.valor !== tenant.subdominio.valor && (await this.tenants.existeSubdominio(nuevo))) {
      throw new SubdominioNoDisponibleException(nuevo.valor);
    }

    tenant.cambiarSubdominio(nuevo, hostname);
    await this.tenants.guardar(tenant);
    return { hostname };
  }
}
