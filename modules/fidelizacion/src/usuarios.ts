import { createHash, randomBytes } from 'node:crypto';
import { pool } from './db.js';

export type Rol = 'dueno' | 'cajero';
export interface Usuario {
  id: string; negocio_id: string; nombre: string; correo: string | null; rol: Rol;
  clave_hash: string | null; externo_id: string | null; activo: boolean; ultimo_ingreso: Date | null; sesion_minima: Date | null;
  google_sub: string | null; google_correo: string | null; google_apagado: boolean;
}
export type TipoEnlace = 'invitacion' | 'recuperar' | 'acceso';

/** Cuánto dura cada enlace. La invitación da tiempo de abrir el correo; el acceso desde la caja es inmediato. */
export const DURACION_MIN: Record<TipoEnlace, number> = { invitacion: 2 * 24 * 60, recuperar: 30, acceso: 5 };

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Crea un enlace de un solo uso y anula los anteriores del mismo tipo para esa persona. */
export async function crearEnlace(usuario: Pick<Usuario, 'id' | 'negocio_id'>, tipo: TipoEnlace, creadoPor: string | null = null): Promise<string> {
  const token = randomBytes(24).toString('base64url');
  if (tipo !== 'acceso') {
    await pool.query(`UPDATE enlaces_usuario SET usado_en = now() WHERE usuario_id = $1 AND tipo = $2 AND usado_en IS NULL`, [usuario.id, tipo]);
  }
  await pool.query(
    `INSERT INTO enlaces_usuario (token_hash, usuario_id, negocio_id, tipo, vence_en, creado_por) VALUES ($1,$2,$3,$4, now() + make_interval(mins => $5), $6)`,
    [hashToken(token), usuario.id, usuario.negocio_id, tipo, DURACION_MIN[tipo], creadoPor],
  );
  return token;
}

export interface EnlaceVisto { tipo: TipoEnlace; creado_por: string | null; usado: boolean; vencido: boolean; usuario: Usuario; negocio: { id: string; slug: string; nombre: string; estado: string }; vigente: boolean }

/** Mira un enlace sin gastarlo. Corre como sistema: todavía no se sabe de qué negocio es. */
export async function verEnlace(token: string): Promise<EnlaceVisto | null> {
  const { rows } = await pool.query(
    `SELECT l.tipo, l.creado_por, l.usado_en IS NOT NULL AS usado, l.vence_en <= now() AS vencido, (l.usado_en IS NULL AND l.vence_en > now() AND u.activo) AS vigente, row_to_json(u.*) AS usuario,
            json_build_object('id', n.id, 'slug', n.slug, 'nombre', n.nombre, 'estado', n.estado) AS negocio
     FROM enlaces_usuario l JOIN usuarios u ON u.id = l.usuario_id JOIN negocios n ON n.id = l.negocio_id
     WHERE l.token_hash = $1`, [hashToken(token)]);
  return rows[0] ?? null;
}

/** Gasta el enlace. Devuelve false si ya se usó o venció, también si dos lo usan a la vez. */
export async function gastarEnlace(token: string): Promise<boolean> {
  const { rowCount } = await pool.query(
    `UPDATE enlaces_usuario SET usado_en = now() WHERE token_hash = $1 AND usado_en IS NULL AND vence_en > now()`, [hashToken(token)]);
  return rowCount === 1;
}

export async function usuarioPorCorreo(correo: string): Promise<Usuario | undefined> {
  return (await pool.query<Usuario>('SELECT * FROM usuarios WHERE lower(correo) = lower($1)', [correo.trim()])).rows[0];
}

export async function marcarIngreso(id: string): Promise<void> {
  await pool.query('UPDATE usuarios SET ultimo_ingreso = now() WHERE id = $1', [id]);
}

export const esCorreo = (valor: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(valor) && valor.length <= 120;

export async function usuarioPorGoogle(sub: string): Promise<Usuario | undefined> {
  return (await pool.query<Usuario>('SELECT * FROM usuarios WHERE google_sub = $1', [sub])).rows[0];
}

/** Liga la cuenta de Google a la persona. Devuelve false si esa cuenta ya está ligada a otra persona. */
export async function vincularGoogle(usuarioId: string, sub: string, correo: string): Promise<boolean> {
  try {
    await pool.query('UPDATE usuarios SET google_sub = $1, google_correo = $2, google_apagado = false WHERE id = $3', [sub, correo, usuarioId]);
    return true;
  } catch (error: any) {
    if (error.code === '23505') return false;
    throw error;
  }
}

/** Puede entrar: tiene clave, o Google vinculado. */
export const tieneAcceso = (u: Pick<Usuario, 'clave_hash' | 'google_sub'>) => Boolean(u.clave_hash || u.google_sub);
