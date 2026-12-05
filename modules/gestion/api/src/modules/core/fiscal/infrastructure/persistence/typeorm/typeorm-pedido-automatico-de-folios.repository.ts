import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import {
  MINUTOS_DEL_CANDADO,
  PedidoAutomaticoDeFolios,
  ResultadoDelIntento,
} from '../../../domain/entities/pedido-automatico-de-folios.entity';
import { PedidoAutomaticoDeFoliosRepository } from '../../../domain/repositories/pedido-automatico-de-folios.repository';
import { PedidoAutomaticoDeFoliosOrmEntity } from './pedido-automatico-de-folios.orm-entity';

/** Adapter TypeORM de `PedidoAutomaticoDeFoliosRepository`. Todo filtra por el negocio activo. */
@Injectable()
export class TypeOrmPedidoAutomaticoDeFoliosRepository implements PedidoAutomaticoDeFoliosRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listar(): Promise<PedidoAutomaticoDeFolios[]> {
    const filas = await this.dataSource.manager.find(PedidoAutomaticoDeFoliosOrmEntity, {
      where: { tenantId: TenantContext.currentTenantId() },
      order: { tipoDte: 'ASC' },
    });
    return filas.map(desdeFila);
  }

  async buscar(tipoDte: number): Promise<PedidoAutomaticoDeFolios | null> {
    const fila = await this.dataSource.manager.findOne(PedidoAutomaticoDeFoliosOrmEntity, {
      where: { tenantId: TenantContext.currentTenantId(), tipoDte },
    });
    return fila === null ? null : desdeFila(fila);
  }

  /**
   * Upsert de lo que elige el dueño. Las columnas del intento y del candado no
   * se nombran: no se pisan. `actualizado_en` es el momento en que guardó, el
   * mismo que queda en el agregado: con eso la vuelta sabe si guardó mientras
   * ella pedía. Va el del agregado y no `now()` para que se lea de vuelta
   * idéntico (`now()` trae microsegundos que un `Date` no guarda).
   */
  async guardarConfiguracion(pedido: PedidoAutomaticoDeFolios): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO fiscal_pedido_automatico_folios
         (tenant_id, tipo_dte, activo, cantidad, cada_dias, proxima_revision, fallos_seguidos, actualizado_en)
       VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8, now()))
       ON CONFLICT (tenant_id, tipo_dte) DO UPDATE
         SET activo = EXCLUDED.activo,
             cantidad = EXCLUDED.cantidad,
             cada_dias = EXCLUDED.cada_dias,
             proxima_revision = EXCLUDED.proxima_revision,
             fallos_seguidos = EXCLUDED.fallos_seguidos,
             actualizado_en = EXCLUDED.actualizado_en`,
      [
        TenantContext.currentTenantId(),
        pedido.tipoDte,
        pedido.activo,
        pedido.cantidad,
        pedido.cadaDias,
        pedido.proximaRevision,
        pedido.fallosSeguidos,
        pedido.eleccionGuardadaEn,
      ],
    );
  }

  /**
   * Pregunta y toma en una sola sentencia: Postgres bloquea la fila mientras
   * la actualiza, así que de dos que llegan juntas, la segunda ve el
   * `pidiendo_desde` que dejó la primera y no actualiza nada.
   */
  async reclamar(tipoDte: number, ahora: Date): Promise<boolean> {
    const vencido = new Date(ahora.getTime() - MINUTOS_DEL_CANDADO * 60 * 1000);
    // Para UPDATE, TypeORM devuelve `[filas, cantidadAfectada]` y no las filas
    // peladas: preguntar `.length` sobre el resultado entero daría siempre 2.
    const [filas]: [Array<{ tipo_dte: number }>, number] = await this.dataSource.query(
      `UPDATE fiscal_pedido_automatico_folios
          SET pidiendo_desde = $3
        WHERE tenant_id = $1 AND tipo_dte = $2
          AND (pidiendo_desde IS NULL OR pidiendo_desde < $4)
        RETURNING tipo_dte`,
      [TenantContext.currentTenantId(), tipoDte, ahora, vencido],
    );
    return filas.length > 0;
  }

  /**
   * El intento, los fallos y la próxima revisión, con el candado suelto y los
   * eventos al buzón, en la misma transacción: si no quedó escrito qué pasó, el
   * aviso tampoco sale. Lo que elige el dueño no se nombra.
   *
   * SI EL DUEÑO GUARDÓ MIENTRAS LA VUELTA PEDÍA, LO DE ÉL MANDA. Guardar pone
   * los fallos en cero (es como se destraba un pedido detenido) y la revisión
   * para la vuelta siguiente; la vuelta los calculó desde la fila que leyó
   * antes, y escribirlos encima desharía lo que él acaba de hacer. Por eso los
   * fallos y la revisión se escriben solo si `actualizado_en` sigue siendo el
   * que la vuelta leyó. El intento se registra siempre: pasó.
   *
   * LA COMPARACIÓN VA AL MILISEGUNDO. Lo que la vuelta leyó es un `Date`, que
   * corta en milisegundos; la columna guarda microsegundos. Una fila escrita
   * con `now()` (el valor por defecto de la columna, o un insert a mano) no
   * calzaría nunca: la vuelta decidiría bien y no guardaría ni los fallos ni la
   * revisión, y un pedido que falla no llegaría a detenerse jamás. El driver
   * corta igual que `date_trunc`, no redondea.
   *
   * Lo que queda: el aviso de esta vuelta ya salió con lo que ella calculó. Si
   * fue el tercer fallo dirá "dejamos de pedir" aunque el dueño lo haya
   * destrabado en esos segundos. Es un aviso de más, no un pedido de más.
   */
  async registrarVuelta(pedido: PedidoAutomaticoDeFolios): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    const intento = pedido.ultimoIntento;
    await this.dataSource.transaction(async (manager) => {
      await manager.query(
        `UPDATE fiscal_pedido_automatico_folios
            SET proxima_revision = CASE WHEN date_trunc('milliseconds', actualizado_en) = $10 THEN $3 ELSE proxima_revision END,
                ultimo_intento_en = $4,
                ultimo_resultado = $5,
                ultimo_desde = $6,
                ultimo_hasta = $7,
                ultimo_mensaje = $8,
                fallos_seguidos = CASE WHEN date_trunc('milliseconds', actualizado_en) = $10 THEN $9 ELSE fallos_seguidos END,
                pidiendo_desde = NULL
          WHERE tenant_id = $1 AND tipo_dte = $2`,
        [
          tenantId,
          pedido.tipoDte,
          pedido.proximaRevision,
          intento?.en ?? null,
          intento?.resultado ?? null,
          intento?.desde ?? null,
          intento?.hasta ?? null,
          intento?.mensaje ?? null,
          pedido.fallosSeguidos,
          pedido.eleccionGuardadaEn,
        ],
      );
      await encolarEnOutbox(manager, tenantId, pedido.id.toString(), pedido.domainEvents);
    });
  }

  async soltar(tipoDte: number): Promise<void> {
    await this.dataSource.query(
      `UPDATE fiscal_pedido_automatico_folios SET pidiendo_desde = NULL WHERE tenant_id = $1 AND tipo_dte = $2`,
      [TenantContext.currentTenantId(), tipoDte],
    );
  }
}

function desdeFila(fila: PedidoAutomaticoDeFoliosOrmEntity): PedidoAutomaticoDeFolios {
  return PedidoAutomaticoDeFolios.desdePersistencia({
    tipoDte: fila.tipoDte,
    activo: fila.activo,
    cantidad: fila.cantidad,
    cadaDias: fila.cadaDias,
    proximaRevision: fila.proximaRevision,
    fallosSeguidos: fila.fallosSeguidos,
    eleccionGuardadaEn: fila.actualizadoEn,
    ultimoIntento:
      fila.ultimoIntentoEn === null || fila.ultimoResultado === null
        ? null
        : {
            en: fila.ultimoIntentoEn,
            resultado: fila.ultimoResultado as ResultadoDelIntento,
            desde: fila.ultimoDesde,
            hasta: fila.ultimoHasta,
            mensaje: fila.ultimoMensaje,
          },
  });
}
