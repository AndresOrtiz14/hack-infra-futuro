import { EventPublisher } from '@shared/application/event-publisher';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { DestinoPorMedioRepository, DestinoPorMedio } from '../../domain/repositories/destino-por-medio.repository';
import { Cuenta } from '../../domain/entities/cuenta.entity';
import { TipoCuenta } from '../../domain/value-objects/tipo-cuenta.vo';

export interface SembrarCuentasPorDefectoOutput {
  creado: boolean;
  cajaId: string | null;
}

/**
 * LAS TRES CUENTAS CON LAS QUE NACE UN NEGOCIO, y a qué medio va cada una.
 *
 * Hasta acá un negocio nacía sin cuentas: el dueño creaba una a mano ("Caja")
 * y ahí iba TODO, efectivo y tarjeta mezclados. Nadie configura lo que no ve.
 * Por eso se siembran solas, con nombres claros, y ya asignadas:
 *
 *   Caja                            → efectivo          (tipo caja: es del local, se arquea)
 *   Máquina de tarjetas por cobrar  → débito y crédito  (billetera: es del negocio)
 *   Banco                           → transferencia y cheque (banco: es del negocio)
 *
 * El dueño puede renombrar, agregar y reasignar después. Lo que no puede es
 * arrancar sin nada, porque eso es lo que dejaba el saldo del cajón mintiendo.
 *
 * DOS MOMENTOS, DOS COMPORTAMIENTOS:
 * - Al nacer el negocio (casa matriz): crea las tres y asigna los cinco medios.
 * - Al abrir un local nuevo: crea SOLO su Caja (el cajón es de cada local) y
 *   asigna efectivo; débito, crédito, transferencia y cheque quedan resueltos
 *   por la configuración del negocio (sin local), que el repo consulta como
 *   respaldo. Las cuentas de banco y billetera se comparten: nadie tiene un
 *   Transbank por local.
 *
 * IDEMPOTENTE, Y CONTRA UN NEGOCIO PERSONALIZADO, NO SOLO CONTRA UNO RECIÉN
 * NACIDO: si en este alcance HUBO alguna vez una cuenta de tipo caja, no se
 * toca nada, aunque hoy esté desactivada.
 *
 * La distinción es el hallazgo (revisión adversaria del 25-08). Antes se
 * miraban solo las ACTIVAS, así que "nunca hubo caja" y "hubo y el dueño la
 * apagó" eran el mismo estado. Escena real: el dueño remapea `efectivo` a otra
 * cuenta y desactiva la Caja sembrada de un local — algo que el frente B1
 * permite justamente cuando ningún medio le apunta. Después alguien aprieta
 * reparar, se re-entrega `sucursal.abierta`, y acá se le fabricaba una Caja
 * nueva, marcada PRINCIPAL, y se le devolvía `efectivo` a esa caja recién
 * creada. La plata del sábado entraba a una caja que el dueño había decidido
 * que no existiera, y su configuración quedaba revertida en silencio.
 */
export class SembrarCuentasPorDefectoUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly destinos: DestinoPorMedioRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: { esCasaMatriz: boolean }): Promise<SembrarCuentasPorDefectoOutput> {
    const existentes = await this.cuentas.listarActivas();
    // "¿Alguna vez hubo caja acá?", no "¿hay una prendida?". Ver el docstring.
    const historicas = await this.cuentas.listarTodas();
    if (historicas.some((c) => c.tipo.esCaja())) {
      // El id que se devuelve es el de una caja ACTIVA, si queda alguna: quien
      // lo use va a mandarle plata, y una cuenta apagada no puede recibirla.
      // `null` es la respuesta honesta cuando el dueño las apagó todas.
      const activa = existentes.find((c) => c.tipo.esCaja());
      return { creado: false, cajaId: activa?.id.toString() ?? null };
    }

    const caja = Cuenta.crear({ nombre: 'Caja', tipo: TipoCuenta.CAJA });
    caja.marcarPrincipal();
    await this.cuentas.guardar(caja);
    await this.publisher.publish(caja.pullDomainEvents());

    const destinos: DestinoPorMedio[] = [{ medio: 'efectivo', cuentaId: caja.id }];

    if (input.esCasaMatriz) {
      // Las del negocio nacen una sola vez, con la casa matriz. Si ya existen
      // (una migración las creó antes), se reusan por tipo en vez de duplicar.
      const transbank =
        // Del negocio: la cuenta de una máquina integrada es billetera, pero de
        // su local, y no puede terminar recibiendo el débito de todos.
        existentes.find((c) => c.tipo.codigo === 'billetera_digital' && !c.esDelLocal) ??
        // El nombre es solo lo que lee el dueño (antes "Transbank por cobrar",
        // pero no toda máquina es Transbank): nadie la busca por nombre.
        (await this.crearYPublicar(
          Cuenta.crear({ nombre: 'Máquina de tarjetas por cobrar', tipo: TipoCuenta.BILLETERA_DIGITAL }),
        ));
      const banco =
        existentes.find((c) => c.tipo.codigo === 'banco') ??
        (await this.crearYPublicar(Cuenta.crear({ nombre: 'Banco', tipo: TipoCuenta.BANCO })));
      destinos.push(
        { medio: 'debito', cuentaId: transbank.id },
        { medio: 'credito', cuentaId: transbank.id },
        { medio: 'transferencia', cuentaId: banco.id },
        { medio: 'cheque', cuentaId: banco.id },
      );
    }

    // El mapa del alcance actual. En un local nuevo queda solo `efectivo`; el
    // resto lo resuelve la configuración del negocio (ver el repo).
    //
    // LO QUE YA SE DECIDIÓ ACÁ NO SE PISA: si el dueño mandó `efectivo` a otra
    // cuenta, la siembra no se lo devuelve a la Caja. Se compara contra
    // `listarDelAlcance()` y no contra `listar()` a propósito — `listar()` trae
    // también lo HEREDADO del negocio, y con eso un local nuevo nunca se
    // quedaría con su propia Caja de efectivo: heredaría la de la casa matriz y
    // su cajón entraría a la caja de otro local.
    const propios = new Set((await this.destinos.listarDelAlcance()).map((d) => d.medio));
    const actuales = await this.destinos.listar();
    const fusion = new Map(actuales.map((d) => [d.medio, d]));
    for (const d of destinos) {
      if (!propios.has(d.medio)) fusion.set(d.medio, d);
    }
    await this.destinos.guardar([...fusion.values()]);

    return { creado: true, cajaId: caja.id.toString() };
  }

  private async crearYPublicar(cuenta: Cuenta): Promise<Cuenta> {
    await this.cuentas.guardar(cuenta);
    await this.publisher.publish(cuenta.pullDomainEvents());
    return cuenta;
  }
}
