import { DatosDeVigencia, VigenciaDelPlan, diasDeGraciaDelNegocio, vigenciaDelPlan } from '../../domain/vigencia-del-plan';
import { SuscripcionDelNegocio } from '../ports/cobro-del-plan.port';

/** Los días que rigen la gracia, leídos de las perillas del plan (`politica-del-plan.ts`). */
export interface DiasDelPlan {
  /** Gracia de la prueba. */
  prueba: number;
  /** Gracia de lo pagado. */
  loPagado: number;
  /** Los que se suman mientras la pasarela reintenta el cobro de la tarjeta. */
  extraConReintento: number;
  /** Desde qué día sin pagar solo se vende. */
  hastaLaPausa: number;
}

/**
 * EN QUÉ ESTÁ EL PLAN DE UN NEGOCIO, CON LO QUE DICE LA PASARELA: la cuenta
 * que hacen "Mi plan" y la consola de la plataforma (29-11-2026, #158).
 *
 * La consola armaba la suya aparte y sin los días de reintento de la tarjeta,
 * así que al negocio con la tarjeta rebotada le mostraba una fecha de gracia
 * siete días antes que la que veía el negocio. Ahora las dos llaman a esto.
 */
export function vigenciaDelNegocio(
  datos: DatosDeVigencia,
  suscripcion: Pick<SuscripcionDelNegocio, 'estado'> | null,
  dias: DiasDelPlan,
  ahora: Date,
): VigenciaDelPlan {
  const cobroFallido = suscripcion?.estado === 'con_problemas';
  return vigenciaDelPlan(
    datos,
    ahora,
    // La de lo pagado si pagó; la de la prueba, alargada si la pasarela reintenta.
    diasDeGraciaDelNegocio(
      datos,
      { prueba: dias.prueba, loPagado: dias.loPagado, extraConReintento: dias.extraConReintento },
      cobroFallido,
    ),
    { cobroFallido, renuevaSolo: suscripcion?.estado === 'activa' },
    dias.hastaLaPausa,
  );
}
