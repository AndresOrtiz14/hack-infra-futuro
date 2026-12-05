import { ValueObject } from '@shared/domain/value-object';
import { SubdominioInvalidoException, SubdominioReservadoException } from '../../tenancy.exceptions';

interface SubdominioProps {
  valor: string;
}

/**
 * Subdominios que no pueden usarse como tenant porque los ocupa (u ocupará)
 * la plataforma: infraestructura, marketing y marcas propias.
 */
export const SUBDOMINIOS_RESERVADOS: readonly string[] = [
  'www',
  'api',
  'admin',
  'app',
  'mail',
  'demo',
  'publico',
  'static',
  'assets',
  'sucy',
  'gestio',
  'higestio',
  // El sistema de restaurant (restaurant.higestio.com), servido aparte por un Worker de Cloudflare.
  'restaurant',
  'smtp',
  'ftp',
  'test',
  'staging',
  'soporte',
  'blog',
  'docs',
  // Los que ya son de la plataforma en el servidor (13-11-2026).
  'servidor',
  'panel',
  'facturas',
  'crm',
  'club',
  'mostrador',
  // Los que sirven para hacerse pasar por HiGestio, el SII o la pasarela: con
  // el comodín `*.higestio.com` cualquiera los registraba y quedaba con una
  // dirección creíble para pedir claves o pagos.
  'login',
  'entrar',
  'pagos',
  'pago',
  'seguridad',
  'ayuda',
  'cuenta',
  'cuentas',
  'sii',
  'flow',
];

/**
 * Subdominio del tenant ('empresa' en empresa.higestio.com).
 *
 * Reglas (RN-02/RN-03): minúsculas, dígitos y guiones INTERNOS (no al
 * principio ni al final), 3 a 40 caracteres, y fuera de la lista de
 * reservados. Se normaliza a minúsculas (mismo criterio que
 * `normalizar_subdominio` de la referencia Django).
 *
 * La UNICIDAD entre tenants no es de este VO: la garantiza el repositorio
 * (`TenantRepository.existeSubdominio`, RN-04).
 */
export class Subdominio extends ValueObject<SubdominioProps> {
  private static readonly FORMATO = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

  private constructor(props: SubdominioProps) {
    super(props);
  }

  static crear(raw: string): Subdominio {
    const valor = (raw ?? '').trim().toLowerCase();
    if (valor.length < 3 || valor.length > 40 || !Subdominio.FORMATO.test(valor)) {
      throw new SubdominioInvalidoException(raw);
    }
    if (SUBDOMINIOS_RESERVADOS.includes(valor)) {
      throw new SubdominioReservadoException(valor);
    }
    return new Subdominio({ valor });
  }

  get valor(): string {
    return this.props.valor;
  }

  override toString(): string {
    return this.props.valor;
  }
}
