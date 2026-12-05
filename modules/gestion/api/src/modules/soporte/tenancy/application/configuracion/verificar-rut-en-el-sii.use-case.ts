import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { PadronDeContribuyentesPort } from '../../domain/ports/padron-de-contribuyentes.port';
import { ConfiguracionTenantNoEncontradaException } from '../../tenancy.exceptions';

/**
 * COMPROBAR EL RUT CONTRA EL SII, en el momento, sin esperar a emitir nada.
 *
 * El comerciante escribe su RUT y aprieta "Comprobar con el SII". Le
 * preguntamos al padrón público de contribuyentes autorizados a emitir
 * documentos electrónicos, que el SII publica abierto, y le devolvemos lo que
 * el SII sabe de ese número: si figura y con qué razón social.
 *
 * Hay TRES respuestas posibles y son tres cosas distintas:
 * - `figura`: el SII lo conoce. Queda el sello, con la razón social.
 * - `no_figura`: el SII no lo tiene entre los autorizados. NO quiere decir que
 *   el RUT no exista: un negocio que recién parte y todavía no pidió la
 *   autorización de facturación electrónica no está en ese padrón. Se avisa
 *   sin bloquear nada.
 * - `sin_respuesta`: no pudimos preguntar. No se cambia nada.
 */
export type ResultadoVerificacionRut = 'figura' | 'no_figura' | 'sin_respuesta';

export interface VerificarRutEnElSiiInput {
  tenantId: string;
  /** Cuándo se hizo la consulta. Se inyecta para que los tests no dependan del reloj. */
  ahora?: Date;
}

export interface VerificacionRutDTO {
  resultado: ResultadoVerificacionRut;
  /** El RUT que se consultó, o `null` si el negocio todavía no cargó ninguno. */
  rut: string | null;
  /** La razón social como la tiene el SII, cuando figura. */
  razonSocialSii: string | null;
  /**
   * `true` cuando el SII devuelve una razón social distinta de la que el
   * comerciante escribió. No es un error: puede tener nombre de fantasía
   * cargado por error en el campo legal. Pero hay que mostrárselo.
   */
  razonSocialDifiere: boolean;
}

export class VerificarRutEnElSiiUseCase {
  constructor(
    private readonly configuraciones: ConfiguracionTenantRepository,
    private readonly padron: PadronDeContribuyentesPort,
    /**
     * Opcional para los tests que solo miran el resultado. Con él, confirmar el
     * RUT avisa: es lo que hace que el negocio que estaba esperando se entere
     * sin tener la pantalla de configuración abierta.
     */
    private readonly publisher?: EventPublisher,
  ) {}

  async execute(input: VerificarRutEnElSiiInput): Promise<VerificacionRutDTO> {
    const configuracion = await this.configuraciones.buscarPorTenantId(
      UniqueEntityId.desde(input.tenantId),
    );
    if (configuracion == null) {
      throw new ConfiguracionTenantNoEncontradaException(input.tenantId);
    }

    const rut = configuracion.datosNegocio.rut;
    if (rut === null) {
      return { resultado: 'sin_respuesta', rut: null, razonSocialSii: null, razonSocialDifiere: false };
    }

    const datos = await this.padron.consultar(rut);
    if (datos === null) {
      // No se registra la consulta: no llegamos a preguntar, así que hay que
      // volver a intentar pronto y no dentro de una semana.
      return { resultado: 'sin_respuesta', rut, razonSocialSii: null, razonSocialDifiere: false };
    }

    const ahora = input.ahora ?? new Date();
    // SE ANOTA QUE PREGUNTAMOS, figure o no. Es lo que permite reconsultar solos
    // más adelante sin volver a preguntar todos los días.
    configuracion.registrarConsultaAlPadron(ahora);

    if (!datos.autorizado) {
      await this.configuraciones.guardar(configuracion);
      return { resultado: 'no_figura', rut, razonSocialSii: null, razonSocialDifiere: false };
    }

    configuracion.confirmarRutConElSii(ahora, 'padron_dte', datos.razonSocial);
    await this.configuraciones.guardar(configuracion);
    if (this.publisher !== undefined) {
      await this.publisher.publish(configuracion.pullDomainEvents());
    }

    const escrita = configuracion.datosNegocio.razonSocial;
    return {
      resultado: 'figura',
      rut,
      razonSocialSii: datos.razonSocial,
      razonSocialDifiere:
        escrita !== null && datos.razonSocial !== null && !esElMismoNombre(escrita, datos.razonSocial),
    };
  }
}

/**
 * SI LOS DOS NOMBRES SON EL MISMO.
 *
 * Se comparan las PALABRAS, sin importar el orden, y sin que mayúsculas, tildes
 * ni puntos cuenten. El orden importa por las personas naturales: el SII las
 * tiene como "PEREZ SOTO ROSA MARIA" y la gente escribe "Rosa Pérez Soto". Es
 * la misma persona, y marcarle una diferencia que no existe la manda a buscar
 * un problema que no tiene.
 *
 * En las empresas el orden no cambia nada, así que la misma regla sirve para
 * las dos: "Comercial Los Andes SpA" contra "COMERCIAL LOS ANDES SPA" es igual.
 */
function esElMismoNombre(a: string, b: string): boolean {
  // Sin puntos ni espacios: así "Comercial Los Andes S.p.A." y "COMERCIAL LOS
  // ANDES SPA" quedan idénticas, que es como se escriben las sociedades.
  if (pegado(a) === pegado(b)) return true;
  // Y si no, las mismas palabras en cualquier orden: así "Rosa María Pérez
  // Soto" y "PEREZ SOTO ROSA MARIA" son la misma persona.
  const unas = palabras(a);
  const otras = palabras(b);
  return unas.size === otras.size && [...unas].every((p) => otras.has(p));
}

function sinAdornos(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

function pegado(valor: string): string {
  return sinAdornos(valor).replace(/[^A-Z0-9]/g, '');
}

function palabras(valor: string): Set<string> {
  return new Set(
    sinAdornos(valor)
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim()
      .split(' ')
      .filter((p) => p !== ''),
  );
}
