import { TraspasoRepository } from '../../domain/repositories/traspaso.repository';
import { QuienLoHace, Traspaso } from '../../domain/entities/traspaso.entity';
import { LocalesDelTraspasoPort } from '../ports/locales-del-traspaso.port';
import { ProductosDelTraspasoPort } from '../ports/productos-del-traspaso.port';
import {
  TraspasoClaveRepetidaException,
  TraspasoLocalNoDisponibleException,
  TraspasoProductoDesconocidoException,
  TraspasoSinLineasException,
} from '../../inventario.exceptions';

export interface CrearTraspasoInput {
  /**
   * De dónde sale. Quien no es administrador no lo elige: sale de su local.
   * El administrador parado en un local sale de ese si no dice otro; en
   * "Todos los locales" lo tiene que decir.
   */
  origenId?: string | null;
  destinoId: string;
  lineas: Array<{ productoId: string; cantidad: number }>;
  nota?: string | null;
  clave?: string | null;
}

/**
 * ARMA UN TRASPASO EN BORRADOR, con el número que sigue ("Guía interna de
 * traspaso N° 7"). No mueve stock: eso pasa al enviarlo.
 *
 * Copia de cada producto el nombre, la unidad y el costo de hoy, para que el
 * papel diga lo que se mandó y cuánto valía aunque después cambie.
 */
export class CrearTraspasoUseCase {
  constructor(
    private readonly traspasos: TraspasoRepository,
    private readonly locales: LocalesDelTraspasoPort,
    private readonly productos: ProductosDelTraspasoPort,
  ) {}

  async execute(input: CrearTraspasoInput, quien: QuienLoHace, ahora: Date) {
    if (input.lineas.length === 0) throw new TraspasoSinLineasException();
    // Quien no es administrador no elige de dónde sale: de su local, que lo
    // fija el servidor. Así no hay forma de armar uno que salga de otro.
    const origenId = quien.esAdmin ? (input.origenId ?? quien.localActivo) : quien.localActivo;
    const abiertos = await this.locales.abiertos();
    const origen = abiertos.find((l) => l.sucursalId === origenId);
    const destino = abiertos.find((l) => l.sucursalId === input.destinoId);
    if (!origen) throw new TraspasoLocalNoDisponibleException('origen');
    if (!destino) throw new TraspasoLocalNoDisponibleException('destino');

    const datos = await this.productos.datos(input.lineas.map((l) => l.productoId));
    const lineas = input.lineas.map((l) => {
      const producto = datos.get(l.productoId);
      if (!producto) throw new TraspasoProductoDesconocidoException();
      return {
        productoId: l.productoId,
        descripcion: producto.nombre,
        unidad: producto.unidad,
        enviada: l.cantidad,
        costoUnitario: producto.costo,
      };
    });

    const { traspaso, yaExistia } = await this.traspasos.crear(input.clave ?? null, (numero) =>
      Traspaso.crear({
        numero,
        origenId: origen.sucursalId,
        destinoId: destino.sucursalId,
        lineas,
        nota: input.nota,
        creadoPor: quien.usuarioId,
        ahora,
        claveIdempotencia: input.clave ?? null,
      }),
    );
    // La misma clave con otro contenido no es el doble toque: es otro
    // traspaso. Devolver el borrador viejo hacía enviar lo que no era.
    if (yaExistia && !mismoContenido(traspaso, origen.sucursalId, destino.sucursalId, input.lineas)) {
      throw new TraspasoClaveRepetidaException(traspaso.numero);
    }
    return { traspaso, yaExistia };
  }
}

/** Mismos locales y mismos productos con las mismas cantidades, en cualquier orden. */
function mismoContenido(
  traspaso: Traspaso,
  origenId: string,
  destinoId: string,
  lineas: ReadonlyArray<{ productoId: string; cantidad: number }>,
): boolean {
  if (traspaso.origenId !== origenId || traspaso.destinoId !== destinoId) return false;
  const firma = (ls: ReadonlyArray<{ productoId: string; cantidad: number }>) =>
    ls
      .map((l) => `${l.productoId.toLowerCase()}:${Number(l.cantidad)}`)
      .sort()
      .join('|');
  return firma(traspaso.lineas.map((l) => ({ productoId: l.productoId, cantidad: l.enviada }))) === firma(lineas);
}
