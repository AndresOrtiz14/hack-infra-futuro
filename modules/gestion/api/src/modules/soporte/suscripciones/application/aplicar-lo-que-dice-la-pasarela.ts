import { EventPublisher } from '@shared/application/event-publisher';
import { Suscripcion } from '../domain/entities/suscripcion.entity';
import { SuscripcionRepository } from '../domain/repositories/suscripcion.repository';
import { SuscripcionExterna } from './ports/pasarela-de-cobro.port';
import { RegistroDePagosPort } from './ports/registro-de-pagos.port';
import { TarifasPort } from './ports/tarifas.port';

export interface ResumenDeLoAplicado {
  registrados: number;
  yaEstaban: number;
}

/**
 * LO QUE DICE LA PASARELA, LLEVADO AL NEGOCIO.
 *
 * Es el único camino por el que un cobro de la pasarela mueve algo acá, y lo
 * usan los cuatro que se enteran de algo: la vuelta de la inscripción, el aviso
 * de un pago, la sincronización diaria y la cancelación. Que sea uno solo es lo
 * que hace que un pago avisado por dos lados cuente una vez.
 *
 * - Cada cobro PAGADO se entrega al registro de pagos con su referencia única.
 *   Si ya estaba, el registro contesta `ya_estaba` y no corre el mes de nuevo
 *   (O3-RN1). Por eso se pueden reenviar todos los pagados cada vez: repetir es
 *   gratis y es lo que tapa un aviso que no llegó (O3-RF7).
 * - El estado de la suscripción se recalcula desde lo que la pasarela dice.
 *
 * No toma candado: lo toma quien lo llama (ver `CandadoDelNegocioPort`, que no
 * se anida).
 */
export class AplicarLoQueDiceLaPasarela {
  constructor(
    private readonly suscripciones: SuscripcionRepository,
    private readonly pagos: RegistroDePagosPort,
    private readonly publisher: EventPublisher,
    private readonly tarifas: TarifasPort,
  ) {}

  async aplicar(suscripcion: Suscripcion, externa: SuscripcionExterna, ahora: Date): Promise<ResumenDeLoAplicado> {
    const resumen: ResumenDeLoAplicado = { registrados: 0, yaEstaban: 0 };

    const pagados = externa.cobros
      .filter((cobro) => cobro.estado === 'pagado')
      .sort((a, b) => a.periodoDesde.getTime() - b.periodoDesde.getTime());

    for (const cobro of pagados) {
      const resultado = await this.pagos.registrarPagoConTarjeta({
        negocioId: suscripcion.negocioId,
        proveedor: suscripcion.proveedor,
        referencia: cobro.referencia,
        plan: suscripcion.plan,
        periodicidad: suscripcion.periodicidad,
        monto: cobro.monto,
        periodoDesde: cobro.periodoDesde,
        periodoHasta: cobro.periodoHasta,
      });
      if (resultado === 'registrado') {
        resumen.registrados += 1;
      } else {
        resumen.yaEstaban += 1;
      }
    }

    const impagos = externa.cobros
      .filter((cobro) => cobro.estado === 'impago')
      .sort((a, b) => a.periodoDesde.getTime() - b.periodoDesde.getTime());
    const rechazado = impagos.find((cobro) => cobro.rechazado) ?? null;
    const conCobroRechazado = externa.morosa || rechazado !== null;
    // EL COBRO QUE SE LE CUENTA AL DUEÑO. Si la pasarela marca morosa la
    // suscripción y sus importes no traen el contador de intentos (los de
    // `subscription/get` vienen recortados), ninguno sale "rechazado" y el
    // aviso quedaría sin monto y sin fecha; y no habría otro, porque el estado
    // ya pasó a `con_problemas`. El impago más viejo es el que la tiene
    // vencida: de ahí sale el monto que se intentó cobrar.
    const delAviso = rechazado ?? (conCobroRechazado ? (impagos[0] ?? null) : null);
    const ultimoPagado = pagados.length === 0 ? null : pagados[pagados.length - 1];

    suscripcion.aplicarEstadoDeLaPasarela(
      {
        terminada: externa.terminada,
        cancelaAlFinDelPeriodo: externa.cancelaAlFinDelPeriodo,
        conCobroRechazado,
        proximoCobro: externa.proximoCobro,
        cobroRechazado:
          delAviso === null
            ? null
            : {
                referencia: delAviso.referencia,
                monto: delAviso.monto,
                cubiertoHasta: ultimoPagado?.periodoHasta ?? null,
              },
      },
      ahora,
    );
    // SE VIENE EL COBRO DEL AÑO: si faltan siete días o menos, el aviso al
    // dueño (una vez por cobro). El monto es el del último año que se cobró,
    // porque un plan de Flow no cambia de precio; el primer año, el de hoy.
    suscripcion.avisarCobroAnualSiToca(
      ultimoPagado?.monto ?? this.tarifas.monto(suscripcion.plan, 'anual'),
      ahora,
    );
    await this.suscripciones.guardar(suscripcion);
    // Después de guardar y no antes: solo se avisa de lo que quedó escrito.
    await this.publisher.publish(suscripcion.pullDomainEvents());

    return resumen;
  }
}
