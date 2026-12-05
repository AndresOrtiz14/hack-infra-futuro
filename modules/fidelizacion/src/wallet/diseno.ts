import { pool } from '../db.js';
import { CABECERAS, ICONOS, LETRAS, MOVIMIENTOS, type Cabecera, type Codigo, type Diseno, type Estilo, type Fondo, type Icono, type Movimiento } from '../marca/diseno.js';

/** Las columnas del negocio que arman el diseño de su tarjeta. */
export const CAMPOS_DISENO = 'nombre, color, tarjeta_nombre, sello_icono, sello_estilo, franja_fondo, codigo_tipo, datos_local, tarjeta_cabecera, tarjeta_letra, tarjeta_negrita, tarjeta_mayusculas, logo_zoom, logo_x, logo_y, logo_relleno, tarjeta_movimiento, tarjeta_brillo';

const logos = new Map<string, { en: number; uri: string | null }>();

/** El logo del local como data URI. Se recuerda hasta que cambia: va en cada tarjeta y cada aviso. */
export async function logoDelNegocio(negocioId: string): Promise<string | null> {
  const { rows } = await pool.query<{ en: Date }>('SELECT cambiado_en AS en FROM logos_negocio WHERE negocio_id = $1', [negocioId]);
  if (!rows[0]) { logos.delete(negocioId); return null; }
  const en = rows[0].en.getTime();
  const guardado = logos.get(negocioId);
  if (guardado?.en === en) return guardado.uri;
  const { rows: imagen } = await pool.query<{ tipo: string; datos: string }>(
    `SELECT tipo, encode(imagen, 'base64') AS datos FROM logos_negocio WHERE negocio_id = $1`, [negocioId]);
  const uri = imagen[0] ? `data:${imagen[0].tipo};base64,${imagen[0].datos.replace(/\s/g, '')}` : null;
  logos.set(negocioId, { en, uri });
  return uri;
}

export function disenoDeFila(n: any, logo: string | null): Diseno {
  return {
    nombre: n.tarjeta_nombre || n.nombre,
    color: /^#[0-9a-fA-F]{6}$/.test(n.color) ? n.color : '#1F2937',
    icono: (n.sello_icono in ICONOS ? n.sello_icono : 'estrella') as Icono,
    estilo: (n.sello_estilo ?? 'circulos') as Estilo,
    fondo: (n.franja_fondo === 'liso' ? 'liso' : 'aurora') as Fondo,
    codigo: (n.codigo_tipo ?? 'barras') as Codigo,
    datos: n.datos_local ?? null,
    logo,
    cabecera: (n.tarjeta_cabecera in CABECERAS ? n.tarjeta_cabecera : 'logo_nombre') as Cabecera,
    letra: n.tarjeta_letra in LETRAS ? n.tarjeta_letra : 'manrope',
    negrita: n.tarjeta_negrita ?? true,
    mayusculas: n.tarjeta_mayusculas ?? false,
    encuadre: { zoom: n.logo_zoom ?? null, x: n.logo_x ?? 0.5, y: n.logo_y ?? 0.5 },
    relleno: n.logo_relleno === 'tarjeta' ? 'tarjeta' : 'blanco',
    movimiento: (n.tarjeta_movimiento in MOVIMIENTOS ? n.tarjeta_movimiento : 'suave') as Movimiento,
    brillo: n.tarjeta_brillo ?? true,
  };
}

export async function disenoDelNegocio(negocioId: string): Promise<Diseno> {
  const { rows } = await pool.query(`SELECT ${CAMPOS_DISENO} FROM negocios WHERE id = $1`, [negocioId]);
  return disenoDeFila(rows[0], await logoDelNegocio(negocioId));
}
