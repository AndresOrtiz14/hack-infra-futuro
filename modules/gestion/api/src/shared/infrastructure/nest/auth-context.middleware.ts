import { Injectable, NestMiddleware, Optional } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { NextFunction, Request, Response } from 'express';
import { DataSource } from 'typeorm';
import { UsuarioContext } from '../usuario-context';
import { SIN_TENANT, TenantContext } from '@shared/infrastructure/tenant-context';
import { AlcanceSucursal, SucursalContext } from '../sucursal-context';
import { uuidCanonico } from '@shared/domain/uuid-canonico';
import { LocalSinAsignarException } from '@shared/shared.exceptions';
import { LocalesAbiertos } from './locales-abiertos.cache';
import { tokenDeLaSesion } from './token-de-la-sesion';

/**
 * EL TENANT CUANDO NO SE PUDO RESOLVER.
 *
 * A propósito NO es un tenant real. Antes acá había `'eltrago'`, que sí lo es:
 * cualquier petición sin token caía en los datos de esa empresa. Servía cuando
 * el sistema era una demo de un solo negocio; en un SaaS con varios clientes es
 * un agujero.
 *
 * El valor vive en `tenant-context.ts` y es el MISMO que usa el contexto cuando
 * no hay ningún scope abierto: las dos situaciones significan lo mismo —no
 * sabemos de quién es esto— y tenerlas con dos nombres distintos daba dos modos
 * de fallo distintos para la misma causa.
 */
export { SIN_TENANT as TENANT_SIN_RESOLVER } from '@shared/infrastructure/tenant-context';

/**
 * Fuera de producción se permiten los atajos de la demo navegable: elegir el
 * tenant por header, query, cookie o subdominio, sin token. Es lo que hace
 * andar los tests y la demo local.
 *
 * En PRODUCCIÓN están apagados: ahí el tenant sale del token y de ningún otro
 * lado. Si se pudieran usar, cambiar un valor en la petición mostraría los
 * datos de otra empresa.
 */
function atajosDeDesarrolloHabilitados(): boolean {
  return process.env.NODE_ENV !== 'production';
}

interface JwtPayload {
  tenantId: string;
  /** Quién es: lo emite `auth.controller.ts` al firmar el token. */
  usuarioId?: string;
  /** En qué local trabaja. `null`/ausente = todos (el admin). */
  sucursalId?: string | null;
  /** Si es administrador. Ausente cuenta como que NO lo es. */
  esAdmin?: boolean;
  /**
   * Todos los locales donde trabaja, el principal primero, cuando son dos o
   * más (24-10-2026). Puede elegir entre ellos con `X-Sucursal`.
   */
  locales?: string[];
}

/** El front manda acá el local que el usuario eligió del selector. */
const HEADER_SUCURSAL = 'x-sucursal';
/** Valor reservado: "quiero ver el negocio entero". Solo vale para quien no tiene local fijo. */
export const SUCURSAL_CONSOLIDADO = 'consolidado';

/**
 * Abre el scope de tenant para toda la request (AsyncLocalStorage). Si viene un
 * `Authorization: Bearer <jwt>` válido, el tenant sale del TOKEN (`tenantId`
 * en el payload) — el header `X-Tenant` deja de poder pisarlo, que es lo que
 * cerraba el cross-tenant (ver docs/DISENO-AUTH.md). Solo cuando NO hay un
 * token válido (rutas pre-auth: `/auth/login`, `POST /tenants`, etc.) se cae
 * al esquema viejo: header `X-Tenant`, query `?tenant=`, cookie, subdominio,
 * o el tenant demo por defecto.
 *
 * También abre el scope de SUCURSAL (`SucursalContext`): en qué local está
 * parada la request. Si el usuario tiene un local asignado, ese manda y el
 * header `X-Sucursal` no puede pisarlo — de lo contrario un vendedor vería y
 * movería el stock y la caja del otro local con solo cambiar un valor.
 *
 * Este middleware NO rechaza la request (no hay 401 acá): eso lo hace el
 * `JwtGuard` (que corre después, ya con el scope de tenant abierto). La
 * separación es a propósito: un guard no puede envolver `next()`, así que no
 * sirve para abrir un `AsyncLocalStorage` — tiene que ser un middleware.
 */
@Injectable()
export class AuthContextMiddleware implements NestMiddleware {
  /**
   * La casa matriz de cada negocio, una vez leída. No cambia nunca (no se
   * cierra ni se reemplaza), así que no hay nada que invalidar: es una consulta
   * por negocio en toda la vida del proceso, no una por request.
   */
  private readonly casasMatrices = new Map<string, string>();

  constructor(
    private readonly jwt: JwtService,
    /**
     * Para leer la casa matriz de quien no tiene local asignado. Opcional solo
     * para los tests unitarios que arman el middleware a mano; en la app real
     * siempre está (TypeORM la registra para toda la aplicación).
     */
    @Optional() private readonly dataSource?: DataSource,
    /**
     * Para revisar que el local que elige el admin sea un local abierto de su
     * negocio. Opcional por lo mismo que `dataSource`: sin él no se revisa.
     */
    @Optional() private readonly localesAbiertos?: LocalesAbiertos,
  ) {}

  use(req: Request, _res: Response, next: NextFunction): void | Promise<void> {
    const payload = this.payloadDelToken(req);
    const tenantId = this.tenantDelToken(payload) ?? this.tenantLegacy(req);
    // Dos scopes anidados y no uno solo: el tenant siempre existe, el usuario
    // puede no existir (rutas públicas, token inválido). Ver `UsuarioContext`.
    const usuarioId = payload?.usuarioId || null;
    const correr = (alcance: AlcanceSucursal) =>
      TenantContext.run(tenantId, () =>
        UsuarioContext.run(usuarioId, () => SucursalContext.run(alcance, () => next())),
      );

    if (this.vaALaCasaMatriz(payload)) {
      return this.casaMatrizDe(tenantId).then((casaMatriz) => {
        // Sin casa matriz no hay dónde ponerlo. Mirar todos los locales no es
        // una salida: es justo lo que esta regla cierra.
        if (casaMatriz === null) throw new LocalSinAsignarException();
        correr({ tipo: 'una', sucursalId: casaMatriz, fijo: true, asumido: true });
      });
    }
    const alcance = this.alcanceDeSucursal(req, payload);
    if (this.hayQueRevisar(alcance, payload)) {
      return this.localesAbiertos!.esAbierto(tenantId, alcance.sucursalId).then((abierto) =>
        correr(abierto ? alcance : { tipo: 'consolidado', localNoValido: true }),
      );
    }
    correr(alcance);
  }

  /**
   * EL LOCAL QUE ELIGE EL ADMIN TIENE QUE SER UN LOCAL ABIERTO DE SU NEGOCIO.
   *
   * Antes el header se aceptaba tal cual. Al cambiar de empresa en el mismo
   * navegador quedaba guardado el local de la otra, y todas las pantallas del
   * admin salían filtradas por ese id: vacías, sin ningún aviso. No mostraba
   * datos ajenos (las consultas siguen filtrando por negocio), pero parecía que
   * se había perdido todo. Lo mismo con un local que ya se cerró.
   *
   * Un local que no vale se trata como si no hubiera elegido ninguno: queda en
   * "Todos los locales", que es donde entra el admin, y `localNoValido` le
   * avisa al front que olvide ese local. Se cae ahí y no a un error porque un
   * error dejaba al front anterior sin poder abrir ninguna pantalla.
   *
   * Solo se revisa lo que eligió el admin: el local fijo viene del token y la
   * casa matriz de la base. Sin token no hay negocio cierto contra el cual
   * revisar, y el JwtGuard rechaza después todo lo que no sea público.
   */
  private hayQueRevisar(
    alcance: AlcanceSucursal,
    payload: JwtPayload | null,
  ): alcance is Extract<AlcanceSucursal, { tipo: 'una' }> {
    return this.localesAbiertos !== undefined && payload !== null && alcance.tipo === 'una' && !alcance.fijo;
  }

  /**
   * QUIEN NO ES ADMINISTRADOR Y NO TIENE LOCAL ASIGNADO TRABAJA EN LA CASA
   * MATRIZ, fijo, y nunca en "Todos los locales".
   *
   * Antes esa persona quedaba como el admin: elegía cualquier local con el
   * header y, sin header, miraba el consolidado (la caja, el stock y las ventas
   * de todos los locales). Es lo que le pasaba a cualquier usuario creado antes
   * de que existieran los locales.
   *
   * Por qué la casa matriz y no bloquearla hasta que le asignen uno: con un
   * solo local abierto, la casa matriz ES su local (no se cierra nunca), y no
   * hay nada que asignar. Con varios, bloquearla dejaría la caja parada hasta
   * que aparezca el dueño; en la casa matriz sigue trabajando, en un solo
   * local, y la pantalla le avisa a ella y al admin que falta asignarle el
   * suyo (`asumido`, que lee `GET /sucursales/activa`).
   *
   * Sin token válido no aplica: ahí no hay persona, y el JwtGuard rechaza
   * después todo lo que no sea público.
   */
  private vaALaCasaMatriz(payload: JwtPayload | null): boolean {
    return payload !== null && payload.esAdmin !== true && !payload.sucursalId;
  }

  /** El id de la casa matriz del negocio, o `null` si no tiene. */
  private async casaMatrizDe(tenantId: string): Promise<string | null> {
    const guardada = this.casasMatrices.get(tenantId);
    if (guardada !== undefined) return guardada;
    if (this.dataSource === undefined || uuidCanonico(tenantId) === null) return null;
    // Lectura directa de la tabla de tenancy: `shared` no puede depender del
    // módulo, y es una sola pregunta por negocio (queda en memoria).
    const filas: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM tenancy_sucursales WHERE tenant_id = $1 AND es_casa_matriz LIMIT 1`,
      [tenantId],
    );
    const id = filas[0]?.id ?? null;
    // Lo que no se encontró no se guarda: si mañana aparece, se lee de nuevo.
    if (id !== null) this.casasMatrices.set(tenantId, id);
    return id;
  }

  /**
   * En qué local queda parada la request.
   *
   * La regla es de seguridad, no de comodidad: **si el usuario tiene un local
   * asignado, ese manda y el header se ignora**. Si el header pudiera pisarlo,
   * cualquier vendedor vería (y movería) el stock y la caja del otro local con
   * solo cambiar un valor en la petición.
   *
   * Solo quien NO tiene local fijo (el admin) elige: manda el header, y sin
   * header ve el consolidado, que es lo que un dueño quiere al entrar. Quien no
   * es admin y no tiene local no llega acá (ver `vaALaCasaMatriz`).
   */
  private alcanceDeSucursal(req: Request, payload: JwtPayload | null): AlcanceSucursal {
    const propia = payload?.sucursalId ?? null;
    const header = req.headers[HEADER_SUCURSAL];
    const elegida = Array.isArray(header) ? header[0] : header;
    if (propia) {
      // QUIEN TRABAJA EN VARIOS LOCALES ELIGE ENTRE LOS SUYOS (24-10-2026),
      // con el mismo header que el administrador, y sin volver a entrar. Un
      // local que no está en su lista (o "Todos los locales") se ignora y
      // queda en el principal: la lista viene firmada en el token.
      const suyos = this.localesDe(payload);
      const enSuLista = elegida ? suyos.find((l) => l === uuidCanonico(elegida)) : undefined;
      // `fijo`: viene del usuario, no de su elección. Es lo que le impide
      // moverse a otro local que no sea suyo, o al consolidado.
      return {
        tipo: 'una',
        sucursalId: enSuLista ?? propia,
        fijo: true,
        ...(suyos.length > 1 ? { elegibles: suyos } : {}),
      };
    }

    if (elegida && elegida !== SUCURSAL_CONSOLIDADO) {
      // Elegido, no fijo: puede volver al consolidado cuando quiera.
      return { tipo: 'una', sucursalId: elegida, fijo: false };
    }
    return { tipo: 'consolidado' };
  }

  /** Los locales firmados en el token, escritos de una sola forma y con el principal primero. */
  private localesDe(payload: JwtPayload | null): string[] {
    const principal = uuidCanonico(payload?.sucursalId ?? null);
    if (principal === null) return [];
    const otros = (Array.isArray(payload?.locales) ? payload!.locales : [])
      .map((l) => uuidCanonico(l))
      .filter((l): l is string => l !== null && l !== principal);
    return [principal, ...new Set(otros)];
  }

  /**
   * El payload del Bearer, o `null` si no hay token o no es válido (el
   * JwtGuard rechaza después). Se verifica una sola vez por request.
   */
  private payloadDelToken(req: Request): JwtPayload | null {
    // La cabecera se lee con la MISMA función que usa `JwtStrategy`. Cuando
    // cada una la leía a su manera, `bearer <token>` en minúscula pasaba por
    // acá sin token (y caía al `X-Tenant`) y por la estrategia con sesión.
    const token = tokenDeLaSesion(req.headers.authorization);
    if (token === null) return null;
    try {
      return this.jwt.verify<JwtPayload>(token);
    } catch {
      return null; // token inválido/expirado: se resuelve por la vía legacy
    }
  }

  /** Si hay un Bearer válido, el tenant sale de su payload — el header ya no manda. */
  private tenantDelToken(payload: JwtPayload | null): string | undefined {
    if (payload === null) return undefined;
    // Canónico también acá: un token firmado antes de este arreglo pudo
    // llevar el id escrito como vino en el `X-Tenant` del login.
    return uuidCanonico(payload.tenantId) ?? undefined;
  }

  /**
   * SIN TOKEN, A QUÉ NEGOCIO SE REFIERE LA PETICIÓN.
   *
   * Esto pasa en las rutas que por definición no tienen token: iniciar sesión y
   * pedir recuperar la contraseña. Ahí la empresa tiene que venir dicha de
   * alguna forma, porque el usuario "admin" existe en todos los negocios y sin
   * saber cuál no hay a quién buscar.
   *
   * LO QUE ERA UN AGUJERO Y YA NO ESTÁ: acá antes se caía a `'eltrago'`, un
   * negocio de verdad, así que cualquier petición sin token terminaba viendo
   * los datos de esa empresa. Eso es lo que se sacó. Lo que quedó es el
   * centinela: sin nada dicho, no se ve nada de nadie.
   *
   * POR QUÉ EL HEADER NO ES UN AGUJERO. Decir "soy tal empresa" no da acceso a
   * nada: con token, el token manda y el header se ignora (ver
   * `tenantDelToken`, y el test que lo fija); sin token, lo único que se puede
   * hacer es intentar iniciar sesión, que sigue pidiendo la contraseña.
   *
   * Y por qué se llegó a esto: al cerrar el agujero se apagó el header TAMBIÉN
   * para las peticiones sin token, y con eso el login dejó de funcionar en
   * producción por completo. Ningún cliente podía entrar.
   *
   * La query y la cookie SÍ siguen apagadas en producción: son comodidades de
   * la demo navegable, y una cookie la puede poner un sitio de al lado.
   */
  private tenantLegacy(req: Request): string {
    const header = req.headers['x-tenant'];
    const desdeHeader = Array.isArray(header) ? header[0] : header;
    const desdeSub = this.subdominio(req.headers.host);
    // UN NEGOCIO SE ESCRIBE DE UNA SOLA FORMA. Postgres acepta el mismo uuid en
    // mayúsculas, entre llaves o sin guiones, y cada forma distinta era un
    // contador nuevo para el tope de intentos por cuenta (y quedaba firmada así
    // en la sesión). Y lo que no es un uuid (el subdominio `api` del Host, un
    // nombre escrito a mano) no es ningún negocio: antes llegaba hasta la base
    // y reventaba con un error de formato.
    if (!atajosDeDesarrolloHabilitados()) {
      return uuidCanonico(desdeHeader || desdeSub) ?? SIN_TENANT;
    }
    const desdeQuery = typeof req.query.tenant === 'string' ? req.query.tenant : undefined;
    const desdeCookie = this.cookieTenant(req.headers.cookie);
    return uuidCanonico(desdeHeader || desdeQuery || desdeCookie || desdeSub) ?? SIN_TENANT;
  }

  /** Lee la cookie `tenant` (la setea el login/onboarding de la UI navegable). */
  private cookieTenant(cookie?: string): string | undefined {
    if (!cookie) {
      return undefined;
    }
    for (const parte of cookie.split(';')) {
      const [clave, valor] = parte.trim().split('=');
      if (clave === 'tenant' && valor) {
        return decodeURIComponent(valor);
      }
    }
    return undefined;
  }

  private subdominio(host?: string): string | undefined {
    if (!host) {
      return undefined;
    }
    const nombre = host.split(':')[0];
    const partes = nombre.split('.');
    if (partes.length >= 2 && !['localhost', 'www', '127'].includes(partes[0])) {
      return partes[0];
    }
    return undefined;
  }
}
