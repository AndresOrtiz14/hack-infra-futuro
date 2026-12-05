import { Logger } from '@nestjs/common';
import { Suscripcion } from '../domain/entities/suscripcion.entity';
import { SuscripcionRepository } from '../domain/repositories/suscripcion.repository';
import { PlanContratado } from '../domain/value-objects/plan-contratado';
import { AplicarLoQueDiceLaPasarela } from './aplicar-lo-que-dice-la-pasarela';
import { DatosDelNegocioParaCobrar, DatosDelNegocioPort } from './ports/datos-del-negocio.port';
import { PasarelaDeCobroPort } from './ports/pasarela-de-cobro.port';
import { PruebaDelNegocioPort } from './ports/prueba-del-negocio.port';
import { TarifasPort } from './ports/tarifas.port';
import { PonerAdicionalesAlContratar } from './poner-adicionales-al-contratar';

/**
 * DESDE CUÁNDO COBRA UNA SUSCRIPCIÓN NUEVA.
 *
 * Si el negocio ya tiene pagado ESE MISMO plan más allá de ahora (canceló y
 * vuelve a contratar antes de que se le acabe lo pagado), el primer cobro es el
 * día en que se acaba. Cobrar al suscribir era cobrarle dos veces los mismos
 * días: el pago nuevo solo corre el `pagadoHasta` al mayor de los dos, así que
 * pagaba un mes entero para ganar uno o dos días.
 *
 * Con otro plan, o sin nada pagado, se cobra al suscribir, como siempre:
 * cambiar de plan sigue siendo cancelar y contratar el otro (O3-RF10). Las
 * excepciones son el anual del que nunca pagó, que parte con un mes gratis
 * (`CompletarInscripcion.inicioConMesGratis`), y el que paga en plena prueba,
 * que empieza a pagar cuando termina (`inicioAlTerminarLaPrueba`).
 *
 * Mensual o anual da lo mismo acá: el que pagaba un mes y se pasa al anual del
 * mismo plan empieza a pagar el año cuando se le acaba el mes.
 */
export function inicioDelPrimerCobro(
  pagado: DatosDelNegocioParaCobrar['pagado'],
  plan: PlanContratado,
  ahora: Date,
): Date | null {
  if (pagado === null || pagado.plan !== plan || pagado.hasta.getTime() <= ahora.getTime()) {
    return null;
  }
  return pagado.hasta;
}

/**
 * EL QUE PAGA EN PLENA PRUEBA NO PIERDE LOS DÍAS QUE LE QUEDABAN (28-11-2026).
 *
 * Pagar mensual el día 5 de la prueba cobraba ese día y el pago borraba la
 * prueba: perdía 25 días que ya eran suyos. El anual ya los respetaba (su mes
 * gratis parte al terminar la prueba). Ahora el primer cobro es el día en que
 * termina la prueba, y hasta entonces el negocio sigue en prueba.
 *
 * Solo para el que nunca activó un plan (`prueba` no nula) y todavía tiene
 * días. Y no para el que ya recibió el mes gratis del anual: su prueba quedó
 * estirada hasta el fin de ese mes, y pasarse al mensual no se lo regala
 * (`CompletarInscripcion.inicioConMesGratis`).
 */
export function inicioAlTerminarLaPrueba(
  prueba: DatosDelNegocioParaCobrar['prueba'],
  mesGratisHasta: Date | null,
  ahora: Date,
): Date | null {
  if (prueba === null || prueba.hasta === null || mesGratisHasta !== null) {
    return null;
  }
  return prueba.hasta.getTime() > ahora.getTime() ? prueba.hasta : null;
}

/**
 * COMPLETAR UNA INSCRIPCIÓN DE TARJETA (O3-RF5): lo que pasa cuando la pasarela
 * confirma que la tarjeta quedó inscrita. Lo usan la vuelta del navegador y,
 * si esa no llega, la revisión de inscripciones: es el mismo trabajo con el
 * mismo token.
 *
 * Con el token se le pregunta a la pasarela qué pasó; lo que traiga el POST no
 * se cree (O3-RN1). Si la tarjeta quedó inscrita, y es del cliente de ESTA
 * suscripción, se crea la suscripción en la pasarela y se aplica lo que
 * conteste (que puede traer ya el primer cobro).
 *
 * COMPLETAR DOS VECES NO CREA OTRA SUSCRIPCIÓN. La segunda encuentra la
 * suscripción ya creada y solo anota la tarjeta; es el mismo camino que usa
 * cambiar la tarjeta. Y si la primera alcanzó a crearla en la pasarela pero no
 * a guardarla acá, la segunda la encuentra en la pasarela y la adopta.
 *
 * No toma candado: lo toma quien lo llama (ver `CandadoDelNegocioPort`, que no
 * se anida). Nunca lanza por un problema de la pasarela.
 */
export class CompletarInscripcion {
  private readonly logger = new Logger(CompletarInscripcion.name);

  constructor(
    private readonly suscripciones: SuscripcionRepository,
    private readonly pasarela: PasarelaDeCobroPort,
    private readonly negocios: DatosDelNegocioPort,
    private readonly tarifas: TarifasPort,
    private readonly aplicador: AplicarLoQueDiceLaPasarela,
    private readonly prueba: PruebaDelNegocioPort,
    private readonly adicionales: PonerAdicionalesAlContratar,
  ) {}

  /**
   * `ok` si la suscripción quedó cobrando bien, o si la tarjeta nueva quedó
   * inscrita; `error` si la tarjeta no quedó inscrita o el primer cobro rebotó.
   */
  async completar(suscripcion: Suscripcion, token: string, ahora: Date): Promise<'ok' | 'error'> {
    if (this.pasarela.nombre === 'apagada' || suscripcion.proveedor !== this.pasarela.nombre) {
      return 'error';
    }

    let quedoCreadaEnLaPasarela = false;
    try {
      const inscripcion = await this.pasarela.resultadoDeInscripcion(token);
      // El token tiene que ser de una inscripción de ESTE cliente: un token
      // válido de otro negocio no le inscribe nada a este.
      const clienteExternoId = inscripcion.clienteExternoId;
      if (!inscripcion.inscrita || clienteExternoId === null || clienteExternoId !== suscripcion.clienteExternoId) {
        return 'error';
      }
      if (inscripcion.tarjeta !== null) {
        suscripcion.registrarTarjeta(inscripcion.tarjeta, ahora);
      }

      if (!suscripcion.necesitaSuscripcionExterna()) {
        // Cambio de tarjeta (o la misma inscripción completada dos veces): la
        // tarjeta nueva quedó inscrita, y eso es lo que se le contesta. Si había
        // un cobro rechazado, el aviso lo sigue mostrando hasta que la pasarela
        // lo reintente y salga.
        suscripcion.resolverInscripcion(token, ahora);
        await this.suscripciones.guardar(suscripcion);
        return 'ok';
      }

      // Antes de dar la inscripción por resuelta: el mes gratis se guarda en el
      // camino, y con el token todavía anotado la revisión puede reintentar.
      const negocio = await this.negocios.buscar(suscripcion.negocioId);
      const inicio =
        inicioDelPrimerCobro(negocio?.pagado ?? null, suscripcion.plan, ahora) ??
        (await this.inicioConMesGratis(suscripcion, negocio, ahora)) ??
        inicioAlTerminarLaPrueba(negocio?.prueba ?? null, suscripcion.mesGratisHasta, ahora);

      // Resuelta. Si lo de abajo falla antes de guardar, el token sigue
      // anotado en la base y la revisión lo vuelve a intentar.
      suscripcion.resolverInscripcion(token, ahora);
      const solicitud = {
        clienteExternoId,
        plan: suscripcion.plan,
        periodicidad: suscripcion.periodicidad,
        monto: this.tarifas.monto(suscripcion.plan, suscripcion.periodicidad),
        inicio,
      };
      // LA TARJETA NO SE COBRA DOS VECES (auditoría del 12-11). Si la pasarela
      // creó la suscripción y la respuesta se perdió (se pasaron los 15 s, falló
      // el guardado, se reinició el proceso), la revisión de inscripciones
      // vuelve por acá a los minutos. Crear otra dejaba al dueño con dos
      // suscripciones cobrándole el plan, y una que acá nadie veía. Antes de
      // crear, se pregunta si ya tiene una viva a ese plan, y se adopta.
      const yaCreada = await this.pasarela.suscripcionVivaDelCliente(solicitud);
      if (yaCreada !== null) {
        this.logger.warn(
          `La suscripción ${suscripcion.id.toString()} ya tenía la ${yaCreada.id} viva en la pasarela: se adopta en vez de crear otra.`,
        );
      }
      const externa = yaCreada ?? (await this.pasarela.crearSuscripcion(solicitud));
      // El vínculo se guarda antes de aplicar los cobros: si lo que sigue
      // falla, la sincronización diaria la encuentra y termina el trabajo, en
      // vez de quedar una suscripción cobrando en la pasarela que acá no existe.
      suscripcion.vincular(externa.id, ahora);
      await this.suscripciones.guardar(suscripcion);
      quedoCreadaEnLaPasarela = true;
      await this.adicionales.poner(suscripcion, externa, inicio, ahora);
      await this.aplicador.aplicar(suscripcion, externa, ahora);

      return suscripcion.estado.tieneProblemas() ? 'error' : 'ok';
    } catch (error) {
      this.logger.error(
        `La inscripción de tarjeta de la suscripción ${suscripcion.id.toString()} no se pudo completar`,
        error instanceof Error ? error.stack : String(error),
      );
      // Si la suscripción ya quedó creada y guardada, la tarjeta está inscrita
      // y la pasarela va a cobrar: lo que falló (registrar el primer pago) lo
      // termina el aviso del pago o la sincronización diaria.
      return quedoCreadaEnLaPasarela ? 'ok' : 'error';
    }
  }

  /**
   * EL MES GRATIS DEL PLAN ANUAL: el primer cobro es cuando termina, y hasta
   * entonces el negocio sigue en prueba. `null` si no le toca (se cobra al
   * suscribir).
   *
   * Le toca al anual del que NUNCA ACTIVÓ UN PLAN, y una sola vez por negocio.
   * El que canceló en pleno mes gratis y vuelve al anual no recibe otro, pero
   * tampoco paga los días que ya tenía regalados: parte el mismo día de antes.
   *
   * El orden protege los reintentos (la revisión de inscripciones vuelve a
   * pasar por acá si algo falla después): la fecha se anota y se guarda ANTES
   * de estirar la prueba, así que repetir llega a la misma fecha y no suma un
   * mes más. Y estirar la prueba hasta una fecha no suma días. Se llama con la
   * inscripción todavía en curso: guardar acá no la da por resuelta.
   */
  private async inicioConMesGratis(
    suscripcion: Suscripcion,
    negocio: DatosDelNegocioParaCobrar | null,
    ahora: Date,
  ): Promise<Date | null> {
    if (suscripcion.periodicidad !== 'anual' || negocio === null || negocio.prueba === null) {
      return null;
    }
    if (suscripcion.darMesGratis(this.tarifas.finDelMesGratis(negocio.prueba.hasta, ahora), ahora)) {
      await this.suscripciones.guardar(suscripcion);
    }
    const hasta = suscripcion.mesGratisHasta;
    if (hasta === null || hasta.getTime() <= ahora.getTime()) {
      return null;
    }
    await this.prueba.cubrirHasta(suscripcion.negocioId, hasta);
    return hasta;
  }
}
