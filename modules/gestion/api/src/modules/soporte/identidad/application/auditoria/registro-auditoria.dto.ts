import { RegistroAuditoria } from '../../domain/entities/registro-auditoria.entity';
import { NombresDeLocalesPort } from '../ports/nombres-de-locales.port';
import { tituloDeLaBitacora } from '../../domain/titulos-de-la-bitacora';

/**
 * Una fila de la bitácora como la ve la pantalla: con el nombre de la persona
 * y del local ya puestos, para que diga "Anuló · María P. · Local Centro" sin
 * tener que cruzar nada.
 */
export interface RegistroAuditoriaDTO {
  id: string;
  accion: string;
  que: string | null;
  /** Lo que pasó en palabras (`TITULOS_DE_LA_BITACORA`); `null` en filas viejas sin clave. */
  titulo: string | null;
  entidad: string;
  objetoId: string | null;
  usuarioId: string | null;
  usuarioNombre: string | null;
  sucursalId: string | null;
  sucursalNombre: string | null;
  detalle: string;
  datos: Record<string, unknown> | null;
  origen: string | null;
  occurredOn: Date;
}

/** Pasa los registros a lo que ve la pantalla, con los nombres de los locales en UNA consulta. */
export async function aDtos(
  registros: RegistroAuditoria[],
  locales: NombresDeLocalesPort,
): Promise<RegistroAuditoriaDTO[]> {
  const nombres = await locales.nombresDe(
    registros.map((r) => r.sucursalId).filter((id): id is string => id !== null),
  );
  return registros.map((r) => ({
    id: r.id.toString(),
    accion: r.accion.clave,
    que: r.que,
    titulo: tituloDeLaBitacora(r.que),
    entidad: r.entidad,
    objetoId: r.objetoId,
    usuarioId: r.usuarioId ? r.usuarioId.toString() : null,
    usuarioNombre: r.usuarioNombre,
    sucursalId: r.sucursalId,
    sucursalNombre: r.sucursalId ? (nombres.get(r.sucursalId) ?? null) : null,
    detalle: r.detalle,
    datos: r.datos,
    origen: r.origen,
    occurredOn: r.occurredOn,
  }));
}
