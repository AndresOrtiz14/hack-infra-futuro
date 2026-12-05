import { TokenAcceso } from '../../domain/value-objects/token-acceso.vo';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { CredencialesInvalidasException } from '../../identidad.exceptions';
import { ContextoDeNegocioPort } from '../ports/contexto-de-negocio.port';
import { DirectorioDeNegociosPort, NegocioConocido } from '../ports/directorio-de-negocios.port';
import { HASH_DE_RELLENO, HashService } from './iniciar-sesion.use-case';
import { CandadoDeEntrada, cuentaPorCorreo, laMasReciente } from './candado-de-entrada';

export interface IniciarSesionPorCorreoInput {
  email: string;
  password: string;
  /** Cuando la persona ya eligió entre varios negocios: el subdominio del elegido. */
  subdominio?: string | null;
  /** Desde qué IP, para el tope por cuenta. `null`/ausente fuera de HTTP. */
  ip?: string | null;
}

export type IniciarSesionPorCorreoOutput =
  | { tipo: 'sesion'; tenantId: string; negocio: NegocioConocido; payload: TokenAcceso }
  | { tipo: 'elegir-negocio'; negocios: NegocioConocido[] };

/**
 * ENTRAR CON EL CORREO Y LA CONTRASEÑA, SIN ESCRIBIR LA EMPRESA.
 *
 * "almacendonarosa" no lo recuerda nadie; el correo sí. Igual que con Google,
 * el sistema averigua en qué negocio trabaja ese correo. La diferencia es qué
 * prueba que el correo es de quien lo escribe: acá, la contraseña.
 *
 * Y por eso la regla que sostiene todo: se busca el correo en todos los
 * negocios, pero SOLO se revela (y solo se entra a) aquellos donde la
 * contraseña calza. Un correo con la clave equivocada recibe exactamente lo
 * mismo que un correo que no existe: "usuario o contraseña incorrectos". Así
 * nadie puede, probando correos, averiguar quién trabaja dónde. Si la misma
 * clave abre dos negocios (el contador que atiende dos empresas), se le
 * muestran para que elija, como con Google.
 */
export class IniciarSesionPorCorreoUseCase {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly hash: HashService,
    private readonly contexto: ContextoDeNegocioPort,
    private readonly negocios: DirectorioDeNegociosPort,
    /** Opcional para los tests que no prueban el tope: sin él no se cuenta nada. */
    private readonly candado?: CandadoDeEntrada,
  ) {}

  /**
   * EL TOPE CUENTA POR CORREO Y NEGOCIO (29-11-2026): cada negocio donde está
   * el correo es una cuenta, con su propio cambio de clave. El intento se
   * cuenta en todas antes de comparar, y entrar bien borra solo la de los
   * negocios donde la clave calzó.
   *
   * Antes era una sola cuenta por correo, y quien registraba un negocio propio
   * con el correo de un dueño la dejaba en cero cada vez que entraba bien al
   * suyo, o cambiaba su propia clave.
   */
  async execute(input: IniciarSesionPorCorreoInput, ahora: Date = new Date()): Promise<IniciarSesionPorCorreoOutput> {
    const correo = input.email.trim().toLowerCase();
    if (correo === '' || input.password === '') {
      throw new CredencialesInvalidasException();
    }
    const ip = input.ip ?? null;
    const candidatos = await this.usuarios.buscarActivosPorEmailEnTodosLosNegocios(correo);
    const tenants = [...new Set(candidatos.map((c) => c.tenantId))];
    // Lo anotado en un negocio antes del último cambio de clave de SU usuario
    // no cuenta. Un correo que no está en ningún negocio se cuenta igual, en
    // una cuenta sin negocio.
    const cuentas =
      tenants.length === 0
        ? [{ cuenta: cuentaPorCorreo(correo), validoDesde: null }]
        : tenants.map((tenantId) => ({
            cuenta: cuentaPorCorreo(correo, tenantId),
            validoDesde: laMasReciente(
              candidatos.filter((c) => c.tenantId === tenantId).map((c) => c.credencialesCambiadasEl),
            ),
          }));
    await this.candado?.intentarEnVarias(cuentas, ip, ahora);
    let resultado: { salida: IniciarSesionPorCorreoOutput; aceptaron: string[] };
    try {
      resultado = await this.entrar(correo, input, tenants);
    } catch (error) {
      if (error instanceof CredencialesInvalidasException) await this.candado?.fallo({ cuenta: correo, ip }, ahora);
      throw error;
    }
    // Solo se borra lo de los negocios donde la clave calzó.
    for (const tenantId of resultado.aceptaron) {
      await this.candado?.exito({ cuenta: cuentaPorCorreo(correo, tenantId), ip });
    }
    return resultado.salida;
  }

  private async entrar(
    correo: string,
    input: IniciarSesionPorCorreoInput,
    tenants: string[],
  ): Promise<{ salida: IniciarSesionPorCorreoOutput; aceptaron: string[] }> {
    if (tenants.length === 0) {
      // Igual se compara una vez, contra un hash que no abre nada: si no, "ese
      // correo no está en ningún negocio" contesta al instante y "está pero la
      // clave no calza" tarda lo que tarda bcrypt, y un cronómetro alcanza para
      // saber quién es cliente nuestro.
      await this.hash.verificar(input.password, HASH_DE_RELLENO);
      throw new CredencialesInvalidasException();
    }

    // En cada negocio candidato: el usuario de ese correo, y si su clave calza.
    const aceptan: Array<{ tenantId: string; payload: TokenAcceso }> = [];
    for (const tenantId of tenants) {
      const payload = await this.contexto.enElNegocio(tenantId, async () => {
        const usuario = (await this.usuarios.listar()).find((u) => u.email?.valor === correo && u.activo);
        if (usuario === undefined) return null;
        const ok = await this.hash.verificar(input.password, usuario.passwordHash.valor);
        if (!ok) return null;
        return TokenAcceso.crear({
          usuarioId: usuario.id.toString(),
          tenantId: '',
          esAdmin: usuario.esAdmin,
          modulos: usuario.modulosPermitidos.map((m) => m.clave),
          sucursalId: usuario.sucursalId,
          locales: usuario.locales,
        });
      });
      if (payload !== null) aceptan.push({ tenantId, payload });
    }
    if (aceptan.length === 0) {
      throw new CredencialesInvalidasException();
    }

    // Se confirma contra tenancy, como con Google: un negocio dado de baja no
    // puede abrir una sesión coherente.
    let negocios = await this.negocios.buscarPorIds(aceptan.map((a) => a.tenantId));
    // Si ya eligió uno de la lista, se entra a ese (y solo si sigue estando entre los aceptados).
    if (input.subdominio) {
      negocios = negocios.filter((n) => n.subdominio === input.subdominio);
    }
    if (negocios.length === 0) {
      throw new CredencialesInvalidasException();
    }
    const aceptaron = aceptan.map((a) => a.tenantId);
    if (negocios.length === 1) {
      const elegido = aceptan.find((a) => a.tenantId === negocios[0].tenantId)!;
      return {
        salida: { tipo: 'sesion', tenantId: elegido.tenantId, negocio: negocios[0], payload: elegido.payload },
        aceptaron,
      };
    }
    return { salida: { tipo: 'elegir-negocio', negocios }, aceptaron };
  }
}
