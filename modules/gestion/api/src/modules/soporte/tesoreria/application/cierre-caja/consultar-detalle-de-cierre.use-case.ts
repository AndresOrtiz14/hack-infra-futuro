import { CierreDelHistorial, HistorialDeCierresPort } from '../ports/historial-de-cierres.port';
import { CobroDeTarjetaDelTurno, CobrosDeTarjetaDelTurnoPort } from '../ports/cobros-de-tarjeta-del-turno.port';
import { FotoDeVoucherPort } from '../ports/foto-de-voucher.port';
import { CierreCajaNoEncontradoException } from '../../tesoreria.exceptions';
import { Sugerencia, sugerenciasDeTarjeta } from './sugerencias-de-tarjeta';

export interface DetalleDeCierre {
  cierre: CierreDelHistorial;
  /** La línea de tarjeta con el voucher, o null si el turno no tuvo tarjeta. */
  tarjeta: {
    esperado: number;
    declarado: number | null;
    descuadre: number | null;
    operaciones: number | null;
    tieneFoto: boolean;
  } | null;
  /** Los cobros de tarjeta del turno, uno por uno, anulados incluidos y marcados. */
  cobrosDeTarjeta: CobroDeTarjetaDelTurno[];
  /** Sistema contra voucher: cantidad y suma. Null si no hubo tarjeta. */
  comparacion: {
    cobrosDelSistema: number;
    sumaDelSistema: number;
    operacionesDelVoucher: number | null;
    totalDelVoucher: number | null;
  } | null;
  /** Vacío si no hay descuadre de tarjeta (no ruido). */
  sugerencias: Sugerencia[];
}

/**
 * EL DETALLE DE UN CIERRE (C3-RF2): la cabecera del historial más la ventana
 * viva de la tarjeta: los cobros del turno al lado del voucher, la comparación
 * y las sugerencias ante un descuadre. Lo congelado es el cierre; el detalle
 * se calcula por consulta cada vez (C3-RN4), así una anulación posterior se
 * refleja y la sugerencia deja de aparecer.
 */
export class ConsultarDetalleDeCierreUseCase {
  constructor(
    private readonly historial: HistorialDeCierresPort,
    private readonly cobros: CobrosDeTarjetaDelTurnoPort,
    private readonly fotos: FotoDeVoucherPort,
  ) {}

  async execute(cierreId: string): Promise<DetalleDeCierre> {
    const cierre = await this.historial.buscar(cierreId);
    if (cierre === null) {
      throw new CierreCajaNoEncontradoException(cierreId);
    }
    // El turno va de la apertura al cierre; abierto, hasta ahora.
    const desde = new Date(cierre.fecha);
    let hasta = cierre.cerradoEn ? new Date(cierre.cerradoEn) : new Date();
    // El turno reabierto cuenta la tarjeta del local hasta su cierre original:
    // lo de después es de la caja que abrió después.
    if (cierre.corteDelLocal && new Date(cierre.corteDelLocal) < hasta) hasta = new Date(cierre.corteDelLocal);
    const cobrosDeTarjeta = await this.cobros.listar({ desde, hasta, sucursalId: cierre.sucursalId });

    const lineaTarjeta = cierre.lineas.find((l) => l.medio === 'tarjeta');
    if (lineaTarjeta === undefined && cobrosDeTarjeta.length === 0) {
      return { cierre, tarjeta: null, cobrosDeTarjeta: [], comparacion: null, sugerencias: [] };
    }
    // Lo vivo suma las devoluciones a la tarjeta, que vienen en negativo: esa
    // plata no va a llegar (S61). Pero no son operaciones de venta del voucher,
    // así que no se cuentan ni se buscan como duplicados.
    const vivos = cobrosDeTarjeta.filter((c) => !c.anulado);
    const cobrosVivos = vivos.filter((c) => c.devolucion !== true);
    const tarjeta = {
      esperado: lineaTarjeta?.esperado ?? vivos.reduce((s, c) => s + c.monto, 0),
      declarado: lineaTarjeta?.declarado ?? null,
      descuadre: lineaTarjeta?.descuadre ?? null,
      operaciones: lineaTarjeta?.operaciones ?? null,
      tieneFoto: await this.fotos.tieneFoto(cierreId),
    };
    const comparacion = {
      cobrosDelSistema: cobrosVivos.length,
      sumaDelSistema: vivos.reduce((s, c) => s + c.monto, 0),
      operacionesDelVoucher: tarjeta.operaciones,
      totalDelVoucher: tarjeta.declarado,
    };
    // Las sugerencias comparan contra lo VIVO de hoy, no contra el esperado
    // congelado: si ya se anuló el duplicado, la suma viva baja y la sugerencia
    // se apaga sola. El esperado congelado queda como registro.
    const sugerencias = sugerenciasDeTarjeta(
      { esperado: comparacion.sumaDelSistema, declarado: tarjeta.declarado, operaciones: tarjeta.operaciones },
      cobrosVivos.map((c) => ({ cobroId: c.cobroId, fecha: c.fecha, monto: c.monto })),
    );
    return { cierre, tarjeta, cobrosDeTarjeta, comparacion, sugerencias };
  }
}
