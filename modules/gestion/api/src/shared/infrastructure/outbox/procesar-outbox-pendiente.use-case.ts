import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { OutboxEventOrmEntity } from './outbox-event.orm-entity';
import { buscarErrorDefinitivo } from './error-definitivo-de-evento';
import { EventoDeOutboxFracasadoEvent } from './evento-de-outbox-fracasado.event';
import { resumenDelError } from '../resumen-del-error';

/** Base del backoff: el propio tick del cron. Reintentar más rápido no aporta nada. */
export const BACKOFF_BASE_SEG = Number(process.env.OUTBOX_BACKOFF_BASE_SEG ?? 30);
/** Techo: 1 h. Un outage o una ventana de deploy se resuelve solo dentro de la hora. */
export const BACKOFF_TECHO_SEG = Number(process.env.OUTBOX_BACKOFF_TECHO_SEG ?? 3600);
/**
 * Tope de intentos antes de rendirse (P6). Con el backoff actual, 10 intentos
 * son unas tres horas insistiendo: lo que no entró en tres horas no es un
 * outage, es un evento que no puede tener éxito. Configurable con
 * `OUTBOX_MAX_INTENTOS` (se lee en cada corrida, como `OUTBOX_POLL_LIMITE`,
 * para poder ajustarlo sin redeploy y ejercitarlo en los tests).
 */
export const MAX_INTENTOS_POR_DEFECTO = 10;
/**
 * Cuánto AIRE le da el poller al camino rápido (`OUTBOX_MARGEN_CAMINO_RAPIDO_SEG`).
 *
 * La fila del outbox se commitea DENTRO de `guardar()`, o sea ANTES de que el
 * caso de uso llame a `publish()`: desde ese instante es elegible para el
 * poller, y si el camino rápido sigue corriendo cuando cae un tick (alcanza
 * una llamada fiscal lenta), las mismas reacciones arrancan DOS VECES EN
 * PARALELO — lo que se protege con índice único aguanta, lo que se protege
 * leyendo primero, no. El camino rápido no puede "reclamar" su fila porque
 * nunca conoce su id (despacha los eventos en memoria), así que el cierre
 * mínimo es por tiempo: el poller no levanta filas más frescas que este
 * margen. No retrasa nada que importe: la redelivery del poller es el
 * respaldo de durabilidad, no la entrega principal, y una fila que viene de
 * un fallo ya es más vieja que el margen.
 */
export const MARGEN_CAMINO_RAPIDO_SEG_POR_DEFECTO = 60;
/**
 * Lo que puede tardar el peor handler: el timeout de una llamada fiscal. Es la
 * unidad con la que se mide si el TTL del reclamo alcanza.
 */
export const PEOR_HANDLER_SEG = 60;
/**
 * Cuánto dura el reclamo de un lote (`OUTBOX_RECLAMO_TTL_SEG`). Si el proceso
 * muere con el lote a medias, las filas reclamadas vuelven solas al vencer
 * esto — no hace falta ninguna limpieza.
 *
 * ANTES TENÍA QUE CUBRIR EL LOTE ENTERO (TTL > limite x peor_handler), y los
 * valores de fábrica no lo cumplían: 900 contra 50 x 60 = 3000. No era una
 * mala configuración de nadie, venía así, y el aviso sonaba en cada arranque.
 * Peor: el caso que lo rompe es exactamente el que llena el buzón, porque un
 * lote entero de llamadas fiscales en timeout es lo que pasa cuando el SII no
 * contesta. A partir de la fila 15 el reclamo vencía con las demás en vuelo y
 * volvía el doble despacho que el reclamo existe para cerrar.
 *
 * AHORA EL LOTE RENUEVA SU RECLAMO mientras trabaja (ver `renovarReclamo`), así
 * que lo único que tiene que cubrir el TTL es UN handler, con margen para
 * renovar a mitad de camino: **TTL / 2 > peor_handler**. Con eso el TTL puede
 * seguir siendo corto, que es lo que hace que un proceso caído se recupere
 * rápido en vez de dejar sus filas dormidas una hora.
 */
export const RECLAMO_TTL_SEG_POR_DEFECTO = 900;

/**
 * Si ya se consumió la mitad del reclamo. A mitad de camino queda la otra mitad
 * para el handler que está por correr, que es el margen que hace falta.
 */
export function tocaRenovar(vencimiento: Date, ttlSeg: number): boolean {
  return Date.now() >= vencimiento.getTime() - (ttlSeg * 1000) / 2;
}

export interface ProcesarOutboxPendienteOutput {
  procesados: number;
  publicados: number;
  fallidos: number;
  /** Filas que en ESTA corrida cruzaron el tope o lanzaron un error definitivo. */
  fracasados: number;
}

/**
 * El "poller" del outbox transaccional (Track F6): lee filas con
 * `publishedAt IS NULL` (más antiguas primero, con un límite por corrida —
 * mismo criterio de "presupuesto de tiempo" que documenta docs/arquitectura.md,
 * sección "Cron / jobs", para crons multi-tenant) y las redespacha con
 * `DomainEventBus.publishStrict`. Si el despacho de un evento no lanza, se
 * marca `publishedAt = ahora`. Si lanza, se incrementa `attempts` y se guarda
 * `lastError`, y la fila queda pendiente para la corrida siguiente — esto es
 * lo que le da a los fallos de fiscal silenciosos una respuesta real: ya no
 * es "catch + log y listo", es "catch + log + REINTENTAR".
 *
 * PERO EL BUZÓN SE RINDE (P6): reintentar no es la garantía, entregar o avisar
 * lo es. Una fila que agota `OUTBOX_MAX_INTENTOS`, o cuyo handler lanza un
 * `ErrorDefinitivoDeEvento` (el fallo que ningún reintento va a arreglar), se
 * marca `fracasadoEn` y SALE del lote: deja de reintentar y se publica un
 * `outbox.evento-fracasado` para que el fracaso aparezca en la campana y en la
 * bandeja de fracasados, desde donde un admin puede reencolarla. Antes de esto
 * la garantía real era "reintentar para siempre en silencio": los 15 cobros
 * del 23-08 ($53.391 en 'pagado' sin entrar a ninguna caja) solo se vieron
 * porque alguien abrió la tabla a mano.
 *
 * Idempotencia: como el camino rápido (`publish()`, llamado por los casos de
 * uso justo tras `guardar()`) YA pudo haber procesado el mismo evento, este
 * poller puede reprocesar un evento que técnicamente "ya se hizo" — los
 * handlers deben tolerarlo (ver `dte-veredicto.handler.ts` y
 * `comprobante-emitido.handler.ts`).
 */
@Injectable()
export class ProcesarOutboxPendienteUseCase {
  /** La advertencia del TTL corto suena una vez por proceso, no por corrida. */
  private static ttlYaAdvertido = false;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly bus: DomainEventBus,
  ) {}

  async execute(limite = 50): Promise<ProcesarOutboxPendienteOutput> {
    const repo = this.dataSource.getRepository(OutboxEventOrmEntity);
    const ahora = new Date();
    const maxIntentos = Number(process.env.OUTBOX_MAX_INTENTOS ?? MAX_INTENTOS_POR_DEFECTO);
    const margenSeg = Number(
      process.env.OUTBOX_MARGEN_CAMINO_RAPIDO_SEG ?? MARGEN_CAMINO_RAPIDO_SEG_POR_DEFECTO,
    );
    const reclamoTtlSeg = Number(process.env.OUTBOX_RECLAMO_TTL_SEG ?? RECLAMO_TTL_SEG_POR_DEFECTO);
    // El reclamo se renueva sola vez por fila (ver `renovarReclamo`), así que el
    // TTL ya no tiene que cubrir el lote entero: le basta con cubrir DOS veces
    // el peor handler, porque la renovación ocurre a mitad de camino. Si
    // alguien lo baja por debajo de eso, un solo handler lento puede perder el
    // reclamo entre dos renovaciones, y eso sí reabre el doble despacho.
    if (reclamoTtlSeg < PEOR_HANDLER_SEG * 2 && !ProcesarOutboxPendienteUseCase.ttlYaAdvertido) {
      ProcesarOutboxPendienteUseCase.ttlYaAdvertido = true;
      console.warn(
        `[outbox] OUTBOX_RECLAMO_TTL_SEG=${reclamoTtlSeg} es menos del doble de lo que puede ` +
          `tardar un handler (${PEOR_HANDLER_SEG}s): uno lento puede perder el reclamo entre dos renovaciones.`,
      );
    }

    // EL LOTE SE RECLAMA (P6), no se lee: el `find` pelado de antes dejaba que
    // dos pollers (dos réplicas, o el proceso viejo y el nuevo conviviendo
    // durante un despliegue — railway.json deja al viejo atendiendo hasta que
    // el healthcheck del nuevo pasa) levantaran las MISMAS 50 filas y
    // despacharan cada evento dos veces en paralelo. El guard `ejecutando` del
    // scheduler es un booleano en memoria: protege a un proceso de sí mismo y
    // de nadie más. El reclamo es un solo UPDATE atómico: el SELECT interno
    // con FOR UPDATE SKIP LOCKED reparte las filas entre reclamos simultáneos
    // sin bloquear a nadie, y el `next_attempt_at` adelantado las vuelve
    // invisibles para el resto mientras este proceso las trabaja (los locks de
    // fila no sobreviven al statement; la marca sí). El éxito escribe
    // `published_at` y el fallo reescribe su backoff real, así que el TTL del
    // reclamo solo se nota si el proceso muere a mitad del lote.
    //
    // EL RECLAMO COBRA EL INTENTO (`attempts + 1`), no el catch: si la fila
    // mata al proceso (payload que revienta la memoria, cuelgue que el
    // orquestador remata), el catch no corre nunca, y con el contador en el
    // catch la fila volvía eternamente con attempts en cero: reintento
    // infinito sin fracaso, sin aviso, y con todo lo posterior a ella
    // muriendo de hambre porque el lote ordena por created_at. Cobrado al
    // reclamar, cada vuelta deja huella y el tope se cruza igual con crash
    // que con error. El catch ya NO suma: usa el valor que dejó el reclamo.
    //
    // Condición de frescura (`created_at`): ver MARGEN_CAMINO_RAPIDO_SEG_POR_DEFECTO.
    const reclamo = await repo
      .createQueryBuilder()
      .update()
      .set({
        nextAttemptAt: new Date(ahora.getTime() + reclamoTtlSeg * 1000),
        attempts: () => 'attempts + 1',
      })
      .where(
        `id IN (
          SELECT id FROM outbox_events
          WHERE published_at IS NULL
            AND fracasado_en IS NULL
            AND (next_attempt_at IS NULL OR next_attempt_at <= :ahora)
            AND created_at <= :frescuraMaxima
          ORDER BY created_at ASC
          LIMIT :limite
          FOR UPDATE SKIP LOCKED
        )`,
        {
          ahora,
          frescuraMaxima: new Date(ahora.getTime() - margenSeg * 1000),
          limite,
        },
      )
      .returning('id')
      .execute();
    const idsReclamados = (reclamo.raw as Array<{ id: string }>).map((fila) => fila.id);
    if (idsReclamados.length === 0) {
      return { procesados: 0, publicados: 0, fallidos: 0, fracasados: 0 };
    }
    // Releer por id es seguro: las filas reclamadas son invisibles para
    // cualquier otro poller hasta que venza el TTL.
    const pendientes = await repo.find({
      where: { id: In(idsReclamados) },
      order: { createdAt: 'ASC' },
    });

    let publicados = 0;
    let fallidos = 0;
    let fracasadosSinDespachar = 0;

    // La fila que YA gasto sus oportunidades no se despacha de nuevo: como el
    // reclamo cobra el intento, attempts > maxIntentos significa que las
    // corridas anteriores murieron sin llegar al catch (el proceso se cayo con
    // la fila en la mano). Reintentarla es repetir el crash: fracasa aca, con
    // el ultimo error que haya quedado escrito, y suena la campana.
    const agotadas = pendientes.filter((fila) => fila.attempts > maxIntentos);
    for (const fila of agotadas) {
      const motivo =
        fila.lastError ??
        'El proceso se cayo ' + String(fila.attempts) + ' veces con este evento en la mano, sin alcanzar a anotar el error.';
      await repo.update(
        { id: fila.id, publishedAt: IsNull(), fracasadoEn: IsNull() },
        { lastError: motivo, fracasadoEn: new Date(), nextAttemptAt: null },
      );
      fracasadosSinDespachar++;
      await this.avisarFracaso(fila, motivo, fila.attempts);
    }
    const despachables = pendientes.filter((fila) => fila.attempts <= maxIntentos);
    let fracasados = 0;

    let vencimientoDelReclamo = new Date(ahora.getTime() + reclamoTtlSeg * 1000);

    for (const [indice, fila] of despachables.entries()) {
      // La pregunta se hace SIN await: meter uno acá, aunque no renueve,
      // retrasa el despacho un turno del bucle de eventos, y hay una corrida
      // en paralelo que depende de que la fila salga de inmediato.
      if (tocaRenovar(vencimientoDelReclamo, reclamoTtlSeg)) {
        // Las que faltan, incluida esta: las ya resueltas escribieron su
        // `published_at` o su backoff y no son de nadie.
        vencimientoDelReclamo = await this.renovarReclamo(
          repo,
          despachables.slice(indice),
          reclamoTtlSeg,
        );
      }
      try {
        // El scope se abre POR FILA y con el tenant de la COLUMNA: el payload
        // jsonb no lo lleva (un `DomainEvent` solo tiene eventName/aggregateId/
        // occurredOn), así que `fila.tenantId` es la única fuente. Sin esto,
        // todo repositorio tenant-scoped consulta `__default__` y el handler
        // falla o —peor— escribe en un tenant fantasma. Mismo patrón que
        // `FiscalCronsService` y `OnTenantCreadoHandler`.
        //
        // El usuario va explícitamente en null: `execute()` es público, y si
        // algún día se lo cuelga de un endpoint, heredaría el usuario del
        // request y los mappers estamparían a esa persona en eventos ajenos.
        // El local sale de la columna por la misma razón que el tenant: el
        // payload no lo lleva y el poller no está parado en ninguno. Si la
        // fila no tiene local (un producto nuevo, un cliente nuevo) no se abre
        // scope y el handler ve lo mismo de siempre.
        const despachar = () =>
          UsuarioContext.run(null, () =>
            this.bus.publishStrict(fila.payload as unknown as DomainEvent),
          );
        await TenantContext.run(fila.tenantId, () =>
          fila.sucursalId !== null
            ? SucursalContext.runEn(fila.sucursalId, despachar)
            : despachar(),
        );
        // Los dos updates quedan FUERA del scope a propósito: escriben sobre
        // `outbox_events`, que ya trae su propio `tenant_id` en la fila.
        //
        // CONDICIONALES los tres (exito, fracaso, backoff): si este proceso
        // perdio el reclamo (el TTL vencio con la fila en la mano y otra
        // replica la resolvio), escribir a ciegas dejaba estados cruzados
        // (publicada Y fracasada) que volvian mentiroso al reencolar de la
        // bandeja. affected 0 = perdi el reclamo: no cuento nada.
        const exito = await repo.update(
          { id: fila.id, publishedAt: IsNull(), fracasadoEn: IsNull() },
          { publishedAt: new Date(), lastError: null },
        );
        if ((exito.affected ?? 0) > 0) publicados++;
      } catch (err) {
        // El reclamo YA cobro este intento (attempts + 1 en el UPDATE del
        // lote): sumar aca de nuevo contaria doble. `fila` se releyo despues
        // del reclamo, asi que trae el valor cobrado.
        const intentos = fila.attempts;
        const definitivo = buscarErrorDefinitivo(err);
        const mensaje =
          definitivo?.message ?? (err instanceof Error ? err.message : String(err));
        const codigo = codigoDelError(err);
        if (definitivo !== null || intentos >= maxIntentos) {
          // Se rinde: un error definitivo no mejora reintentando, y agotar el
          // tope significa que esto no es un outage. La fila sale del lote
          // (`fracasadoEn`) y el fracaso se AVISA, porque un fracaso que solo
          // vive en una columna es indistinguible del silencio.
          const escrito = await repo.update(
            { id: fila.id, publishedAt: IsNull(), fracasadoEn: IsNull() },
            { lastError: mensaje, fracasadoEn: new Date(), nextAttemptAt: null },
          );
          if ((escrito.affected ?? 0) > 0) {
            fracasados++;
            await this.avisarFracaso(fila, mensaje, intentos, codigo);
          }
        } else {
          const espera = Math.min(BACKOFF_BASE_SEG * 2 ** (intentos - 1), BACKOFF_TECHO_SEG);
          const escrito = await repo.update(
            { id: fila.id, publishedAt: IsNull(), fracasadoEn: IsNull() },
            { lastError: mensaje, nextAttemptAt: new Date(Date.now() + espera * 1000) },
          );
          if ((escrito.affected ?? 0) > 0) fallidos++;
        }
      }
    }

    return {
      procesados: pendientes.length,
      publicados,
      fallidos,
      fracasados: fracasados + fracasadosSinDespachar,
    };
  }

  /**
   * EXTIENDE EL RECLAMO SOBRE LO QUE FALTA, ANTES DE QUE VENZA.
   *
   * Un lote lento tardaba más que su propio reclamo y lo perdía con filas en
   * vuelo: otra réplica las levantaba y el mismo evento se despachaba dos veces
   * en paralelo. Subir el TTL hasta cubrir el lote entero lo cerraba, pero a
   * cambio de que un proceso caído dejara sus filas dormidas casi una hora, y
   * la fila dormida de un cobro es plata que no entra a la caja.
   *
   * Renovando no hay que elegir: el TTL se mantiene corto (recuperación rápida
   * si el proceso muere) y el lote lo estira mientras siga vivo.
   *
   * SE RENUEVA A MITAD DE CAMINO, no al borde: entre dos renovaciones corre un
   * handler, así que el margen que hace falta es uno, y a mitad del TTL queda
   * la otra mitad para el que está por correr.
   *
   * NO COBRA INTENTO. El intento lo cobra el reclamo, una vez por corrida;
   * sumarlo acá haría fracasar por tope a un lote que solo fue lento. Y escribe
   * condicional por la misma razón que el resto: si el reclamo ya se perdió, no
   * se le pisa el trabajo a quien lo tomó.
   */
  private async renovarReclamo(
    repo: Repository<OutboxEventOrmEntity>,
    porDespachar: OutboxEventOrmEntity[],
    ttlSeg: number,
  ): Promise<Date> {
    const nuevoVencimiento = new Date(Date.now() + ttlSeg * 1000);
    if (porDespachar.length === 0) return nuevoVencimiento;

    await repo.update(
      { id: In(porDespachar.map((fila) => fila.id)), publishedAt: IsNull(), fracasadoEn: IsNull() },
      { nextAttemptAt: nuevoVencimiento },
    );
    return nuevoVencimiento;
  }

  /**
   * Publica `outbox.evento-fracasado` por el camino RÁPIDO (best-effort),
   * nunca por el propio outbox: encolar el fracaso en la cola que acaba de
   * fracasar sería fabricar la recursión del mismo problema. Se abre el scope
   * del tenant de la fila para que el handler de notificaciones escriba el
   * aviso en el negocio correcto, y el usuario va en null como en todo
   * despacho del poller. Si el aviso no sale, el fracaso NO se pierde: la
   * bandeja (`GET /outbox/fracasados`) es la fuente de verdad.
   */
  private async avisarFracaso(
    fila: OutboxEventOrmEntity,
    motivo: string,
    intentos: number,
    codigo: string | null = null,
  ): Promise<void> {
    try {
      await TenantContext.run(fila.tenantId, () =>
        UsuarioContext.run(null, () =>
          this.bus.publish([
            new EventoDeOutboxFracasadoEvent(fila.id, fila.eventName, motivo, intentos, codigo),
          ]),
        ),
      );
    } catch (err) {
      // `publish()` ya traga los errores de sus handlers; esto cubre lo demás
      // (el propio bus). Un aviso caído no puede frenar el resto del lote.
      console.error(`[outbox] no se pudo avisar el fracaso de ${fila.id}:`, resumenDelError(err));
    }
  }
}

/**
 * EL CÓDIGO DEL ERROR DE NEGOCIO, si lo hay (R1.6 del repaso fiscal, 02-12-2026).
 *
 * El aviso de la campana elegía qué decir buscando palabras en el motivo
 * ("folio"), y se equivocaba: la nota que espera su factura ("no tiene folio")
 * y el folio de la caja que no vale salían como "se acabaron los folios". El
 * `code` de las excepciones del dominio es contrato y no cambia con la
 * redacción. Se busca en el error y en su cadena de `cause`, y solo un código
 * en SCREAMING_SNAKE: el de Postgres ('23505') no tiene esa forma. Uno de Node
 * ('ECONNRESET') sí, pero el aviso no lo conoce y dice lo de siempre.
 */
export function codigoDelError(err: unknown): string | null {
  const visitados = new Set<unknown>();
  let actual: unknown = err;
  while (actual instanceof Error && !visitados.has(actual)) {
    visitados.add(actual);
    const codigo = (actual as Error & { code?: unknown }).code;
    if (typeof codigo === 'string' && /^[A-Z][A-Z0-9_]+$/.test(codigo)) return codigo;
    actual = (actual as Error & { cause?: unknown }).cause;
  }
  return null;
}
