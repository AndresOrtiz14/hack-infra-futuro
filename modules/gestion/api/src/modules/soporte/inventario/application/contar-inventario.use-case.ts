import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { IdInvalidoException } from '@shared/shared.exceptions';
import { StockRepository } from '../domain/repositories/stock.repository';
import { redondear } from '../domain/conteo-de-inventario';
import { ErrorDeInventario, MomentoDelConteoInvalidoException } from '../inventario.exceptions';
import {
  MedidaDeLaDiferencia,
  UMBRAL_DE_DIFERENCIA_POR_DEFECTO,
  UmbralDeDiferencia,
  medirLaDiferencia,
} from '../domain/diferencia-grande';
import { DiferenciaGrandeEnElStock } from '../domain/events/diferencia-grande.event';
import { ProductosDelTraspasoPort } from './ports/productos-del-traspaso.port';

/** Un producto contado. */
export interface LineaDelConteo {
  productoId: string;
  /** Lo que se contó en el estante, en unidades de venta (admite decimales: kg). */
  contado: number;
  /**
   * Cuándo se contó ESTE producto, si la pantalla lo sabe. Una toma de 300
   * productos lleva una hora: lo vendido de la Coca entre que se contó a las
   * 9:05 y las 10:00 no tiene que contar, aunque la toma haya empezado a las 9.
   * Sin esto vale la hora de la toma.
   */
  momento?: Date;
}

export interface ContarInventarioInput {
  /**
   * Cuándo se contó. Es lo que hace que el conteo respete lo vendido después:
   * la diferencia se calcula contra lo que el sistema tenía EN ESE MOMENTO.
   */
  momento: Date;
  /**
   * La identidad de esta toma de inventario, generada por la pantalla al
   * empezar. Cada producto queda con la referencia `conteo:{clave}:{producto}`:
   * reenviar el mismo conteo (wifi malo, doble toque, la planilla subida dos
   * veces en la misma toma) no corrige dos veces.
   */
  clave: string;
  lineas: LineaDelConteo[];
  /** El local donde se contó, para el aviso al dueño. */
  sucursalId?: string | null;
  /**
   * La hora que marcaba el aparato al mandar (revisión del 28-11-2026). Las
   * horas del conteo son del reloj del aparato, que en los mostradores suele
   * estar corrido: con el PC diez minutos atrasado, lo vendido en esos diez
   * minutos antes de contar se tomaba como vendido DESPUÉS y se descontaba dos
   * veces. Con esto, cada hora se pasa a la del servidor corriéndola lo mismo
   * que está corrido el reloj. Sin ella (pantallas de antes) valen tal cual.
   */
  relojDelAparato?: Date;
}

/** Lo que pasó con cada producto, para que la pantalla lo muestre fila por fila. */
export interface ResultadoDeLaLinea {
  productoId: string;
  contado: number;
  /**
   * - `corregido`: había diferencia y se anotó.
   * - `coincide`: lo contado era lo que el sistema tenía; no se anotó nada.
   * - `ya-estaba`: este mismo conteo ya se había guardado; no se repitió.
   * - `sin-ficha`: el producto no lleva stock en este local.
   * - `no-se-pudo`: otro problema con ese producto; `mensaje` dice cuál.
   */
  estado: 'corregido' | 'coincide' | 'ya-estaba' | 'sin-ficha' | 'no-se-pudo';
  /** Lo que el sistema tenía cuando se contó (null si no se llegó a calcular). */
  saldoAlMomento: number | null;
  /** Contado menos lo que había: negativo = faltaba mercadería. */
  diferencia: number;
  /** El stock después de guardar (null si no se llegó a leer). */
  quedo: number | null;
  mensaje?: string;
}

export interface ResultadoDelConteo {
  lineas: ResultadoDeLaLinea[];
  corregidos: number;
  coinciden: number;
  /**
   * La diferencia de lo corregido en plata, a costo y sin IVA (negativo =
   * faltó), y si pasó el umbral de "grande" (ver `diferencia-grande.ts`).
   * Ausente si no se pudo valorizar (sin catálogo a mano).
   */
  diferencia?: Pick<MedidaDeLaDiferencia, 'plata' | 'plataMovida' | 'porcentaje' | 'grande' | 'productos'>;
}

/** Cuánto puede tener de antigüedad un conteo: una toma de bodega grande puede llevar días. */
export const DIAS_MAXIMOS_DEL_CONTEO = 7;
/** Un reloj de teléfono adelantado no puede dejar el conteo "en el futuro". */
const TOLERANCIA_DEL_RELOJ_MS = 10 * 60 * 1000;

/**
 * LA TOMA DE INVENTARIO EN LOTE.
 *
 * Cada producto va en su propia transacción, con su propio candado: un conteo
 * de 800 productos no deja trabada la caja durante todo el guardado, y si un
 * producto falla los demás quedan igual (la pantalla muestra cuál y por qué).
 * La referencia por producto hace que volver a mandar el mismo conteo no
 * corrija dos veces.
 */
export class ContarInventarioUseCase {
  constructor(
    private readonly stocks: StockRepository,
    private readonly publisher: EventPublisher,
    /** El nombre y el costo de cada producto, para valorizar la diferencia. Opcional para los tests de antes. */
    private readonly productos?: ProductosDelTraspasoPort,
    /** Se lee en cada conteo: cambiar la variable no pide reiniciar. */
    private readonly umbral: () => UmbralDeDiferencia = () => UMBRAL_DE_DIFERENCIA_POR_DEFECTO,
  ) {}

  async execute(input: ContarInventarioInput, ahora: Date): Promise<ResultadoDelConteo> {
    const aLaHoraDelServidor = ContarInventarioUseCase.relojDelServidor(input.relojDelAparato, ahora);
    const momento = this.validarMomento(aLaHoraDelServidor(input.momento), ahora);

    // El mismo producto dos veces en la planilla: vale el último, como en una
    // hoja que se corrigió más abajo. Sumarlos sería contar dos veces el mismo estante.
    const porProducto = new Map<string, LineaDelConteo>();
    for (const linea of input.lineas) porProducto.set(linea.productoId, linea);

    const lineas: ResultadoDeLaLinea[] = [];
    for (const linea of porProducto.values()) {
      const suHora =
        linea.momento === undefined ? momento : this.validarMomento(aLaHoraDelServidor(linea.momento), ahora);
      lineas.push(await this.contarUno(linea, suHora, input.clave));
    }
    const diferencia = await this.medir(lineas, input, ahora);
    return {
      lineas,
      corregidos: lineas.filter((l) => l.estado === 'corregido').length,
      coinciden: lineas.filter((l) => l.estado === 'coincide').length,
      ...(diferencia === null ? {} : { diferencia }),
    };
  }

  /**
   * LA DIFERENCIA EN PLATA, Y EL AVISO AL DUEÑO SI ES GRANDE (re-auditoría del
   * 19-10). Se mide sobre lo que este envío corrigió de verdad: el reenvío del
   * mismo conteo sale "ya-estaba" y no vuelve a avisar. Lo que calzó entra
   * también, con diferencia cero: el porcentaje es sobre todo lo contado
   * (revisión del 24-10), no sobre lo que justo tuvo diferencia.
   */
  private async medir(
    lineas: ResultadoDeLaLinea[],
    input: ContarInventarioInput,
    ahora: Date,
  ): Promise<ResultadoDelConteo['diferencia'] | null> {
    if (this.productos === undefined) return null;
    const corregidas = lineas.filter((l) => l.estado === 'corregido' && l.saldoAlMomento !== null);
    if (corregidas.length === 0) return null;
    const contadas = lineas.filter(
      (l) => (l.estado === 'corregido' || l.estado === 'coincide') && l.saldoAlMomento !== null,
    );
    const datos = await this.productos.datos(contadas.map((l) => l.productoId));
    const medida = medirLaDiferencia(
      contadas.map((l) => ({
        productoId: l.productoId,
        descripcion: datos.get(l.productoId)?.nombre ?? 'Producto',
        diferencia: l.diferencia,
        saldoAntes: l.saldoAlMomento ?? 0,
        costo: datos.get(l.productoId)?.costo ?? null,
      })),
      this.umbral(),
    );
    if (medida.grande) {
      await this.publisher.publish([
        new DiferenciaGrandeEnElStock(
          `conteo:${input.clave}`,
          'conteo',
          medida.plata,
          medida.plataMovida,
          medida.porcentaje,
          medida.productos.slice(0, 10),
          medida.productos.length,
          input.sucursalId ?? null,
          ahora,
        ),
      ]);
    }
    return {
      plata: medida.plata,
      plataMovida: medida.plataMovida,
      porcentaje: medida.porcentaje,
      grande: medida.grande,
      productos: medida.productos,
    };
  }

  /**
   * Pasa una hora del reloj del aparato a la del servidor: le suma lo que el
   * aparato está corrido (lo que marcaba al mandar contra la hora del
   * servidor al recibir). La demora de la red entra en la cuenta, pero son
   * segundos. Una hora contada antes de mandar nunca queda en el futuro: a lo
   * más llega a la hora del servidor.
   */
  private static relojDelServidor(relojDelAparato: Date | undefined, ahora: Date): (hora: Date) => Date {
    if (!(relojDelAparato instanceof Date) || Number.isNaN(relojDelAparato.getTime())) return (hora) => hora;
    const corrido = ahora.getTime() - relojDelAparato.getTime();
    return (hora) => (hora instanceof Date ? new Date(hora.getTime() + corrido) : hora);
  }

  private validarMomento(momento: Date, ahora: Date): Date {
    if (!(momento instanceof Date) || Number.isNaN(momento.getTime())) {
      throw new MomentoDelConteoInvalidoException('sin-fecha');
    }
    if (momento.getTime() > ahora.getTime() + TOLERANCIA_DEL_RELOJ_MS) {
      throw new MomentoDelConteoInvalidoException('futuro');
    }
    if (ahora.getTime() - momento.getTime() > DIAS_MAXIMOS_DEL_CONTEO * 24 * 60 * 60 * 1000) {
      throw new MomentoDelConteoInvalidoException('muy-antiguo');
    }
    // Dentro de la tolerancia, "en el futuro" es el reloj del teléfono: vale ahora.
    return momento.getTime() > ahora.getTime() ? ahora : momento;
  }

  private async contarUno(linea: LineaDelConteo, momento: Date, clave: string): Promise<ResultadoDeLaLinea> {
    const base = { productoId: linea.productoId, contado: linea.contado };
    const referencia = `conteo:${clave}:${linea.productoId}`;
    try {
      const resultado = await this.stocks.aplicarConteoAtomico(
        UniqueEntityId.desde(linea.productoId),
        referencia,
        momento,
        (stock, saldoAlMomento) => stock.corregirPorConteo(linea.contado, saldoAlMomento, referencia),
      );
      if (resultado.estado === 'stock-no-encontrado') {
        return { ...base, estado: 'sin-ficha', saldoAlMomento: null, diferencia: 0, quedo: null };
      }
      if (resultado.estado === 'ya-aplicado') {
        return { ...base, estado: 'ya-estaba', saldoAlMomento: null, diferencia: 0, quedo: resultado.saldoActual };
      }
      await this.publisher.publish(resultado.stock.pullDomainEvents());
      return {
        ...base,
        estado: resultado.movimiento === null ? 'coincide' : 'corregido',
        saldoAlMomento: resultado.saldoAlMomento,
        diferencia: redondear(linea.contado - resultado.saldoAlMomento),
        quedo: resultado.stock.cantidad,
      };
    } catch (error) {
      // Solo lo que es del negocio (cantidad inválida, id malo) se informa por
      // fila; un error de la base sube entero, porque ahí el resto tampoco va a andar.
      if (!(error instanceof ErrorDeInventario) && !(error instanceof IdInvalidoException)) throw error;
      return {
        ...base,
        estado: 'no-se-pudo',
        saldoAlMomento: null,
        diferencia: 0,
        quedo: null,
        mensaje: error instanceof Error ? error.message : 'No se pudo guardar este producto.',
      };
    }
  }
}
