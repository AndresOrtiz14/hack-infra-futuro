import { diaChileno } from '@shared/domain/dia-chileno';
import {
  PeriodoDeAdicionales,
  diaMasMeses,
  periodoMensualDesde,
} from '../domain/value-objects/periodo-de-adicionales';
import { Periodicidad } from '../domain/value-objects/plan-contratado';
import { SuscripcionExterna } from './ports/pasarela-de-cobro.port';

/**
 * EL MES QUE ESTÁ CORRIENDO PARA LOS ADICIONALES, según lo que dice la pasarela.
 *
 * Mensual: el período del cobro de la suscripción. Anual: el mes de sus cobros
 * mensuales, contado desde el día en que se cobró el año; `null` mientras el
 * año no se haya cobrado (el mes gratis, o un cobro corrido).
 */
export function periodoDeAdicionalesEnCurso(
  periodicidad: Periodicidad,
  externa: SuscripcionExterna,
  ahora: Date,
): PeriodoDeAdicionales | null {
  const hoy = diaChileno(ahora);
  const cubreHoy = (cobro: SuscripcionExterna['cobros'][number]) =>
    diaChileno(cobro.periodoDesde) <= hoy && hoy < diaChileno(cobro.periodoHasta);

  if (periodicidad === 'anual') {
    const anio = externa.cobros.filter((cobro) => cobro.estado === 'pagado' && cubreHoy(cobro)).pop();
    return anio === undefined ? null : periodoMensualDesde(diaChileno(anio.periodoDesde), hoy);
  }

  const mes = externa.cobros.filter((cobro) => cobro.estado !== 'anulado' && cubreHoy(cobro)).pop();
  if (mes !== undefined) {
    return { desde: diaChileno(mes.periodoDesde), hasta: diaChileno(mes.periodoHasta) };
  }
  if (externa.proximoCobro === null) {
    return null;
  }
  const hasta = diaChileno(externa.proximoCobro);
  return { desde: diaMasMeses(hasta, -1), hasta };
}
