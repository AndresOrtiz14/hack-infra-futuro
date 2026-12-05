import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { diaChileno } from '@shared/domain/dia-chileno';

/**
 * LA CONSULTA PÚBLICA DEL DOCUMENTO: lo que ve el comprador con el enlace.
 *
 * Es CROSS-TENANT a propósito y por eso vive acá y no en un repositorio de
 * dominio (que filtra por el tenant de la sesión): el comprador no es usuario
 * de ningún negocio y no tiene sesión. La llave de acceso es el UUID del
 * documento — no enumerable, así que tener el enlace ES tener la boleta, igual
 * que tener el papel.
 *
 * QUÉ NO SALE DE ACÁ, a propósito: el tenant, el correlativo interno, los
 * costos, el margen, cualquier cosa del negocio que no esté en el documento
 * que el SII recibió. La pantalla muestra EL DOCUMENTO, no la venta.
 */
export interface BoletaPublica {
  tipoDocumento: string;
  folio: number;
  fechaEmision: string;
  estado: 'informada' | 'en_proceso' | 'rechazada';
  emisor: { razonSocial: string; rut: string };
  detalles: { nombre: string; cantidad: number; monto: number }[];
  totales: { neto: number; exento: number; iva: number; total: number };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DESCRIPCIONES: Record<number, string> = {
  33: 'Factura electrónica',
  34: 'Factura exenta electrónica',
  39: 'Boleta electrónica',
  41: 'Boleta exenta electrónica',
  56: 'Nota de débito electrónica',
  61: 'Nota de crédito electrónica',
};

/** Lo que trae impreso el papel y basta para encontrar la boleta sin el enlace. */
export interface DatosDelPapel {
  /** El RUT del negocio, con o sin puntos y guion. */
  rut: string;
  folio: number;
  /** El día de la compra, 'AAAA-MM-DD'. */
  fecha: string;
  /** El total exacto, en pesos. */
  total: number;
}

/** Lo que la búsqueda por el papel lee del documento tal como viajó al SII. */
interface OrigenDelPapel {
  fechaEmision?: string;
  emisor?: { rut?: string };
  totales?: { total?: number };
}

/** Los papeles que se buscan con sus datos: las boletas, que son las que se llevan sin enlace. */
const BOLETAS = [39, 41];

/** '76.123.456-7' y '761234567' son el mismo RUT: solo cuentan los dígitos y la K. */
function soloElRut(rut: string): string {
  return rut.replace(/[^0-9kK]/g, '').toUpperCase();
}

@Injectable()
export class BoletaPublicaQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async porId(id: string): Promise<BoletaPublica | null> {
    // Un id que ni siquiera es UUID no toca la base: mismo 404 que un UUID
    // inexistente, sin darle al que prueba nada con qué distinguir.
    if (!UUID.test(id)) {
      return null;
    }
    const filas: Array<{ tipo_dte: number; folio: number; estado: string; datos_origen: any }> =
      await this.dataSource.query(
        `SELECT tipo_dte, folio, estado, datos_origen
           FROM documentos_tributarios
          WHERE id = $1 AND folio IS NOT NULL`,
        [id],
      );
    if (filas.length === 0) {
      return null;
    }
    const fila = filas[0];
    const origen = fila.datos_origen ?? {};

    return {
      tipoDocumento: DESCRIPCIONES[fila.tipo_dte] ?? 'Documento tributario electrónico',
      folio: fila.folio,
      fechaEmision: origen.fechaEmision ?? '',
      estado: estadoPublico(fila.estado),
      emisor: {
        razonSocial: origen.emisor?.razonSocial ?? '',
        rut: origen.emisor?.rut ?? '',
      },
      detalles: (origen.detalles ?? []).map((d: any) => ({
        nombre: d.nombre,
        cantidad: d.cantidad,
        monto: d.monto,
      })),
      totales: {
        neto: origen.totales?.neto ?? 0,
        exento: origen.totales?.exento ?? 0,
        iva: origen.totales?.iva ?? 0,
        total: origen.totales?.total ?? 0,
      },
    };
  }

  /**
   * LA BOLETA DE QUIEN TIENE EL PAPEL Y NO EL ENLACE.
   *
   * La consulta por enlace exige el identificador largo, que el papel no traía
   * impreso: el comprador que quería verificar su boleta no tenía cómo. Con los
   * cuatro datos que sí trae el papel se encuentra la suya, y SOLO la suya: los
   * cuatro tienen que coincidir, incluido el total exacto, que es lo que no se
   * sabe sin tener la boleta. Cualquier diferencia da la misma respuesta que no
   * existir, para no decirle al que prueba cuál de los datos acertó.
   *
   * Solo boletas: la factura se entrega con su XML al receptor, no se consulta
   * acá. Devuelve el identificador, y la pantalla lleva al comprador a la misma
   * página de siempre.
   */
  async buscarPorElPapel(datos: DatosDelPapel): Promise<string | null> {
    const rut = soloElRut(datos.rut ?? '');
    if (rut.length < 2 || !Number.isInteger(datos.folio) || datos.folio <= 0 || !Number.isInteger(datos.total)) {
      return null;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datos.fecha ?? '')) {
      return null;
    }
    // Primero el negocio por su RUT, y recién ahí el folio dentro de ese
    // negocio: así la búsqueda usa el índice único (negocio, tipo, folio) y no
    // recorre los documentos de todos.
    //
    // EL FOLIO DEL PAPEL PUEDE SER EL VIEJO: la boleta que el SII rechazó y se
    // volvió a mandar tiene folio nuevo, pero el cliente se llevó el papel con
    // el primero, que quedó en los anulados apuntando a su documento. Se busca
    // también por ahí; la fecha y el total siguen siendo los del documento.
    const filas: Array<{ id: string; datos_origen: OrigenDelPapel | null }> = await this.dataSource.query(
      `WITH negocios AS (
              SELECT tenant_id FROM fiscal_emisores
               WHERE upper(regexp_replace(rut, '[^0-9kK]', '', 'g')) = $1
            )
       SELECT id, datos_origen FROM (
              SELECT dt.id, dt.datos_origen, dt.ambiente
                FROM documentos_tributarios dt
               WHERE dt.tenant_id IN (SELECT tenant_id FROM negocios)
                 AND dt.tipo_dte = ANY($2::int[])
                 AND dt.folio = $3
              UNION
              SELECT dt.id, dt.datos_origen, dt.ambiente
                FROM fiscal_folios_anulados fa
                JOIN documentos_tributarios dt ON dt.id = fa.dte_id AND dt.tenant_id = fa.tenant_id
               WHERE fa.tenant_id IN (SELECT tenant_id FROM negocios)
                 AND fa.tipo_dte = ANY($2::int[])
                 AND fa.folio = $3
                 AND dt.folio IS NOT NULL
            ) candidatos
        ORDER BY (ambiente = 'produccion') DESC NULLS LAST`,
      [rut, BOLETAS, datos.folio],
    );
    const suya = filas.find((fila) => {
      const origen = fila.datos_origen ?? {};
      const emitida = origen.fechaEmision ? new Date(origen.fechaEmision) : null;
      return (
        soloElRut(String(origen.emisor?.rut ?? '')) === rut &&
        emitida !== null &&
        !Number.isNaN(emitida.getTime()) &&
        diaChileno(emitida) === datos.fecha &&
        Number(origen.totales?.total) === datos.total
      );
    });
    return suya?.id ?? null;
  }
}

/**
 * Tres estados y no seis: al comprador le importa si su documento está
 * informado al SII, en camino, o rechazado. Los estados internos del flujo
 * (timbrado, enviado, con reparos) son operación nuestra, no información suya.
 */
function estadoPublico(estado: string): BoletaPublica['estado'] {
  if (estado === 'aceptado' || estado === 'aceptado_con_reparos') {
    return 'informada';
  }
  if (estado === 'rechazado') {
    return 'rechazada';
  }
  return 'en_proceso';
}
