import { Rut } from '@shared/domain/value-objects/rut.vo';
import { exigirClaveSegura } from '@shared/domain/politica-de-claves';
import { EventPublisher } from '@shared/application/event-publisher';
import { Tenant } from '../../domain/entities/tenant.entity';
import { ConfiguracionTenant } from '../../domain/entities/configuracion-tenant.entity';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { Plan } from '../../domain/value-objects/plan.vo';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { SucursalRepository } from '../../domain/repositories/sucursal.repository';
import { Sucursal } from '../../domain/entities/sucursal.entity';
import { SubdominioNoDisponibleException, ClaveDelAdminRequeridaException, CuentaDeGoogleInvalidaException } from '../../tenancy.exceptions';
import { TerminosNoAceptadosException } from '../../tenancy.exceptions';
import { AdminInicialPort } from '../../domain/ports/admin-inicial.port';
import { AvisoDeNegocioNuevoPort, NegocioNuevo } from '../../domain/ports/aviso-de-negocio-nuevo.port';
import { DeshacerAltaPort } from '../../domain/ports/deshacer-alta.port';
import { VerificacionHumanaPort } from '../ports/verificacion-humana.port';
import { VerificacionHumanaFallidaException } from '../../tenancy.exceptions';

/** Dominio base de la plataforma (el subdominio del tenant cuelga de acá). */
export const DOMINIO_BASE = 'higestio.com';

export interface RegistrarTenantInput {
  nombre: string;
  subdominio: string;
  /** Código de rubro: 'almacen', 'botilleria', 'panaderia' o 'distribuidora'. */
  rubro: string;
  rut?: string | null;
  /** Código de plan inicial (por defecto 'inicio'). */
  plan?: string;
  /**
   * QUIÉN VA A ENTRAR, y con qué clave.
   *
   * La elige quien se registra. Antes salía de una variable de entorno del
   * servidor, y eso solo funciona cuando el alta la hace el dueño a mano y le
   * dicta la clave al cliente: en un registro de verdad, o todos comparten la
   * misma clave, o nadie sabe cuál es.
   */
  admin?: { username?: string; password: string };
  /**
   * A DÓNDE ESCRIBIRLE AL DUEÑO.
   *
   * Opcional acá porque el alta también la hacemos nosotros a mano al migrar a
   * un cliente que ya viene andando, y ahí el correo ya lo tenemos por otro
   * lado. En el registro por pantalla se pide siempre: es lo único con lo que
   * se puede recuperar una cuenta perdida y avisar que se termina la prueba.
   */
  email?: string | null;
  /**
   * SI SE REGISTRÓ CON GOOGLE, el token que Google le dio al navegador.
   *
   * Cuando viene, el correo sale de ahí y NO de `email`: lo que la persona
   * tipeó no prueba nada, y este correo es la llave para recuperar el acceso.
   * Además nace confirmado, así que se le ahorra el correo de verificación.
   */
  googleIdToken?: string;
  /**
   * SI ACEPTÓ LOS TÉRMINOS Y CONDICIONES, y qué versión.
   *
   * Obligatorio en producción, igual que la clave del admin: fuera de
   * producción se permite sin ellos para que la demo y las suites sigan
   * andando. Si viene aceptado, la versión es obligatoria en todas partes.
   */
  aceptaTerminos?: boolean;
  versionTerminos?: string;
  /**
   * LO QUE CONTESTÓ A LAS PREGUNTAS DEL ALTA (24-10-2026): Sí o No a cada una
   * (`preguntas-del-alta.ts`), y eso decide con qué módulos nace. Sin esto (un
   * alta a mano, un front de antes) nace con las respuestas que su rubro deja
   * marcadas. Lo de un plan más grande que el suyo no se enciende.
   */
  respuestas?: Record<string, boolean>;
  /**
   * LA RESPUESTA DE LA CASILLA DEL CAPTCHA (29-11-2026, #141). Se exige solo si
   * la instalación tiene el captcha encendido; si no, ni se mira.
   */
  captcha?: string | null;
  /** Desde qué IP se registra, para el captcha. */
  ip?: string | null;
}

/** Lo mínimo para que una clave no sea un chiste. */
export const LARGO_MINIMO_DE_CLAVE = 8;

export interface RegistrarTenantOutput {
  id: string;
  hostname: string;
}

/**
 * DE QUÉ TIPO PARECE ESE RUT.
 *
 * En Chile los RUT de personas naturales van por debajo de los 50 millones y
 * los de personas jurídicas de ahí para arriba. Es una convención del SII, no
 * una ley: sirve para arrancar bien parado, y el comerciante lo puede cambiar
 * en Configuración. Espejo de `pareceDePersona` en el front.
 */
function tipoSegunElRut(rut: string): 'persona' | 'empresa' {
  const cuerpo = Number(rut.replace(/[^0-9kK]/g, '').slice(0, -1));
  return cuerpo < 50_000_000 ? 'persona' : 'empresa';
}

/**
 * Onboarding: crea el tenant (en trial) y provisiona su configuración inicial
 * a partir del rubro (P10). Publica tenant.creado.
 */
export class RegistrarTenantUseCase {
  constructor(
    private readonly tenants: TenantRepository,
    private readonly configuraciones: ConfiguracionTenantRepository,
    private readonly sucursales: SucursalRepository,
    private readonly publisher: EventPublisher,
    /**
     * Opcional para no romper a quien ya lo construía sin él (los tests). Sin
     * él, el admin lo sigue creando `OnTenantCreadoHandler` con la clave del
     * entorno, que es el comportamiento viejo.
     */
    private readonly adminInicial?: AdminInicialPort,
    /** Opcional por lo mismo que `adminInicial`: sin él, el alta no le avisa a nadie. */
    private readonly avisoDeNegocioNuevo?: AvisoDeNegocioNuevoPort,
    /**
     * Para no dejar un negocio a medias si falla un paso después de guardarlo
     * (19-10-2026). Opcional por lo mismo: sin él, lo que quedó, quedó.
     */
    private readonly deshacerAlta?: DeshacerAltaPort,
    /**
     * El captcha (29-11-2026, #141). Opcional por lo mismo que los de arriba:
     * sin él, o apagado (sin clave secreta), el alta no pide nada.
     */
    private readonly verificacionHumana?: VerificacionHumanaPort,
  ) {}

  async execute(input: RegistrarTenantInput): Promise<RegistrarTenantOutput> {
    // PRIMERO, QUE SEA UNA PERSONA. Antes de mirar nada más y antes de crear
    // nada: el que llama en bucle no tiene por qué saber ni si la dirección
    // está libre. Con el captcha apagado no se pide.
    if (this.verificacionHumana?.estaActiva() === true) {
      const respuesta = (input.captcha ?? '').trim();
      if (respuesta === '' || !(await this.verificacionHumana.esUnaPersona(respuesta, input.ip ?? null))) {
        throw new VerificacionHumanaFallidaException();
      }
    }
    // EN PRODUCCIÓN LA CLAVE ES OBLIGATORIA. Sin ella el negocio nace con la
    // del entorno, que nadie conoce, y queda encerrado afuera: no puede entrar
    // ni el cliente ni nosotros. Fuera de producción se permite, para que la
    // demo local y los tests sigan andando con el valor por defecto.
    if (process.env.NODE_ENV === 'production' && input.admin === undefined) {
      throw new ClaveDelAdminRequeridaException('falta la clave de administrador');
    }
    // Y LOS TÉRMINOS, CON EL MISMO CRITERIO (O9). Se corta antes de crear nada.
    if (process.env.NODE_ENV === 'production' && input.aceptaTerminos !== true) {
      throw new TerminosNoAceptadosException();
    }
    if (input.admin !== undefined && input.admin.password.length < LARGO_MINIMO_DE_CLAVE) {
      throw new ClaveDelAdminRequeridaException(
        `la clave necesita al menos ${LARGO_MINIMO_DE_CLAVE} caracteres`,
      );
    }
    // Y que no sea de las que se adivinan: el usuario `admin` se llama igual en
    // todos los negocios, así que la clave es lo único que separa al dueño de
    // cualquiera. Antes de crear nada, como el resto de las validaciones.
    if (input.admin !== undefined) {
      exigirClaveSegura(input.admin.password, {
        username: input.admin.username?.trim() || 'admin',
        subdominio: input.subdominio,
      });
    }

    /**
     * EL CORREO DE GOOGLE SE RESUELVE ANTES DE CREAR NADA.
     *
     * Dos motivos y los dos importan. Uno: si el token no vale hay que cortar
     * cuando todavía no existe el negocio, porque abortar después dejaría una
     * empresa a medias, con subdominio tomado y sin nadie que pueda entrar.
     * Dos: el correo que manda es el de Google, no el que la persona tipeó. Lo
     * tipeado no prueba nada, y ese correo es la llave para recuperar el acceso.
     */
    let correo = input.email ?? null;
    let correoVerificado = false;
    if (input.googleIdToken !== undefined && input.googleIdToken !== '') {
      if (this.adminInicial === undefined) {
        throw new CuentaDeGoogleInvalidaException();
      }
      const deGoogle = await this.adminInicial.correoVerificadoDeGoogle(input.googleIdToken);
      if (deGoogle === null) {
        throw new CuentaDeGoogleInvalidaException();
      }
      correo = deGoogle;
      correoVerificado = true;
    }

    const subdominio = Subdominio.crear(input.subdominio); // valida formato + reservados
    if (await this.tenants.existeSubdominio(subdominio)) {
      throw new SubdominioNoDisponibleException(subdominio.valor);
    }
    const rubro = Rubro.desdeCodigo(input.rubro);
    const hostname = `${subdominio.valor}.${DOMINIO_BASE}`;
    const ahora = new Date();
    const tenant = Tenant.crear(
      {
        nombre: input.nombre,
        subdominio,
        rubro,
        hostnamePrincipal: hostname,
        rut: input.rut ? Rut.crear(input.rut) : null,
        // Pyme ya no se vende: un front de antes lo puede mandar y es el plan único.
        plan: input.plan ? Plan.desdeCodigo(input.plan === 'pyme' ? 'inicio' : input.plan) : undefined,
      },
      ahora,
    );
    // La constancia va en el mismo guardado que el negocio: si la versión no
    // vale, se corta acá, antes de que exista nada.
    if (input.aceptaTerminos === true) {
      tenant.aceptarTerminos(input.versionTerminos ?? '', ahora);
    }
    await this.tenants.guardar(tenant);
    // DE ACÁ EN ADELANTE, O TODO O NADA (19-10-2026): cada repositorio guarda en
    // su propia transacción, así que si falla la configuración, el local o el
    // primer usuario, se borra lo que alcanzó a quedar y el subdominio vuelve a
    // estar libre para intentar de nuevo.
    try {
      await this.completarElAlta(tenant, rubro, subdominio, input, correo, correoVerificado);
    } catch (error) {
      await this.deshacerSinTaparElError(tenant.id.toString());
      throw error;
    }

    await this.publisher.publish(tenant.pullDomainEvents());

    // AL FINAL, CON EL NEGOCIO YA CREADO: el aviso es para nosotros, y el
    // puerto no lanza. Que no salga no puede verse como un alta fallida. Y no
    // se espera (29-11-2026, #149): si el correo se pega, la respuesta del alta
    // no tiene por qué pegarse con él.
    void this.avisarSinEsperar({
      nombre: tenant.nombre,
      subdominio: subdominio.valor,
      rubro: rubro.codigo,
      plan: tenant.plan.codigo,
      correoDelDueno: correo,
      conGoogle: correoVerificado,
    });
    return { id: tenant.id.toString(), hostname };
  }

  /** Lo que sigue a guardar el negocio: su configuración, su local y su primer usuario. */
  private async completarElAlta(
    tenant: Tenant,
    rubro: Rubro,
    subdominio: Subdominio,
    input: RegistrarTenantInput,
    correo: string | null,
    correoVerificado: boolean,
  ): Promise<void> {
    // El PLAN va junto con el rubro: decide cuáles de los módulos del rubro
    // alcanza a encender. Sin él, un negocio Pyme nacía con los módulos de su
    // rubro apagados y tenía que prenderlos a mano sabiendo que existían.
    const configuracion = ConfiguracionTenant.crear(tenant.id, rubro, tenant.plan.codigo, input.respuestas);
    // EL RUT QUE YA DIO NO SE LE VUELVE A PEDIR. Antes se guardaba solo en la
    // ficha comercial, así que el comerciante entraba a Configuración y el
    // campo estaba vacío: tenía que escribir de nuevo un dato que acababa de
    // dar. El tipo de contribuyente sale del propio número (bajo 50 millones es
    // de persona) para no arrancar con "Empresa" marcado en la ficha de alguien
    // que factura con su RUT propio; es un punto de partida, y se puede cambiar.
    const datosDelAlta: { rut?: string; tipoContribuyente?: 'persona' | 'empresa'; email?: string } = {};
    if (input.rut) {
      datosDelAlta.rut = input.rut;
      datosDelAlta.tipoContribuyente = tipoSegunElRut(input.rut);
    }
    // El correo queda también en la ficha del negocio, que es de donde lo toma
    // el resto del sistema (el ticket, el contador, los avisos). Es el de
    // Google si se registró con Google, para que la ficha y el usuario no
    // digan cosas distintas.
    if (correo) {
      datosDelAlta.email = correo;
    }
    if (Object.keys(datosDelAlta).length > 0) {
      configuracion.actualizarDatosNegocio(datosDelAlta);
    }
    await this.configuraciones.guardar(configuracion);
    // Su casa matriz, en el mismo acto. Todo negocio tiene al menos un local, y
    // sin él las ventas y el stock no tendrían dónde pararse. Los tenants que
    // ya existían la recibieron por migración (`1784600000000-Sucursales`).
    //
    // El tenant va EXPLÍCITO porque el alta corre en el contexto de quien la
    // pide (o sin contexto, si es un alta pública): sin esto la casa matriz del
    // negocio nuevo quedaba colgada del tenant equivocado y el negocio nacía
    // sin local.
    //
    // Se llama "Local principal" porque así lo nombra el comerciante (glosario
    // del 17-10); "casa matriz" queda solo como la marca interna `esCasaMatriz`.
    await this.sucursales.guardar(
      Sucursal.crear({ nombre: 'Local principal', esCasaMatriz: true }),
      tenant.id.toString(),
    );

    // EL PRIMER USUARIO, ANTES DE PUBLICAR EL EVENTO. `OnTenantCreadoHandler`
    // reacciona a `tenant.creado` creando un admin con la clave del entorno; si
    // el usuario ya existe, no hace nada. Creándolo acá primero, la clave que
    // manda es la que eligió quien se registra.
    //
    // La clave NO viaja en el evento a propósito: los eventos se guardan en
    // el outbox, y eso la dejaría escrita en la base para siempre.
    if (this.adminInicial !== undefined && input.admin !== undefined) {
      await this.adminInicial.crear({
        tenantId: tenant.id.toString(),
        nombreNegocio: input.nombre,
        username: input.admin.username?.trim() || 'admin',
        password: input.admin.password,
        email: correo,
        emailVerificado: correoVerificado,
        subdominio: subdominio.valor,
      });
    }
  }

  /** El aviso de negocio nuevo, sin que nada de lo que pase con él llegue al alta. */
  private async avisarSinEsperar(negocio: NegocioNuevo): Promise<void> {
    try {
      await this.avisoDeNegocioNuevo?.avisar(negocio);
    } catch {
      // El puerto no lanza; esto es por si un día lo hace.
    }
  }

  /** Si deshacer también falla, manda el error del alta: es el que explica qué pasó. */
  private async deshacerSinTaparElError(tenantId: string): Promise<void> {
    try {
      await this.deshacerAlta?.deshacer(tenantId);
    } catch {
      // Queda en el log del adaptador; el error que importa es el del alta.
    }
  }
}
