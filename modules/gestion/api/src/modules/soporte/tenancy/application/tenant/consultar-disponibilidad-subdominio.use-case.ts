import { SubdominioInvalidoException, SubdominioReservadoException } from '../../tenancy.exceptions';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';
import { TenantRepository } from '../../domain/repositories/tenant.repository';

/**
 * Por qué no se puede usar esa dirección, o que sí se puede.
 *
 * Son cuatro cosas distintas y el que se está registrando necesita saber cuál
 * le tocó: `tomado` se arregla eligiendo otra, `invalido` se arregla borrando
 * el carácter raro, y `reservado` no se arregla de ninguna manera.
 */
export type DisponibilidadSubdominio = 'libre' | 'tomado' | 'reservado' | 'invalido';

/**
 * ¿ESTÁ LIBRE ESTA DIRECCIÓN?
 *
 * Antes el registro lo averiguaba preguntando si existía un negocio con ese
 * subdominio: si no existía, daba por hecho que estaba libre. Pero hay
 * direcciones que no pertenecen a nadie Y TAMPOCO se pueden usar, porque las
 * ocupa la plataforma (`www`, `api`, `admin`, `demo`). Con la pregunta vieja el
 * formulario decía "vas a entrar por esta dirección", la persona terminaba de
 * llenar todo, y recién al apretar el botón se enteraba de que no.
 *
 * Es de solo lectura y pública a propósito: se llama mientras se escribe, sin
 * haber creado nada todavía. Por eso NO dice de quién es la dirección tomada,
 * solo que lo está: cualquiera podría barrer nombres desde afuera.
 */
export class ConsultarDisponibilidadSubdominioUseCase {
  constructor(private readonly tenants: TenantRepository) {}

  async execute(raw: string): Promise<{ subdominio: string; estado: DisponibilidadSubdominio }> {
    const normalizado = (raw ?? '').trim().toLowerCase();
    let subdominio: Subdominio;
    try {
      subdominio = Subdominio.crear(normalizado);
    } catch (error) {
      if (error instanceof SubdominioReservadoException) {
        return { subdominio: normalizado, estado: 'reservado' };
      }
      if (error instanceof SubdominioInvalidoException) {
        return { subdominio: normalizado, estado: 'invalido' };
      }
      throw error;
    }
    const tomado = await this.tenants.existeSubdominio(subdominio);
    return { subdominio: subdominio.valor, estado: tomado ? 'tomado' : 'libre' };
  }
}
