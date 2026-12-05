import { DondeCancelar, IntentoCobroPos } from '../domain/entities/intento-cobro-pos.entity';
import { CodigoEstadoIntentoPos } from '../domain/value-objects/estado-intento-pos.vo';
import { TarjetaDelCobro } from '../domain/value-objects/tarjeta-del-cobro';
import { ResolverMaquinaPort } from './ports/resolver-maquina.port';
import { MontoDeLaVentaPort } from './ports/monto-de-la-venta.port';

/** Nombre que se muestra si la máquina ya no existe. */
const MAQUINA_SIN_NOMBRE = 'Máquina';

/**
 * Lo que ve la caja de un cobro (§13.3). Es contrato con el punto de venta: se
 * agregan campos, no se renombran. Lo que no hay va en `null`.
 */
export interface LecturaCobroPos {
  id: string;
  estado: CodigoEstadoIntentoPos;
  monto: number;
  terminal: { id: string; nombre: string };
  /** Por qué no se pagó, en palabras para la persona. */
  motivo: string | null;
  /** Dónde se cancela mientras está vivo; `null` si ya terminó. */
  dondeCancelar: DondeCancelar | null;
  tarjeta: TarjetaDelCobro | null;
  autorizacion: string | null;
  venta: { id: string; estado: string; tipoDocumento: string; folio: number | null } | null;
  /**
   * La máquina cobró y la venta NO se completó sola: por qué, en palabras para
   * la persona. Mientras es `null` y la venta no está emitida, la venta se está
   * completando (el punto de venta sigue esperando).
   */
  motivoSinVenta: string | null;
  ventaId: string | null;
  creado: string;
  vence: string;
}

/** Arma la lectura de un intento con el nombre de su máquina y el estado de su venta. */
export class LectorDeCobroPos {
  constructor(
    private readonly maquinas: ResolverMaquinaPort,
    private readonly ventas: MontoDeLaVentaPort,
  ) {}

  async leer(intento: IntentoCobroPos): Promise<LecturaCobroPos> {
    const [lectura] = await this.leerVarios([intento]);
    return lectura;
  }

  async leerVarios(intentos: readonly IntentoCobroPos[]): Promise<LecturaCobroPos[]> {
    const nombres = new Map<string, string>();
    const lecturas: LecturaCobroPos[] = [];
    for (const intento of intentos) {
      const terminalId = intento.terminalId.toString();
      if (!nombres.has(terminalId)) {
        const maquina = await this.maquinas.resolver(terminalId);
        nombres.set(terminalId, maquina?.nombre ?? MAQUINA_SIN_NOMBRE);
      }
      const ventaId = intento.ventaId?.toString() ?? null;
      const venta = ventaId !== null ? await this.ventas.de(ventaId) : null;
      lecturas.push({
        id: intento.id.toString(),
        estado: intento.estado.codigo,
        monto: intento.monto.pesos,
        terminal: { id: terminalId, nombre: nombres.get(terminalId) ?? MAQUINA_SIN_NOMBRE },
        motivo: intento.motivoRechazo,
        dondeCancelar: intento.dondeCancelar(),
        tarjeta: intento.tarjeta,
        autorizacion: intento.autorizacion,
        venta:
          ventaId !== null && venta !== null
            ? { id: ventaId, estado: venta.estado, tipoDocumento: venta.tipoDocumento, folio: venta.folio }
            : null,
        motivoSinVenta: intento.motivoSinVenta,
        ventaId,
        creado: intento.creado.toISOString(),
        vence: intento.vence.toISOString(),
      });
    }
    return lecturas;
  }
}
