import { pool } from '../db.js';
import type { Diseno, Momento } from '../marca/diseno.js';
import { disenoDeFila, logoDelNegocio } from './diseno.js';

export interface EstadoPrograma {
  id: string;
  nombre: string;
  premio: string;
  meta: number;
  modo: 'por_compra' | 'por_unidad';
  vigencia_sellos_dias: number;
  sellos: number;
  premios_disponibles: number;
}

export interface PremioVigente {
  id: string;
  programa_id: string;
  premio: string;
  clave: string;
  vence_en: Date;
}

export interface Ubicacion {
  latitud: number;
  longitud: number;
}

export interface Tarjeta {
  id: string;
  nombre: string;
  codigo: string;
  token_wallet: string;
  negocio_nombre: string;
  negocio_slug: string;
  color: string;
  aceptada: boolean;
  marketing: boolean;
  texto_cercania: string | null;
  ubicaciones: Ubicacion[];
  ultimo_aviso: string | null;
  programas: EstadoPrograma[];
  premios: PremioVigente[];
  diseno: Diseno;
  tarjeta_disenada_en: Date | null;
  actualizada_en: Date;
}

const CAMPOS = `c.id, c.nombre AS cliente_nombre, c.codigo, c.token_wallet, c.negocio_id, c.creado_en, c.acepto_datos_en, c.acepto_marketing_en, c.texto_cercania, n.nombre AS negocio_nombre, n.slug AS negocio_slug, n.color,
  n.nombre, n.tarjeta_nombre, n.sello_icono, n.sello_estilo, n.franja_fondo, n.codigo_tipo, n.datos_local, n.tarjeta_disenada_en,
  n.tarjeta_cabecera, n.tarjeta_letra, n.tarjeta_negrita, n.tarjeta_mayusculas, n.logo_zoom, n.logo_x, n.logo_y, n.logo_relleno, n.tarjeta_movimiento, n.tarjeta_brillo`;

async function completar(cliente: any): Promise<Tarjeta> {
  const { rows: programas } = await pool.query<EstadoPrograma>(
    `SELECT p.id, p.nombre, p.premio, p.meta, p.modo, p.vigencia_sellos_dias,
       GREATEST(COALESCE((SELECT SUM(delta) FROM movimientos_sellos m WHERE m.programa_id = p.id AND m.cliente_id = $1), 0), 0)::int AS sellos,
       (SELECT COUNT(*) FROM premios r WHERE r.programa_id = p.id AND r.cliente_id = $1 AND r.estado = 'disponible' AND r.vence_en > now())::int AS premios_disponibles
     FROM programas p WHERE p.negocio_id = $2 AND p.activo ORDER BY p.creado_en`,
    [cliente.id, cliente.negocio_id],
  );
  const { rows } = await pool.query(
    `SELECT GREATEST($2::timestamptz, c.tarjeta_cambiada_en, c.acepto_datos_en, n.ubicaciones_cambiadas_en, n.tarjeta_disenada_en,
       (SELECT MAX(creado_en) FROM movimientos_sellos WHERE cliente_id = $1),
       (SELECT MAX(GREATEST(emitido_en, canjeado_en, CASE WHEN vence_en <= now() THEN vence_en END)) FROM premios WHERE cliente_id = $1)) AS en
     FROM clientes c JOIN negocios n ON n.id = c.negocio_id WHERE c.id = $1`,
    [cliente.id, cliente.creado_en],
  );
  const { rows: premios } = await pool.query<PremioVigente>(
    `SELECT r.id, r.programa_id, COALESCE(r.descripcion, p.premio) AS premio, r.clave, r.vence_en FROM premios r JOIN programas p ON p.id = r.programa_id
     WHERE r.cliente_id = $1 AND r.estado = 'disponible' AND r.vence_en > now() ORDER BY r.vence_en`,
    [cliente.id],
  );
  const { rows: ubicaciones } = await pool.query<Ubicacion>(
    'SELECT latitud::float AS latitud, longitud::float AS longitud FROM ubicaciones WHERE negocio_id = $1 ORDER BY creado_en LIMIT 10',
    [cliente.negocio_id],
  );
  const { rows: avisos } = await pool.query(
    `SELECT mensaje, reclamado_en FROM avisos WHERE cliente_id = $1 AND estado IN ('enviando','enviado')
     AND reclamado_en > now() - interval '7 days' ORDER BY reclamado_en DESC LIMIT 1`,
    [cliente.id],
  );
  const logo = await logoDelNegocio(cliente.negocio_id);
  const cambios = [rows[0].en, avisos[0]?.reclamado_en].filter(Boolean).map((d) => new Date(d).getTime());
  return {
    ...cliente, nombre: cliente.cliente_nombre, diseno: disenoDeFila(cliente, logo), aceptada: Boolean(cliente.acepto_datos_en), marketing: Boolean(cliente.acepto_marketing_en),
    programas, premios, ubicaciones, ultimo_aviso: avisos[0]?.mensaje ?? null, actualizada_en: new Date(Math.max(...cambios)),
  };
}

export async function tarjetaPorToken(token: string): Promise<Tarjeta | null> {
  const { rows } = await pool.query(`SELECT ${CAMPOS} FROM clientes c JOIN negocios n ON n.id = c.negocio_id WHERE c.token_wallet = $1`, [token]);
  return rows[0] ? completar(rows[0]) : null;
}

export async function tarjetaPorId(id: string): Promise<Tarjeta | null> {
  const { rows } = await pool.query(`SELECT ${CAMPOS} FROM clientes c JOIN negocios n ON n.id = c.negocio_id WHERE c.id = $1`, [id]);
  return rows[0] ? completar(rows[0]) : null;
}


/** El programa que va en la franja: donde el cliente va más avanzado; si empatan, el más antiguo. */
export function programaPrincipal(t: Pick<Tarjeta, 'programas'>): EstadoPrograma | undefined {
  return [...t.programas].sort((x, y) => Math.min(y.sellos, y.meta) / y.meta - Math.min(x.sellos, x.meta) / x.meta)[0];
}

/** Qué muestra la tarjeta ahora: el premio listo si hay uno; si no, los sellos del programa principal. */
export function momentoDe(t: Pick<Tarjeta, 'premios' | 'programas'>): Momento {
  const premio = t.premios[0];
  if (premio) return { tipo: 'premio', premio: premio.premio, clave: premio.clave, vence: premio.vence_en };
  const p = programaPrincipal(t);
  return p ? { tipo: 'sellos', llenos: Math.min(p.sellos, p.meta), meta: p.meta, premio: p.premio } : { tipo: 'vacia' };
}
