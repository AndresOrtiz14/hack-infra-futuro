import { RegistrarEntradaStockUseCase } from './registrar-entrada-stock.use-case';
import { ProduccionSinClaveDeCargaException } from '../inventario.exceptions';

export interface ProduccionDeUnProducto {
  productoId: string;
  cantidad: number;
}

export interface ResultadoProduccion {
  registrados: number;
  /**
   * Reentrega de la misma carga (misma clave): ya estaban anotados y NO se
   * volvieron a sumar. Se informa aparte de `registrados` a propósito — el
   * sistema decía "registrado" ante un duplicado reconocido, y el panadero
   * creía que sus 10 marraquetas extra habían entrado cuando en realidad se
   * habían descartado.
   */
  yaEstaban: number;
  /** Los que no se pudieron anotar, con el motivo, para mostrarlos sin frenar el resto. */
  fallidos: Array<{ productoId: string; motivo: string }>;
}

/**
 * Anota lo que se produjo hoy: entra al stock del local con motivo `produccion`.
 *
 * En LOTE porque así es el trabajo real: el panadero termina la horneada y anota
 * los ocho productos que hizo, no entra ocho veces a una ficha.
 *
 * NO ES TODO O NADA, igual que el repricing: si un producto falla, los demás se
 * registran y se informa cuál falló. Perder la horneada entera por un producto
 * mal cargado sería peor que el problema.
 *
 * LA IDENTIDAD DE LA CARGA ES DEL CLIENTE, Y ES OBLIGATORIA (29-11-2026).
 * `claveIdempotencia` es un uuid que la pantalla genera al abrir el formulario
 * y reenvía tal cual en el reintento: la referencia sale de la clave, así el
 * doble toque y el reintento por wifi caído reconocen el duplicado de verdad, y
 * dos cargas distintas nunca chocan.
 *
 * Antes, sin clave, el servidor armaba una identidad con el contenido y el
 * minuto. Dos envíos iguales que caían en minutos distintos (justo en el cambio
 * de minuto, o con el servidor lento) eran dos horneadas: el stock doble y los
 * insumos de la receta descontados dos veces. Salió en la prueba con la máquina
 * cargada. La pantalla manda la clave desde hace rato, así que sin ella ahora
 * se rechaza la carga entera y no se anota nada.
 *
 * CADA RENGLÓN LLEVA SU POSICIÓN. La referencia termina en el índice de la
 * línea porque una misma carga puede traer el MISMO producto dos veces (las
 * marraquetas de la bandeja grande y las de la chica, anotadas por separado):
 * sin el índice compartían referencia entre sí y la segunda se descartaba como
 * duplicada de la primera. Reintentar la misma carga da los mismos índices, así
 * que la idempotencia no se pierde.
 */
export class RegistrarProduccionUseCase {
  constructor(private readonly entrada: RegistrarEntradaStockUseCase) {}

  async execute(
    items: ProduccionDeUnProducto[],
    tanda?: string | null,
    claveIdempotencia?: string | null,
  ): Promise<ResultadoProduccion> {
    // Los `:` se limpian porque la referencia se parte por posición
    // (`produccion:{carga}:{tanda}:{producto}:{n}`, ver ProduccionDelDiaQuery.porTanda).
    const clave = (claveIdempotencia ?? '').trim().replace(/:/g, '-');
    if (clave === '') throw new ProduccionSinClaveDeCargaException();
    const fallidos: Array<{ productoId: string; motivo: string }> = [];
    let registrados = 0;
    let yaEstaban = 0;
    // La tanda SIEMPRE ocupa su lugar, vacía si no la pusieron: así la
    // referencia se puede partir por posición para agrupar las horneadas.
    const nombreDeTanda = (tanda ?? '').trim().replace(/:/g, ' ');
    // Una identidad por LOTE, no por producto: los ocho productos de la misma
    // horneada comparten la clave, y así reintentar la carga entera no duplica
    // ni el stock ni los insumos que la receta descuenta.
    const marca = `produccion:${clave}:${nombreDeTanda}`;
    let indice = 0;
    for (const { productoId, cantidad } of items) {
      const referenciaId = `${marca}:${productoId}:${indice}`;
      indice += 1;
      try {
        const resultado = await this.entrada.execute({
          productoId,
          cantidad,
          motivo: 'produccion',
          referenciaId,
        });
        if (resultado === 'ya-estaba') {
          yaEstaban += 1;
        } else {
          registrados += 1;
        }
      } catch (error) {
        fallidos.push({
          productoId,
          motivo: error instanceof Error ? error.message : 'No se pudo registrar',
        });
      }
    }
    return { registrados, yaEstaban, fallidos };
  }
}
