import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { normalizarRut, type TipoContribuyente } from '../../domain/entities/configuracion-tenant.entity';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { ConfiguracionTenantNoEncontradaException, SoloElDuenoCambiaElCorreoException } from '../../tenancy.exceptions';
import { DuenoDelNegocioPort } from '../ports/dueno-del-negocio.port';

/**
 * Los datos del local que se imprimen en el ticket, y el logo.
 *
 * NO son los datos fiscales del emisor: esos viven en `fiscal` y solo los tiene
 * quien emite al SII. Estos los necesita CUALQUIER comercio, emita o no: el
 * ticket salía con el nombre de la empresa y nada más, así que el cliente que
 * quería cambiar algo no sabía a qué local volver ni a qué teléfono llamar.
 *
 * Convención de siempre: ausente = no se toca; vacío o `null` borra ese dato.
 */
export interface ActualizarDatosNegocioInput {
  tenantId: string;
  nombreFantasia?: string | null;
  direccion?: string | null;
  telefono?: string | null;
  mensajePie?: string | null;
  /** RUT del negocio, escrito como sea; se valida y se normaliza. */
  rut?: string | null;
  tipoContribuyente?: TipoContribuyente | null;
  razonSocial?: string | null;
  giro?: string | null;
  email?: string | null;
  /**
   * El logo, como data URI (`data:image/png;base64,...`) o `null` para sacarlo.
   * Va embebido y no como archivo subido: es una imagen chica que se imprime en
   * blanco y negro en papel térmico, y montar almacenamiento de archivos para
   * eso sería mucho más de lo que el problema pide.
   */
  logo?: string | null;
  /** Quien hace el cambio (el de la sesión): el correo del negocio lo cambia solo el dueño. */
  actorId?: string | null;
}

/** Tope del logo: 200 KB de data URI. Más que eso no mejora un papel de 80 mm y engorda cada respuesta de configuración. */
export const LOGO_MAX_CARACTERES = 200_000;

export class ActualizarDatosNegocioUseCase {
  constructor(
    private readonly configuraciones: ConfiguracionTenantRepository,
    /**
     * Opcional para no romper a quien ya lo construía con un solo repositorio
     * (los tests, sobre todo). Sin él, el RUT del negocio se guarda igual y lo
     * único que no pasa es la sincronización con la ficha comercial.
     */
    private readonly tenants?: TenantRepository,
    /** Opcional por lo mismo: sin él no se revisa quién cambia el correo. */
    private readonly dueno?: DuenoDelNegocioPort,
  ) {}

  async execute(input: ActualizarDatosNegocioInput): Promise<void> {
    const configuracion = await this.configuraciones.buscarPorTenantId(
      UniqueEntityId.desde(input.tenantId),
    );
    if (configuracion == null) {
      throw new ConfiguracionTenantNoEncontradaException(input.tenantId);
    }

    // EL CORREO DEL NEGOCIO LO CAMBIA SOLO EL DUEÑO (19-10-2026): es con el que
    // se recupera su cuenta y al que llegan los avisos del plan y del SII. Solo
    // cuenta si de verdad cambia: la pantalla manda todos los datos juntos.
    const correoActual = (configuracion.datosNegocio.email ?? '').trim().toLowerCase();
    const correoNuevo = input.email === undefined ? correoActual : (input.email ?? '').trim().toLowerCase();
    if (
      correoNuevo !== correoActual &&
      this.dueno !== undefined &&
      input.actorId &&
      !(await this.dueno.puedeTocarLoDelDueno(input.actorId))
    ) {
      throw new SoloElDuenoCambiaElCorreoException();
    }

    // EL RUT SE VALIDA ACÁ, con dígito verificador. Uno mal tipeado no se nota
    // hasta que el SII rechaza el sobre entero, semanas después y con un error
    // que no dice qué campo estaba mal.
    // Se valida la forma NORMALIZADA, que es la que el agregado va a guardar:
    // el RUT llega escrito de cinco maneras distintas (con puntos, sin guion,
    // con la k en minúscula) y todas son el mismo número. Validar el texto
    // crudo rechazaba escrituras que el propio dominio da por buenas.
    if (input.rut !== undefined && input.rut !== null && input.rut.trim() !== '') {
      Rut.crear(normalizarRut(input.rut) ?? input.rut);
    }

    configuracion.actualizarDatosNegocio({
      nombreFantasia: input.nombreFantasia,
      direccion: input.direccion,
      telefono: input.telefono,
      mensajePie: input.mensajePie,
      rut: input.rut,
      tipoContribuyente: input.tipoContribuyente,
      razonSocial: input.razonSocial,
      giro: input.giro,
      email: input.email,
    });
    if (input.logo !== undefined) {
      configuracion.asignarLogo(input.logo);
    }

    await this.configuraciones.guardar(configuracion);

    // EL RUT VIVE EN DOS LADOS y tiene que decir lo mismo: acá lo corrige el
    // comerciante, y en la ficha comercial quedó lo que se escribió al dar de
    // alta la cuenta. Sin esto, el contrato queda a nombre de un RUT y los
    // documentos a nombre de otro.
    if (this.tenants !== undefined && input.rut !== undefined) {
      const tenant = await this.tenants.buscarPorId(UniqueEntityId.desde(input.tenantId));
      if (tenant !== null) {
        const nuevo = configuracion.datosNegocio.rut;
        tenant.actualizarRut(nuevo === null ? null : Rut.crear(nuevo));
        await this.tenants.guardar(tenant);
      }
    }
  }
}
