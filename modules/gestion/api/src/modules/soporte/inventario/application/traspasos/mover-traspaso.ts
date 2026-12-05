import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { DomainEvent } from '@shared/domain/domain-event';
import {
  AccionDelTraspaso,
  LocalesDelTraspaso,
  MovimientoDelTraspaso,
  QuienLoHace,
  Traspaso,
} from '../../domain/entities/traspaso.entity';
import { ProblemaDelMovimiento, TraspasoRepository } from '../../domain/repositories/traspaso.repository';
import { LocalesDelTraspasoPort } from '../ports/locales-del-traspaso.port';
import {
  TraspasoLocalNoDisponibleException,
  TraspasoNoEncontradoException,
  TraspasoSinFichaEnOrigenException,
  TraspasoSinStockException,
} from '../../inventario.exceptions';

export interface ResultadoDelTraspaso {
  /** `ya-estaba`: el doble toque, o alguien lo hizo antes. No se movió nada de nuevo. */
  resultado: 'hecho' | 'ya-estaba';
  traspaso: Traspaso;
}

export interface DependenciasDelMovimiento {
  traspasos: TraspasoRepository;
  locales: LocalesDelTraspasoPort;
  publisher: EventPublisher;
}

/**
 * EL CAMINO COMÚN DE ENVIAR, RECIBIR Y ANULAR.
 *
 * 1. Se lee el traspaso y se mira si esta persona puede (origen y destino no
 *    cambian nunca, así que mirarlo antes del candado es seguro).
 * 2. El repositorio lo toma con candado, el agregado decide qué mover, y
 *    estado y stock entran juntos en los dos locales.
 * 3. Después del commit se publican los eventos (el buzón ya los tiene).
 */
export async function moverTraspaso(
  deps: DependenciasDelMovimiento,
  id: string,
  accion: AccionDelTraspaso,
  quien: QuienLoHace,
  aplicar: (traspaso: Traspaso, locales: LocalesDelTraspaso) => MovimientoDelTraspaso[] | null,
  /** Qué locales tienen que seguir abiertos para hacerlo. */
  exige: { origen?: boolean; destino?: boolean } = {},
): Promise<ResultadoDelTraspaso> {
  const traspasoId = UniqueEntityId.desde(id);
  const leido = await deps.traspasos.buscarPorId(traspasoId);
  if (leido === null) throw new TraspasoNoEncontradoException();

  const abiertos = await deps.locales.abiertos();
  const local = (sucursalId: string) =>
    abiertos.find((l) => l.sucursalId === sucursalId) ?? { sucursalId, nombre: null, direccion: null };
  const locales: LocalesDelTraspaso = { origen: local(leido.origenId), destino: local(leido.destinoId) };
  leido.autorizar(accion, quien, locales);

  const resultado = await deps.traspasos.transicionAtomica(
    traspasoId,
    (traspaso) => {
      const movimientos = aplicar(traspaso, locales);
      // Solo cuando de verdad se va a mover algo: lo que ya estaba hecho no
      // falla porque después cerraron un local.
      if (movimientos !== null) {
        const abierto = (sucursalId: string) => abiertos.some((l) => l.sucursalId === sucursalId);
        if (exige.origen && !abierto(traspaso.origenId)) throw new TraspasoLocalNoDisponibleException('origen');
        if (exige.destino && !abierto(traspaso.destinoId)) throw new TraspasoLocalNoDisponibleException('destino');
      }
      return movimientos;
    },
    (traspaso, problema) => excepcionDelProblema(traspaso, problema, locales),
  );
  if (resultado.estado === 'no-encontrado') throw new TraspasoNoEncontradoException();
  if (resultado.estado === 'ya-estaba') return { resultado: 'ya-estaba', traspaso: resultado.traspaso };

  const eventos: DomainEvent[] = [
    ...resultado.traspaso.pullDomainEvents(),
    ...resultado.stocks.flatMap((s) => s.pullDomainEvents()),
  ];
  await deps.publisher.publish(eventos);
  return { resultado: 'hecho', traspaso: resultado.traspaso };
}

/** El movimiento que no se pudo escribir, dicho con el nombre del producto y del local. */
function excepcionDelProblema(traspaso: Traspaso, problema: ProblemaDelMovimiento, locales: LocalesDelTraspaso): Error {
  const linea = traspaso.linea(problema.movimiento.numeroLinea);
  const descripcion = linea?.descripcion ?? 'Un producto';
  const nombre =
    problema.movimiento.sucursalId === locales.origen.sucursalId ? locales.origen.nombre : locales.destino.nombre;
  return problema.tipo === 'sin-stock'
    ? new TraspasoSinStockException(descripcion, nombre, problema.disponible, problema.movimiento.cantidad)
    : new TraspasoSinFichaEnOrigenException(descripcion, nombre);
}
