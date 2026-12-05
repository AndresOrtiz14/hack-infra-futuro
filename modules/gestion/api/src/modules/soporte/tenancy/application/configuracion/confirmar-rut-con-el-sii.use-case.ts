import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { normalizarRut, type OrigenVerificacionRut } from '../../domain/entities/configuracion-tenant.entity';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';

/**
 * DEJA CONSTANCIA DE QUE EL RUT DEL NEGOCIO ES REAL.
 *
 * El dígito verificador solo prueba que el número está bien escrito: 12.345.678-5
 * cumple la regla y no es de nadie. La única prueba de que un RUT existe y es de
 * este negocio la da el propio SII, porque los folios se piden para un RUT
 * concreto con el certificado digital de ese contribuyente. Un documento
 * aceptado no puede venir de un RUT inventado.
 *
 * Por eso esto NO se llama desde una pantalla: lo dispara el veredicto del SII.
 *
 * Es silencioso a propósito. Si el negocio todavía no cargó su RUT, o si ya
 * estaba confirmado, no hay nada que hacer y tampoco hay error que reportar: el
 * único trabajo es el sello, y el sello ya está puesto.
 */
export interface ConfirmarRutConElSiiInput {
  tenantId: string;
  /** Cuándo lo aceptó el SII. Se conserva la primera vez, no la última. */
  cuando: Date;
  /** Qué prueba es. Ver `OrigenVerificacionRut` en el agregado. */
  origen: OrigenVerificacionRut;
  /**
   * El RUT que trae el papel del SII, cuando el papel lo dice (el archivo de
   * folios lo trae). Si no es el RUT del negocio, NO se sella: significa que
   * subieron el archivo de otra empresa, y sellar sería confirmar lo que no es.
   */
  rutDelDocumento?: string | null;
  /** La razón social que trae el papel del SII, si la trae. */
  razonSocialSii?: string | null;
}

/** Qué pasó con el sello. Le sirve a quien llama para poder avisar. */
export type ResultadoConfirmacion = 'sellado' | 'ya_estaba' | 'rut_no_coincide' | 'sin_rut';

export class ConfirmarRutConElSiiUseCase {
  constructor(
    private readonly configuraciones: ConfiguracionTenantRepository,
    /**
     * Opcional para los tests que solo miran el resultado. Con él, la primera
     * confirmación avisa, venga del archivo de folios o del documento aceptado
     * — igual que la consulta al padrón. Sin esto, el aviso salía por un camino
     * de los tres y no por los otros dos.
     */
    private readonly publisher?: EventPublisher,
  ) {}

  async execute(input: ConfirmarRutConElSiiInput): Promise<ResultadoConfirmacion> {
    const configuracion = await this.configuraciones.buscarPorTenantId(
      UniqueEntityId.desde(input.tenantId),
    );
    // Sin configuración no hay a quién sellarle nada. No es un error del SII ni
    // del negocio: es un tenant que todavía no terminó de nacer.
    if (configuracion == null) return 'sin_rut';

    const rutDelNegocio = configuracion.datosNegocio.rut;
    if (rutDelNegocio === null) return 'sin_rut';

    if (
      input.rutDelDocumento != null &&
      normalizar(input.rutDelDocumento) !== normalizar(rutDelNegocio)
    ) {
      return 'rut_no_coincide';
    }

    const antes = configuracion.datosNegocio;
    configuracion.confirmarRutConElSii(input.cuando, input.origen, input.razonSocialSii ?? null);
    // Solo se escribe si algo cambió: un negocio que emite cien documentos al
    // día no tiene por qué reescribir su configuración cien veces.
    const ahora = configuracion.datosNegocio;
    if (
      ahora.rutVerificadoEl === antes.rutVerificadoEl &&
      ahora.rutVerificadoPor === antes.rutVerificadoPor &&
      ahora.razonSocialSii === antes.razonSocialSii
    ) {
      return 'ya_estaba';
    }

    await this.configuraciones.guardar(configuracion);
    if (this.publisher !== undefined) {
      await this.publisher.publish(configuracion.pullDomainEvents());
    }
    return 'sellado';
  }
}

/** Los dos RUTs se comparan en la misma forma: sin puntos, con guion, K en mayúscula. */
function normalizar(valor: string): string | null {
  return normalizarRut(valor);
}
