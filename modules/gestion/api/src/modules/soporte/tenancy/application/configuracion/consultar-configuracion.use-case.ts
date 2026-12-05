import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ModulosTenant, Terminologia } from '../../domain/entities/configuracion-tenant.entity';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { CATALOGO_MODULOS, moduloDelCatalogo, planAlcanza } from '@shared/domain/catalogo-modulos';

export interface ConsultarConfiguracionInput {
  tenantId: string;
}

export interface ConfiguracionDTO {
  tenantId: string;
  rubro: string;
  terminologia: Readonly<Terminologia>;
  colorPrimario: string;
  colorSecundario: string;
  modulos: Readonly<ModulosTenant>;
  /**
   * Las claves del catálogo encendidas. Es lo que el front usa para armar el
   * menú: un módulo apagado no tiene por qué ocupar un lugar en la barra.
   *
   * Solo las que el PLAN alcanza (24-10-2026): el servidor ya no deja entrar a
   * un módulo fuera del plan, y uno que quedó encendido de antes (el negocio
   * que bajó de Pyme a Inicio) aparecía en el menú para fallar al tocarlo. Lo
   * guardado no se toca: si vuelve a Pyme, lo tiene encendido como lo dejó.
   */
  modulosActivos: string[];
  /** `al_entregar` o `con_guia`: cuándo sale la mercadería y cuándo el documento. */
  circuitoDespacho: string;
  /** Si cada compra recalcula sola el costo del producto. */
  elCostoLoActualizaLaCompra: boolean;
  /** 'peso', 'precio' o `null` si el negocio no pesa. */
  formatoBalanza: string | null;
  /** Cuántos dígitos fijos trae la etiqueta antes del producto: 2 o 1. */
  prefijoBalanza: number;
  /** Hasta qué % de descuento a mano no se pide la clave de un administrador. `null` = sin tope. */
  topeDescuentoManual: number | null;
  /** La caja con banco y tarjetas (`true`) o la simple. Era el módulo "Caja completa". */
  cajaConBanco: boolean;
  /** A qué hora termina el día del negocio ('HH:MM'). '00:00' = a medianoche. */
  horaFinDelDia: string;
  logo: string | null;
  /** Datos del local para el ticket. Ver `ActualizarDatosNegocioUseCase`. */
  nombreFantasia: string | null;
  direccionNegocio: string | null;
  telefonoNegocio: string | null;
  mensajePieTicket: string | null;
  /**
   * La identidad tributaria del negocio. Va en la configuración y no en fiscal
   * porque la necesita cualquier comercio desde el primer día, emita o no al
   * SII: para el contrato, para el ticket, y para no volver a pedirla cuando
   * llegue el momento de emitir.
   */
  rutNegocio: string | null;
  tipoContribuyente: string | null;
  razonSocial: string | null;
  giroNegocio: string | null;
  emailNegocio: string | null;
  /**
   * Cuándo el SII confirmó que ese RUT existe y es de este negocio (ISO), o
   * `null` si todavía es solo un dato declarado. El dígito verificador prueba
   * que está bien escrito, no que sea de alguien: la prueba real es que el SII
   * haya aceptado un documento emitido con ese RUT y su certificado digital.
   */
  rutVerificadoEl: string | null;
  /**
   * Qué prueba es: `padron_dte` (figura en el padrón público del SII), `caf`
   * (el archivo de folios firmado por el SII dice ese RUT) o `dte_aceptado`
   * (el SII aceptó un documento firmado con su certificado digital). Cada una
   * prueba más que la anterior y la pantalla lo dice distinto.
   */
  rutVerificadoPor: string | null;
  /**
   * Cuándo le preguntamos al SII por última vez, figure o no. Le sirve a la
   * pantalla para decir "lo revisamos el ..." en vez de dejar al que todavía no
   * figura pensando que nadie está mirando.
   */
  rutConsultadoEl: string | null;
  /** La razón social como la tiene el SII, cuando alguna consulta la trajo. */
  razonSocialSii: string | null;
  /**
   * Lo que contestó a las preguntas del alta (Sí o No a cada una), o `null` si
   * no pasó por ellas. El Resumen lo usa para no dejar descartar la emisión al
   * que dijo que emite con HiGestio.
   */
  respuestasDelAlta: Record<string, boolean> | null;
  moneda: string;
}

export class ConsultarConfiguracionUseCase {
  constructor(
    private readonly configuraciones: ConfiguracionTenantRepository,
    /** Para el plan. Sin él (o sin el negocio en la tabla) no se filtra nada, como antes. */
    private readonly tenants?: TenantRepository,
  ) {}

  async execute(input: ConsultarConfiguracionInput): Promise<ConfiguracionDTO | null> {
    const c = await this.configuraciones.buscarPorTenantId(UniqueEntityId.desde(input.tenantId));
    if (c == null) {
      return null;
    }
    const tenant = (await this.tenants?.buscarPorId(UniqueEntityId.desde(input.tenantId))) ?? null;
    const plan = tenant?.plan.codigo ?? null;
    // Los que no se apagan (la Bitácora, desde el 24-10-2026) van siempre,
    // estén o no en la lista guardada: el menú los busca acá.
    const conLosFijos = [
      ...c.modulosActivos,
      ...CATALOGO_MODULOS.filter((m) => !m.apagable && !c.modulosActivos.includes(m.clave)).map((m) => m.clave),
    ];
    const modulosActivos =
      plan === null
        ? conLosFijos
        : conLosFijos.filter((clave) => {
            const modulo = moduloDelCatalogo(clave);
            return modulo !== null && planAlcanza(plan, modulo.planMinimo);
          });
    return {
      tenantId: c.tenantId.toString(),
      rubro: c.rubro.codigo,
      terminologia: c.terminologia,
      colorPrimario: c.colorPrimario.valor,
      colorSecundario: c.colorSecundario.valor,
      modulos: c.modulos,
      modulosActivos,
      // Cómo trabaja el reparto: la pantalla de rutas cambia según cuál sea.
      circuitoDespacho: c.circuitoDespacho,
      elCostoLoActualizaLaCompra: c.elCostoLoActualizaLaCompra,
      // Qué trae la etiqueta de la balanza: lo necesita el mostrador al escanear.
      formatoBalanza: c.formatoBalanza,
      prefijoBalanza: c.prefijoBalanza,
      // El mostrador pide la clave del administrador sobre este descuento.
      topeDescuentoManual: c.topeDescuentoManual,
      cajaConBanco: c.cajaConBanco,
      // Lo usan el Resumen, Reportes y Mis ventas para decir qué es "hoy".
      horaFinDelDia: c.horaFinDelDia,
      logo: c.logo,
      nombreFantasia: c.datosNegocio.nombreFantasia,
      direccionNegocio: c.datosNegocio.direccion,
      telefonoNegocio: c.datosNegocio.telefono,
      mensajePieTicket: c.datosNegocio.mensajePie,
      rutNegocio: c.datosNegocio.rut,
      tipoContribuyente: c.datosNegocio.tipoContribuyente,
      razonSocial: c.datosNegocio.razonSocial,
      giroNegocio: c.datosNegocio.giro,
      emailNegocio: c.datosNegocio.email,
      rutVerificadoEl: c.datosNegocio.rutVerificadoEl?.toISOString() ?? null,
      rutVerificadoPor: c.datosNegocio.rutVerificadoPor,
      rutConsultadoEl: c.datosNegocio.rutConsultadoEl?.toISOString() ?? null,
      razonSocialSii: c.datosNegocio.razonSocialSii,
      respuestasDelAlta: c.respuestasDelAlta,
      moneda: c.moneda,
    };
  }
}
