import { AsyncLocalStorage } from 'node:async_hooks';
import { SinSucursalActivaException } from '@shared/shared.exceptions';

/**
 * En qué local está parada la request.
 *
 * - `una`: se opera en ESE local. Es el caso del vendedor y del admin que
 *   eligió una sucursal.
 * - `consolidado`: se MIRA el negocio entero. Solo el admin, y solo para leer.
 */
export type AlcanceSucursal =
  | {
      tipo: 'una';
      sucursalId: string;
      /**
       * `true` cuando el local viene del USUARIO (lo tiene asignado) y no de su
       * elección. Distinguirlo importa para el selector: el vendedor no puede
       * moverse, el admin que eligió un local sí puede volver al consolidado.
       */
      fijo: boolean;
      /**
       * `true` cuando nadie se lo asignó: es quien no es administrador y no
       * tiene local, y por eso trabaja en la casa matriz mientras tanto (ver
       * `AuthContextMiddleware.vaALaCasaMatriz`). La pantalla lo usa para
       * avisar que falta asignarle su local.
       */
      asumido?: boolean;
      /**
       * Los locales entre los que puede moverse quien trabaja en varios
       * (24-10-2026): el principal primero. Ausente o con uno solo, está atado
       * a ese local como siempre. Nunca incluye "Todos los locales": eso sigue
       * siendo solo del administrador sin local.
       */
      elegibles?: string[];
    }
  | {
      tipo: 'consolidado';
      /**
       * `true` cuando el admin pidió un local que no es un local abierto de su
       * negocio (uno de otra empresa que quedó guardado en el navegador, o uno
       * ya cerrado) y por eso quedó mirando el negocio entero. Lo lee
       * `GET /sucursales/activa` para que el front olvide ese local.
       */
      localNoValido?: true;
    };

/**
 * Sucursal activa del request, vía AsyncLocalStorage. Mismo mecanismo que
 * `TenantContext` y `UsuarioContext`, en un almacén propio.
 *
 * POR QUÉ NO DEVUELVE UN VALOR POR DEFECTO, a diferencia de `TenantContext`:
 * ese cae al centinela `SIN_TENANT` fuera de scope, y esa decisión ya costó cara — el
 * poller del outbox corría sin tenant y terminó creando un tenant fantasma con
 * datos reales adentro. Acá no hay valor "razonable" al que caer: escribir un
 * movimiento de stock en el local equivocado es plata mal contada, y hacerlo en
 * silencio es peor que fallar. Por eso `paraEscribir()` LANZA en vez de
 * adivinar.
 *
 * La asimetría entre leer y escribir es deliberada:
 * - **Escribir** exige un local concreto. Una venta, un movimiento de caja o
 *   una salida de stock salen de UN local; "consolidado" no es un lugar donde
 *   puedan ocurrir.
 * - **Leer** admite consolidado: ahí el filtro simplemente no se aplica y se ve
 *   el negocio entero.
 */
const almacen = new AsyncLocalStorage<{ alcance: AlcanceSucursal }>();
export const SucursalContext = {
  /** Corre `fn` con ese alcance activo. */
  run<T>(alcance: AlcanceSucursal, fn: () => T): T {
    return almacen.run({ alcance }, fn);
  },

  /** Atajo para el caso más común: operar en un local concreto. */
  runEn<T>(sucursalId: string, fn: () => T, fijo = false): T {
    return almacen.run({ alcance: { tipo: 'una', sucursalId, fijo } }, fn);
  },

  /** El alcance del request, o `null` fuera de scope (cron, outbox, arranque). */
  actual(): AlcanceSucursal | null {
    return almacen.getStore()?.alcance ?? null;
  },

  /**
   * El local en el que ESCRIBIR. Lanza si no hay uno concreto.
   *
   * Se usa al guardar cualquier cosa que pertenezca a un local: una venta, un
   * movimiento de caja, una salida de stock. Fallar acá es correcto: significa
   * que alguien intentó operar desde el consolidado, o que un proceso
   * automático no abrió su scope.
   */
  paraEscribir(operacion = 'esta operación'): string {
    const alcance = almacen.getStore()?.alcance;
    if (alcance === undefined || alcance.tipo !== 'una') {
      throw new SinSucursalActivaException(operacion);
    }
    return alcance.sucursalId;
  },

  /**
   * El local por el que FILTRAR al leer, o `null` para no filtrar.
   *
   * `null` cubre dos casos que se comportan igual: el admin mirando el
   * consolidado, y los procesos que corren fuera de un request (el poller del
   * outbox tiene que ver todos los locales del tenant, no uno).
   */
  filtro(): string | null {
    const alcance = almacen.getStore()?.alcance;
    return alcance !== undefined && alcance.tipo === 'una' ? alcance.sucursalId : null;
  },

  /** `true` si se está mirando el negocio entero. Lo usan las pantallas para avisarlo. */
  esConsolidado(): boolean {
    return almacen.getStore()?.alcance.tipo === 'consolidado';
  },

  /**
   * `true` si la sesión puede cambiar de local.
   *
   * Lo puede quien NO tiene local asignado: el admin. El vendedor está atado al
   * suyo, y ofrecerle un selector sería ofrecerle un error.
   */
  puedeElegirLocal(): boolean {
    const alcance = almacen.getStore()?.alcance;
    return (
      alcance === undefined ||
      alcance.tipo === 'consolidado' ||
      !alcance.fijo ||
      (alcance.elegibles?.length ?? 0) > 1
    );
  },

  /**
   * `true` si la sesión puede mirar "Todos los locales": quien no tiene local
   * fijo (el administrador). Quien trabaja en varios elige entre los suyos,
   * pero no ve el negocio entero (24-10-2026).
   */
  puedeVerTodos(): boolean {
    const alcance = almacen.getStore()?.alcance;
    return alcance === undefined || alcance.tipo === 'consolidado' || !alcance.fijo;
  },

  /** Los locales entre los que puede moverse quien trabaja en varios, o `null` si no aplica. */
  elegibles(): string[] | null {
    const alcance = almacen.getStore()?.alcance;
    return alcance !== undefined && alcance.tipo === 'una' && (alcance.elegibles?.length ?? 0) > 1
      ? [...alcance.elegibles!]
      : null;
  },
};
