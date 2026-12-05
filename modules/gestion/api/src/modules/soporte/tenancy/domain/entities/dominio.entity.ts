import { Entity } from '@shared/domain/entity';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DominioInvalidoException } from '../../tenancy.exceptions';

interface DominioProps {
  hostname: string;
  esPrincipal: boolean;
}

/**
 * Entidad hija del agregado Tenant: un hostname que enruta hacia el tenant
 * (equivalente al `Domain` de django-tenants en la referencia).
 *
 * Los invariantes de la COLECCIÓN (mínimo 1, exactamente uno principal,
 * sin duplicados) los cuida la raíz Tenant; acá solo se valida el hostname.
 * Los mutadores `marcarComoPrincipal`/`quitarPrincipal` deben llamarse
 * únicamente desde la raíz.
 */
export class Dominio extends Entity<DominioProps> {
  private static readonly FORMATO =
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

  private constructor(props: DominioProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(hostname: string, esPrincipal: boolean): Dominio {
    return new Dominio({ hostname: Dominio.normalizar(hostname), esPrincipal });
  }

  static desdePersistencia(props: DominioProps, id: UniqueEntityId): Dominio {
    return new Dominio(props, id);
  }

  /** Normaliza y valida el hostname (minúsculas, labels con guiones internos). */
  static normalizar(raw: string): string {
    const hostname = (raw ?? '').trim().toLowerCase();
    if (hostname.length === 0 || hostname.length > 253 || !Dominio.FORMATO.test(hostname)) {
      throw new DominioInvalidoException(raw);
    }
    return hostname;
  }

  get hostname(): string {
    return this.props.hostname;
  }

  get esPrincipal(): boolean {
    return this.props.esPrincipal;
  }

  /** Solo la raíz Tenant debe llamarlo (mantiene "exactamente uno principal"). */
  marcarComoPrincipal(): void {
    this.props.esPrincipal = true;
  }

  /** Solo la raíz Tenant debe llamarlo. */
  quitarPrincipal(): void {
    this.props.esPrincipal = false;
  }
}
