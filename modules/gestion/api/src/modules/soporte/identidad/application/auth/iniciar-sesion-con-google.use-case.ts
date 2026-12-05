import { TokenAcceso } from '../../domain/value-objects/token-acceso.vo';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { CorreoSinConfirmarParaGoogleException, CredencialesInvalidasException } from '../../identidad.exceptions';
import { IdentidadDeGooglePort } from '../ports/identidad-de-google.port';
import { ContextoDeNegocioPort } from '../ports/contexto-de-negocio.port';
import {
  DirectorioDeNegociosPort,
  NegocioConocido,
} from '../ports/directorio-de-negocios.port';

export interface IniciarSesionConGoogleInput {
  /** El token que Google le entregó al navegador (el `credential` de GIS). */
  idToken: string;
  /**
   * El negocio, si la persona ya lo eligió (escribió la empresa, entró por el
   * subdominio, o volvió a apretar después de elegir de la lista). En `null`,
   * lo averigua el sistema.
   */
  tenantId: string | null;
}

/** O entrás, o hay que preguntarte a cuál de tus negocios. */
export type IniciarSesionConGoogleOutput =
  | {
      tipo: 'sesion';
      payload: TokenAcceso;
      tenantId: string;
      /**
       * Va con nombre solo cuando el negocio lo averiguó el sistema: ahí el
       * navegador no lo sabe y lo necesita para la barra lateral y el ticket de
       * caja. Cuando la empresa la escribió la persona, ya lo tiene.
       */
      negocio: NegocioConocido | null;
    }
  | { tipo: 'elegir-negocio'; negocios: NegocioConocido[] };

/**
 * ENTRAR CON LA CUENTA DE GOOGLE.
 *
 * ⚠️ LA REGLA QUE SOSTIENE TODO ESTO: **entrar con Google NO crea usuarios.**
 * Solo deja pasar a alguien que YA tiene un usuario en un negocio, con ESE
 * correo. Si creara la cuenta que falta, cualquier persona con un Gmail
 * escribiría el subdominio de una botillería que no es suya y se metería
 * adentro. Google dice QUIÉN eres; el negocio decide si te conoce.
 *
 * De ahí salen las otras cuatro decisiones:
 *
 * 1. EL CORREO TIENE QUE VENIR VERIFICADO POR GOOGLE. Una cuenta de Google se
 *    puede crear declarando un correo ajeno; hasta que Google lo confirma, ese
 *    dato no prueba nada y aceptarlo sería regalar la entrada.
 * 2. EL USUARIO TIENE QUE ESTAR ACTIVO. Desactivar a alguien le corta todas las
 *    puertas, no solo la de la contraseña.
 * 3. EL ERROR ES SIEMPRE EL MISMO, dé lo que dé el motivo. Distinguir "ese
 *    correo no trabaja acá" de "tu cuenta está desactivada" le diría a
 *    cualquiera, probando correos, quién trabaja en cada negocio.
 * 4. EL CORREO TAMBIÉN TIENE QUE ESTAR CONFIRMADO ACÁ, en HiGestio. Google
 *    prueba que la casilla es de quien entra, no que el USUARIO lo sea: si al
 *    crearlo se escribió mal el correo (o un admin se lo cambió por otro), el
 *    dueño de esa casilla entraba como él. Este caso SÍ tiene su propio error
 *    (`CORREO_SIN_CONFIRMAR`): a quien lo recibe, Google ya le probó que la
 *    casilla es suya, y sin decirle qué hacer no tendría cómo salir de ahí.
 *    Los que se registraron con Google nacen confirmados, y quien ya entró
 *    alguna vez con Google quedó confirmado en esa entrada (así funcionaba
 *    antes), así que esto no deja afuera a nadie que ya entrara así. El que
 *    no, entra con su clave y confirma el correo.
 *
 * ## Y EN QUÉ NEGOCIO SE ENTRA
 *
 * Si Google ya dijo quién sos, pedirte además el nombre de tu empresa es
 * pedirte un dato que el sistema puede averiguar solo. Así que cuando no viene
 * elegido, se busca ese correo en TODOS los negocios y pasa una de tres:
 *
 * - **En ninguno**: el mismo "no pudimos entrar" de siempre.
 * - **En uno**: entra derecho. Es el caso del 99% y no tiene que preguntar nada.
 * - **En varios**: NO se elige por él. Se le devuelve la lista para que elija,
 *   porque acertar de casualidad y meterlo al negocio equivocado es peor que
 *   preguntarle: ahí adentro se vende, se cobra y se anula.
 *
 * Que esa búsqueda cruce negocios no abre nada: la dispara un token firmado por
 * Google que prueba que ese correo es de quien lo presenta. Es la pregunta
 * "¿dónde trabajo?" hecha por el dueño del correo. Lo que sí sería un agujero
 * es aceptar un correo a secas, sin token, y por eso no existe esa puerta.
 */
export class IniciarSesionConGoogleUseCase {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly google: IdentidadDeGooglePort,
    private readonly contexto: ContextoDeNegocioPort,
    private readonly negocios: DirectorioDeNegociosPort,
  ) {}

  async execute(input: IniciarSesionConGoogleInput): Promise<IniciarSesionConGoogleOutput> {
    const identidad = await this.google.verificar(input.idToken);
    if (identidad === null || !identidad.emailVerificado) {
      throw new CredencialesInvalidasException();
    }
    const correo = identidad.email.trim().toLowerCase();

    // Ya sabemos a cuál: el repositorio está acotado a ese negocio y buscar acá
    // es buscar entre SUS usuarios, igual que en el login de siempre.
    if (input.tenantId !== null) {
      return this.entrarEnEsteNegocio(correo, input.tenantId);
    }

    const candidatos = await this.usuarios.buscarActivosPorEmailEnTodosLosNegocios(correo);
    if (candidatos.length === 0) {
      throw new CredencialesInvalidasException();
    }
    // Solo los negocios donde ese correo está CONFIRMADO entran a la lista: si
    // no, la lista le mostraría al dueño de una casilla mal escrita en qué
    // negocios figura, y lo dejaría elegir uno al que igual no puede entrar.
    const confirmados = await this.confirmadosEntre(correo, candidatos.map((c) => c.tenantId));
    if (confirmados.length === 0) {
      throw new CorreoSinConfirmarParaGoogleException();
    }

    // SIEMPRE se confirma contra tenancy, incluso cuando hay uno solo y parecería
    // un rodeo. Un usuario puede sobrevivir a la empresa que lo tenía (datos
    // viejos, una baja a medias), y entrar a un negocio que ya no está es peor
    // que no entrar: la sesión se firma igual y adentro no hay nada coherente.
    //
    // Sin repetidos: nada impide hoy que un mismo correo esté en dos usuarios
    // del MISMO negocio, y ahí la lista mostraría dos veces la misma empresa,
    // que además se ve como un error del sistema.
    const sinRepetir = [...new Set(confirmados)];
    const negocios = await this.negocios.buscarPorIds(sinRepetir);
    if (negocios.length === 0) {
      throw new CredencialesInvalidasException();
    }
    if (negocios.length === 1) {
      return this.contexto.enElNegocio(negocios[0].tenantId, () =>
        this.entrarEnEsteNegocio(correo, negocios[0].tenantId, negocios[0]),
      );
    }
    return { tipo: 'elegir-negocio', negocios };
  }

  /** De esos negocios, en cuáles el usuario de ese correo lo tiene confirmado. */
  private async confirmadosEntre(correo: string, tenantIds: string[]): Promise<string[]> {
    const confirmados: string[] = [];
    for (const tenantId of [...new Set(tenantIds)]) {
      const confirmado = await this.contexto.enElNegocio(tenantId, async () =>
        (await this.usuarios.listar()).some(
          (u) => u.email?.valor === correo && u.activo && u.emailVerificadoEl !== null,
        ),
      );
      if (confirmado) confirmados.push(tenantId);
    }
    return confirmados;
  }

  /** El negocio ya está decidido y su contexto abierto: acá solo se entra o no. */
  private async entrarEnEsteNegocio(
    correo: string,
    tenantId: string,
    negocio: NegocioConocido | null = null,
  ): Promise<IniciarSesionConGoogleOutput> {
    const conEseCorreo = (await this.usuarios.listar()).filter((u) => u.email?.valor === correo && u.activo);
    if (conEseCorreo.length === 0) {
      throw new CredencialesInvalidasException();
    }
    // Ya NO se confirma de paso: era justamente el agujero. Antes, entrar con
    // Google dejaba el correo confirmado, así que bastaba con ser dueño de la
    // casilla escrita en el usuario (bien o mal escrita, o puesta por otro)
    // para entrar Y quedarse con la recuperación de la clave.
    const usuario = conEseCorreo.find((u) => u.emailVerificadoEl !== null);
    if (usuario === undefined) {
      throw new CorreoSinConfirmarParaGoogleException();
    }

    return {
      tipo: 'sesion',
      tenantId,
      negocio,
      payload: TokenAcceso.crear({
        usuarioId: usuario.id.toString(),
        tenantId: '',
        esAdmin: usuario.esAdmin,
        modulos: usuario.modulosPermitidos.map((m) => m.clave),
        sucursalId: usuario.sucursalId,
        locales: usuario.locales,
      }),
    };
  }
}
