import { pool } from './db.js';
import { icono } from './marca/panel.js';
import { e, pesos } from './vistas.js';

export type Periodo = 'hoy' | '7' | '30';
export const PERIODOS: Periodo[] = ['hoy', '7', '30'];

export interface Dashboard {
  fieles_ayer: number;
  fieles_anteayer: number;
  total_fieles: number;
  se_van: { cliente_id: string; id_tarjeta: string; nombre: string; dias_sin_venir: number; cada_cuanto_dias: number; favorito: string | null }[];
  se_van_total: number;
  mejores: { cliente_id: string; id_tarjeta: string; nombre: string; visitas: number; favorito: string | null }[];
  productos_fieles: { producto: string; porcentaje: number }[];
  cuando_vienen: { dia_semana: number; hora: number; visitas: number }[];
  control: { clientes_con_avisos: number; clientes_control: number; gasto_con_avisos: number; gasto_control: number; ventas_extra: number | null };
  avisos_30_dias: { tipo: string; enviados: number }[];
  /** Clientes fieles al cierre de cada una de las últimas 12 semanas; el último es hoy. */
  fieles_semanas: number[];
  /** Lo que pasó en el período elegido (hoy, 7 o 30 días). */
  periodo: { cual: Periodo; volvieron: number; tarjetas_nuevas: number; premios_canjeados: number; sellos: number };
  premios_listos: { cantidad: number; mas_antiguo: string | null };
  /** Clientes a 1 o 2 sellos de su premio. */
  cerca_del_premio: number;
  /** Ventas de los últimos 30 días: cuántas llevaron tarjeta. */
  con_tarjeta: { ventas: number; total: number };
  ultima_venta: string | null;
}

const MINIMO_CONTROL = 5;

/** Todo lo que ve el dueño en la mañana, del negocio activo. Las fechas van en su hora local. */
export async function datosDashboard(ahora: Date = new Date(), cual: Periodo = '7'): Promise<Dashboard> {
  const zona = (await pool.query('SELECT zona_horaria FROM negocios WHERE id = negocio_activo()')).rows[0]?.zona_horaria ?? 'America/Santiago';
  // Postgres exige pasar solo los parámetros que la consulta usa.
  const consulta = (sql: string) => pool.query(sql, sql.includes('$3') ? [ahora, zona, cual] : sql.includes('$2') ? [ahora, zona] : sql.includes('$1') ? [ahora] : []).then((r) => r.rows);
  // Desde cuándo cuenta el período: hoy es desde la medianoche del local; los demás, días corridos hacia atrás.
  const DESDE = `(CASE WHEN $3 = 'hoy' THEN date_trunc('day', $1::timestamptz AT TIME ZONE $2) AT TIME ZONE $2
                       ELSE $1::timestamptz - make_interval(days => $3::int) END)`;
  const [visitas, seVan, mejores, productos, cuando, control, avisos, semanas, periodo, premios, cerca, tarjeta, ultima] = await Promise.all([
    consulta(
      `SELECT COUNT(DISTINCT v.cliente_id) FILTER (WHERE (v.fecha AT TIME ZONE $2)::date = ($1::timestamptz AT TIME ZONE $2)::date - 1)::int AS ayer,
              COUNT(DISTINCT v.cliente_id) FILTER (WHERE (v.fecha AT TIME ZONE $2)::date = ($1::timestamptz AT TIME ZONE $2)::date - 2)::int AS anteayer,
              (SELECT COUNT(*) FROM costumbres WHERE fiel)::int AS total
       FROM compras v JOIN costumbres k ON k.cliente_id = v.cliente_id AND k.fiel
       WHERE NOT v.anulada AND v.fecha > $1::timestamptz - interval '3 days'`),
    consulta(
      `SELECT c.id AS cliente_id, c.codigo AS id_tarjeta, c.nombre, floor(extract(epoch FROM $1::timestamptz - k.ultima_visita) / 86400)::int AS dias_sin_venir,
              round(k.frecuencia_dias)::int AS cada_cuanto_dias, k.favorito, COUNT(*) OVER ()::int AS total
       FROM costumbres k JOIN clientes c ON c.id = k.cliente_id WHERE k.se_va
       ORDER BY k.dias_distintos DESC, k.ultima_visita DESC LIMIT 20`),
    consulta(
      `SELECT c.id AS cliente_id, c.codigo AS id_tarjeta, c.nombre, k.visitas_periodo AS visitas, k.favorito
       FROM costumbres k JOIN clientes c ON c.id = k.cliente_id WHERE k.visitas_periodo > 0
       ORDER BY k.visitas_periodo DESC, k.ultima_visita DESC LIMIT 10`),
    consulta(
      `SELECT i.nombre AS producto,
              round(100.0 * COUNT(DISTINCT v.cliente_id) / NULLIF((SELECT COUNT(*) FROM costumbres WHERE fiel), 0))::int AS porcentaje
       FROM compras v JOIN compra_items i ON i.compra_id = v.id JOIN costumbres k ON k.cliente_id = v.cliente_id AND k.fiel
       WHERE NOT v.anulada AND i.total > 0 AND v.fecha > $1::timestamptz - interval '30 days'
       GROUP BY i.nombre ORDER BY porcentaje DESC, i.nombre LIMIT 10`),
    consulta(
      `SELECT extract(isodow FROM v.fecha AT TIME ZONE $2)::int AS dia_semana, extract(hour FROM v.fecha AT TIME ZONE $2)::int AS hora,
              COUNT(*)::int AS visitas
       FROM compras v JOIN costumbres k ON k.cliente_id = v.cliente_id AND k.fiel
       WHERE NOT v.anulada AND v.fecha > $1::timestamptz - interval '30 days'
       GROUP BY 1, 2 ORDER BY 1, 2`),
    // Solo cuentan quienes podrían recibir ofertas: con tarjeta y permiso de marketing.
    consulta(
      `SELECT c.grupo_control, COUNT(*)::int AS clientes,
              COALESCE(AVG((SELECT COALESCE(SUM(v.total), 0) FROM compras v
                WHERE v.cliente_id = c.id AND NOT v.anulada AND v.fecha > $1::timestamptz - interval '30 days')), 0)::float AS gasto
       FROM clientes c WHERE c.acepto_datos_en IS NOT NULL AND c.acepto_marketing_en IS NOT NULL
       GROUP BY c.grupo_control`),
    consulta(
      `SELECT tipo, COUNT(*)::int AS enviados FROM avisos
       WHERE estado = 'enviado' AND enviado_en > $1::timestamptz - interval '30 days' GROUP BY tipo ORDER BY enviados DESC`),
    // Fieles al cierre de cada semana, con la misma regla de costumbres: días distintos con compra dentro de la ventana del local.
    consulta(
      `WITH n AS (SELECT fiel_visitas, fiel_dias FROM negocios WHERE id = negocio_activo())
       SELECT g AS hace, (SELECT COUNT(*) FROM (
                SELECT v.cliente_id FROM compras v JOIN clientes c ON c.id = v.cliente_id AND c.acepto_datos_en IS NOT NULL, n
                WHERE NOT v.anulada AND v.fecha <= $1::timestamptz - make_interval(days => 7 * g)
                  AND v.fecha > $1::timestamptz - make_interval(days => 7 * g + n.fiel_dias)
                GROUP BY v.cliente_id, n.fiel_visitas HAVING COUNT(DISTINCT (v.fecha AT TIME ZONE $2)::date) >= n.fiel_visitas) x)::int AS fieles
       FROM generate_series(11, 0, -1) g`),
    consulta(
      `SELECT
         (SELECT COUNT(DISTINCT v.cliente_id) FROM compras v WHERE NOT v.anulada AND v.cliente_id IS NOT NULL AND v.fecha > ${DESDE} AND v.fecha <= $1
            AND EXISTS (SELECT 1 FROM compras a WHERE a.cliente_id = v.cliente_id AND NOT a.anulada AND a.fecha < v.fecha))::int AS volvieron,
         (SELECT COUNT(*) FROM clientes WHERE acepto_datos_en IS NOT NULL AND creado_en > ${DESDE} AND creado_en <= $1)::int AS tarjetas_nuevas,
         (SELECT COUNT(*) FROM premios WHERE estado = 'canjeado' AND canjeado_en > ${DESDE} AND canjeado_en <= $1)::int AS premios_canjeados,
         (SELECT COALESCE(SUM(delta), 0) FROM movimientos_sellos WHERE motivo = 'compra' AND creado_en > ${DESDE} AND creado_en <= $1)::int AS sellos`),
    consulta(`SELECT COUNT(*)::int AS cantidad, MIN(emitido_en) AS mas_antiguo FROM premios WHERE estado = 'disponible'`),
    consulta(
      `SELECT COUNT(DISTINCT s.cliente_id)::int AS n FROM (
         SELECT m.cliente_id, m.programa_id, SUM(m.delta) AS saldo FROM movimientos_sellos m GROUP BY 1, 2) s
       JOIN programas p ON p.id = s.programa_id AND p.activo WHERE p.meta - s.saldo BETWEEN 1 AND 2`),
    consulta(
      `SELECT COUNT(*) FILTER (WHERE cliente_id IS NOT NULL)::int AS ventas, COUNT(*)::int AS total
       FROM compras WHERE NOT anulada AND fecha > $1::timestamptz - interval '30 days'`),
    consulta(`SELECT MAX(creado_en) AS ultima FROM compras`),
  ]);
  const grupo = (esControl: boolean) => control.find((g) => g.grupo_control === esControl) ?? { clientes: 0, gasto: 0 };
  const [conAvisos, sinAvisos] = [grupo(false), grupo(true)];
  const comparable = sinAvisos.clientes >= MINIMO_CONTROL && conAvisos.clientes >= MINIMO_CONTROL;
  const p = periodo[0];
  return {
    fieles_ayer: visitas[0]?.ayer ?? 0,
    fieles_anteayer: visitas[0]?.anteayer ?? 0,
    total_fieles: visitas[0]?.total ?? 0,
    se_van: seVan.map(({ total: _t, ...c }) => c) as Dashboard['se_van'],
    se_van_total: seVan[0]?.total ?? 0,
    mejores: mejores as Dashboard['mejores'],
    productos_fieles: productos as Dashboard['productos_fieles'],
    cuando_vienen: cuando as Dashboard['cuando_vienen'],
    control: {
      clientes_con_avisos: conAvisos.clientes,
      clientes_control: sinAvisos.clientes,
      gasto_con_avisos: Math.round(conAvisos.gasto),
      gasto_control: Math.round(sinAvisos.gasto),
      ventas_extra: comparable ? Math.round((conAvisos.gasto - sinAvisos.gasto) * conAvisos.clientes) : null,
    },
    avisos_30_dias: avisos as Dashboard['avisos_30_dias'],
    fieles_semanas: semanas.map((s) => s.fieles),
    periodo: { cual, volvieron: p.volvieron, tarjetas_nuevas: p.tarjetas_nuevas, premios_canjeados: p.premios_canjeados, sellos: p.sellos },
    premios_listos: { cantidad: premios[0].cantidad, mas_antiguo: premios[0].mas_antiguo ? new Date(premios[0].mas_antiguo).toISOString() : null },
    cerca_del_premio: cerca[0].n,
    con_tarjeta: { ventas: tarjeta[0].ventas, total: tarjeta[0].total },
    ultima_venta: ultima[0].ultima ? new Date(ultima[0].ultima).toISOString() : null,
  };
}

// ---------------- La vista: el pase del día ----------------

const IC = {
  avisos: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  regalo: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-1.5-3-5-3-5-1s3 1 5 1zm0 0c1.5-3 5-3 5-1s-3 1-5 1z',
  sello: 'M12 3a5 5 0 0 1 3 9v2h3a2 2 0 0 1 2 2v3H4v-3a2 2 0 0 1 2-2h3v-2a5 5 0 0 1 3-9z',
  tarjeta: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18M7 15h4',
  ok: 'M5 12.5l4.5 4.5L19 7.5',
};
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS_LARGOS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
// Cinco tonos de azul que también cambian de claridad, para que se distingan sin depender del color.
const TONOS = ['#F1F4FA', '#D9E4FF', '#A9C2FF', '#6E95FF', '#2F6BFF', '#0A1A4F'];

/** Los mensajes que manda el Inicio a cada grupo. Son publicidad: respetan permiso, grupo de control y tope semanal. */
export const MENSAJES_INICIO = {
  se_van: 'Te echamos de menos. Pasa esta semana y te esperamos.',
  premio_listo: 'Tu premio te está esperando. Pasa a buscarlo cuando quieras.',
  cerca: 'Te falta muy poco para tu premio. Te esperamos.',
} as const;
export type GrupoInicio = keyof typeof MENSAJES_INICIO;

const plural = (n: number, uno: string, varios: string) => `${n.toLocaleString('es-CL')} ${n === 1 ? uno : varios}`;
const hace = (iso: string, ahora: Date) => {
  const min = Math.max(0, Math.round((ahora.getTime() - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${plural(Math.round(h / 24), 'día', 'días')}`;
};
const iniciales = (n: string) => n.trim().split(/\s+/).map((p) => p[0] ?? '').slice(0, 2).join('').toUpperCase();

/** La curva de fieles del pase: trazo de growth con su brillo y el punto de hoy. */
function curva(serie: number[], w = 520, h = 210): string {
  const max = Math.max(...serie), min = Math.min(...serie);
  const plano = max === min;
  const bajo = plano ? 0 : min * 0.9, alto = plano ? Math.max(1, max) * 2 : max * 1.04;
  const px = (i: number) => (i / (serie.length - 1)) * (w - 24) + 12;
  const py = (v: number) => h - 14 - ((v - bajo) / (alto - bajo)) * (h - 34);
  const d = serie.map((v, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)} ${py(v).toFixed(1)}`).join(' ');
  const [ux, uy] = [px(serie.length - 1), py(serie[serie.length - 1] ?? 0)];
  return `<svg class="curva" viewBox="0 0 ${w} ${h}" role="img" aria-label="Clientes fieles en las últimas 12 semanas: de ${serie[0]} a ${serie[serie.length - 1]}"><defs><linearGradient id="ini-g" x1="0" x2="1"><stop offset="0" stop-color="#2F6BFF"/><stop offset="1" stop-color="#8FB0FF"/></linearGradient><linearGradient id="ini-a" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#8FB0FF" stop-opacity=".3"/><stop offset="1" stop-color="#8FB0FF" stop-opacity="0"/></linearGradient></defs><path d="${d} L${px(serie.length - 1)} ${h} L${px(0)} ${h}Z" fill="url(#ini-a)"/><path class="trazo" d="${d}" fill="none" stroke="url(#ini-g)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${ux}" cy="${uy}" r="7" fill="#fff"/><circle class="halo" cx="${ux}" cy="${uy}" r="13" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2"/></svg>`;
}

function calor(d: Dashboard): string {
  if (d.cuando_vienen.length === 0) return '<p class="vacio">Cuando tus clientes fieles vengan, aquí verás qué días y a qué hora llegan.</p>';
  const horasConDatos = d.cuando_vienen.map((c) => c.hora);
  const desde = Math.min(...horasConDatos), hasta = Math.max(...horasConDatos);
  const horas = Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i);
  const max = Math.max(...d.cuando_vienen.map((c) => c.visitas));
  const de = (dia: number, h: number) => d.cuando_vienen.find((c) => c.dia_semana === dia && c.hora === h)?.visitas ?? 0;
  const tono = (v: number) => TONOS[v === 0 ? 0 : Math.min(5, 1 + Math.floor((v / max) * 4.999))];
  return `<div class="calor-caja"><div class="calor" style="grid-template-columns:34px repeat(${horas.length},minmax(16px,1fr))">
    <span></span>${horas.map((h) => `<small class="hh">${h}</small>`).join('')}
    ${DIAS.map((dia, i) => `<small class="dd">${dia}</small>${horas.map((h) => { const v = de(i + 1, h); return `<i style="background:${tono(v)}" title="${dia} ${h}:00, ${plural(v, 'visita', 'visitas')}"></i>`; }).join('')}`).join('')}
  </div></div>`;
}

const textoPeriodo: Record<Periodo, { volvieron: string; nuevas: string; canjeados: string; sellos: string }> = {
  hoy: { volvieron: 'volvieron hoy', nuevas: 'tarjetas nuevas hoy', canjeados: 'premios canjeados hoy', sellos: 'hoy' },
  '7': { volvieron: 'volvieron esta semana', nuevas: 'tarjetas nuevas', canjeados: 'premios canjeados', sellos: 'esta semana' },
  '30': { volvieron: 'volvieron en 30 días', nuevas: 'tarjetas nuevas en 30 días', canjeados: 'premios canjeados en 30 días', sellos: 'en 30 días' },
};

export function vistaDashboard(slug: string, d: Dashboard, o: { nombre?: string; ahora?: Date; zona?: string; enviado?: { grupo: GrupoInicio; n: number } } = {}): string {
  const s = e(slug);
  const ahora = o.ahora ?? new Date();
  const local = new Date(ahora.toLocaleString('en-US', { timeZone: o.zona ?? 'America/Santiago' }));
  const hoy = `${DIAS_LARGOS[local.getDay()]} ${local.getDate()} de ${MESES[local.getMonth()]}`;
  const hora = local.getHours();
  const saludo = hora < 12 ? 'Buenos días' : hora < 20 ? 'Buenas tardes' : 'Buenas noches';
  const nombre = (o.nombre ?? '').trim().split(/\s+/)[0];
  const t = textoPeriodo[d.periodo.cual];

  const semanas = d.fieles_semanas.length ? d.fieles_semanas : [0];
  const fieles = semanas[semanas.length - 1] ?? 0;
  const crecio = fieles - (semanas[0] ?? 0);
  const titular = fieles === 0
    ? 'Todavía no tienes <em>clientes fieles</em>. Aparecen cuando alguien viene seguido.'
    : `Tienes <em>${plural(fieles, 'cliente fiel', 'clientes fieles')}</em>${crecio > 0 ? `, ${crecio} más que hace tres meses.` : crecio < 0 ? `, ${-crecio} menos que hace tres meses.` : ', igual que hace tres meses.'}`;
  const bajada = [
    d.total_fieles > 0 ? (d.fieles_ayer === 0 ? 'Ayer no vino ninguno.' : d.fieles_ayer === 1 ? 'Ayer vino uno de ellos.' : `Ayer vinieron ${d.fieles_ayer} de ellos.`) : '',
    d.se_van_total > 0 ? `${plural(d.se_van_total, 'lleva', 'llevan')} semanas sin venir: un aviso hoy ${d.se_van_total === 1 ? 'lo trae' : 'los trae'} de vuelta.` : 'Nadie se está yendo: todos tus clientes siguen viniendo como siempre.',
  ].filter(Boolean).join(' ');

  const formAviso = (grupo: GrupoInicio, texto: string, clase = '') =>
    `<form method="post" action="/panel/${s}/inicio/aviso"><input type="hidden" name="grupo" value="${grupo}"><button type="submit" class="${clase}">${texto}</button></form>`;

  const conexion = d.ultima_venta
    ? (ahora.getTime() - new Date(d.ultima_venta).getTime() < 36 * 3600_000
      ? `<span class="conex"><i></i>Ventas al día · última ${hace(d.ultima_venta, ahora)}</span>`
      : `<span class="conex quieta"><i></i>Última venta ${hace(d.ultima_venta, ahora)}</span>`)
    : '<span class="conex quieta"><i></i>Todavía no llegan ventas</span>';
  const periodos = `<nav class="seg" aria-label="Período">${([['hoy', 'Hoy'], ['7', '7 días'], ['30', '30 días']] as const).map(([k, txt]) =>
    `<a href="/panel/${s}${k === '7' ? '' : `?periodo=${k}`}"${k === d.periodo.cual ? ' aria-current="page"' : ''}>${txt}</a>`).join('')}</nav>`;

  const enviado = o.enviado
    ? `<p class="${o.enviado.n ? 'ok' : 'error'}" role="status">${icono(IC.ok, 18)}${o.enviado.n
      ? `${plural(o.enviado.n, 'aviso en camino', 'avisos en camino')}. A quien ya recibió 2 esta semana o no aceptó publicidad, no le llega.`
      : 'No había a quién mandarle el aviso.'}</p>`
    : '';

  const ficha = (c: { cliente_id: string; nombre: string }) => `/panel/${s}/clientes/${e(c.cliente_id)}`;
  const seVan = d.se_van.length === 0
    ? '<p class="vacio">Nadie se está yendo. Cuando alguien que venía seguido deje de venir, aparece aquí.</p>'
    : `<ul class="filas">${d.se_van.slice(0, 4).map((c) => `<li><span class="ini">${e(iniciales(c.nombre))}</span><a class="fq" href="${ficha(c)}"><b>${e(c.nombre)}</b><small>Venía cada ${plural(c.cada_cuanto_dias, 'día', 'días')}</small></a><span class="num rosa">${plural(c.dias_sin_venir, 'día', 'días')}</span></li>`).join('')}</ul>`;
  const mejores = d.mejores.length === 0
    ? '<p class="vacio">Tus mejores clientes aparecen cuando empiecen a sumar visitas.</p>'
    : `<ul class="filas">${d.mejores.slice(0, 4).map((c) => `<li><span class="ini">${e(iniciales(c.nombre))}</span><a class="fq" href="${ficha(c)}"><b>${e(c.nombre)}</b><small>${c.favorito ? `Pide ${e(c.favorito)}` : `Tarjeta ${e(c.id_tarjeta)}`}</small></a><span class="num">${c.visitas}<small>${c.visitas === 1 ? 'visita' : 'visitas'}</small></span></li>`).join('')}</ul>`;
  const porcentaje = d.con_tarjeta.total ? Math.round((100 * d.con_tarjeta.ventas) / d.con_tarjeta.total) : 0;
  const premios = `<ul class="filas envuelve">
    <li><span class="cf-ic">${icono(IC.regalo, 16)}</span><span class="fq"><b>${d.premios_listos.cantidad ? `${plural(d.premios_listos.cantidad, 'premio listo', 'premios listos')} sin canjear` : 'Ningún premio esperando'}</b><small>${d.premios_listos.mas_antiguo ? `El más antiguo, ${hace(d.premios_listos.mas_antiguo, ahora)}` : 'Todos los premios se canjearon'}</small></span>${d.premios_listos.cantidad ? formAviso('premio_listo', 'Recordar', 'secundario') : ''}</li>
    <li><span class="cf-ic">${icono(IC.sello, 16)}</span><span class="fq"><b>${d.cerca_del_premio ? `${plural(d.cerca_del_premio, 'cliente', 'clientes')} a un paso del premio` : 'Nadie a un paso del premio'}</b><small>Les faltan 1 o 2 sellos</small></span>${d.cerca_del_premio ? formAviso('cerca', 'Avisar', 'secundario') : ''}</li>
    <li><span class="cf-ic">${icono(IC.tarjeta, 16)}</span><span class="fq"><b>${plural(d.periodo.sellos, 'sello', 'sellos')} ${t.sellos}</b><small>${d.con_tarjeta.total ? `${porcentaje}% de las ventas del mes llevan tarjeta` : 'Todavía no llegan ventas'}</small></span></li>
  </ul>`;
  const productos = d.productos_fieles.length === 0
    ? '<p class="vacio">Aquí verás lo que más compran tus clientes fieles.</p>'
    : `<ul class="barras">${d.productos_fieles.slice(0, 5).map((p) => `<li><span class="bt">${e(p.producto)}</span><span class="bb"><i style="width:${Math.min(100, p.porcentaje)}%"></i></span><b>${p.porcentaje}%</b></li>`).join('')}</ul>`;
  const avisosVendieron = d.control.ventas_extra === null
    ? `<span class="cf-t">Lo que venden tus avisos</span><small class="suave">Se calcula con 5 clientes en cada grupo</small>`
    : `<span class="cf-t">Tus avisos vendieron</span><b class="plata">${pesos(d.control.ventas_extra)}</b>`;

  return `<style>${CSS_INICIO}</style>
<div class="inicio">
  <div class="ini-cab"><p class="fecha">${hoy}</p><div class="ini-der">${conexion}${periodos}</div></div>
  ${enviado}
  <section class="pase" aria-label="Resumen">
    <div><span class="saludo">${saludo}${nombre ? `, ${e(nombre)}` : ''}</span>
      <h1>${titular}</h1>
      <p>${bajada}</p>
      <div class="acc">${d.se_van_total ? formAviso('se_van', `${icono(IC.avisos, 16)}${d.se_van_total === 1 ? 'Mandarle un aviso' : `Mandar aviso a los ${d.se_van_total}`}`, 'claro') + '<a class="b-borde" href="#se-van">Ver quiénes son</a>' : `<a class="b-borde" href="/panel/${s}/avisos">Ir a los avisos</a>`}</div>
      <div class="pase-cifras"><div><b>${d.periodo.volvieron.toLocaleString('es-CL')}</b><small>${t.volvieron}</small></div><div><b>${d.periodo.tarjetas_nuevas.toLocaleString('es-CL')}</b><small>${t.nuevas}</small></div><div><b>${d.periodo.premios_canjeados.toLocaleString('es-CL')}</b><small>${t.canjeados}</small></div></div>
    </div>
    <div class="graf">${curva(semanas)}<div class="ejes"><span>Hace 12 semanas</span><span>Esta semana</span></div></div>
  </section>
  <div class="ini-grid">
    <section class="tarj" id="se-van"><div class="tarj-cab"><h2>Se están yendo</h2>${d.se_van_total > 4 ? `<span class="cuenta">${d.se_van_total} en total</span>` : ''}</div>${seVan}</section>
    <section class="tarj"><div class="tarj-cab"><h2>Tus mejores clientes</h2><span class="cuenta">últimos 30 días</span></div>${mejores}</section>
    <section class="tarj"><div class="tarj-cab"><h2>Premios y sellos</h2></div>${premios}</section>
    <section class="tarj ancha"><div class="tarj-cab"><h2>Cuándo vienen tus fieles</h2><span class="ley" aria-hidden="true">Menos${TONOS.slice(1).map((c) => `<i style="background:${c}"></i>`).join('')}Más</span></div>${calor(d)}</section>
    <section class="tarj"><div class="tarj-cab"><h2>Lo que más llevan</h2></div>${productos}<div class="pie-plata">${avisosVendieron}</div></section>
  </div>
</div>`;
}

const CSS_INICIO = `
.clasico:has(.inicio){max-width:1240px}
.inicio{display:flex;flex-direction:column;gap:18px;color:#0B1533}
.inicio .ini-cab{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
.inicio .fecha{margin:0;font-weight:700;color:#4B5878}
.inicio .ini-der{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.inicio .conex{display:inline-flex;align-items:center;gap:7px;height:30px;padding:0 12px;border-radius:999px;background:#E3F5EC;color:#1F6B45;font-weight:700;font-size:12.5px;white-space:nowrap}
.inicio .conex i{width:7px;height:7px;border-radius:50%;background:#1F9D60;box-shadow:0 0 0 3px rgba(31,157,96,.18)}
.inicio .conex.quieta{background:#EEF1F7;color:#4B5878}.inicio .conex.quieta i{background:#7A88A8;box-shadow:none}
.inicio .seg{display:inline-flex;padding:3px;border-radius:11px;background:#E7ECF6;gap:2px}
.clasico .inicio .seg a{display:inline-flex;align-items:center;height:32px;padding:0 12px;border-radius:8px;font-weight:700;font-size:12.5px;color:#4B5878;text-decoration:none}
.clasico .inicio .seg a[aria-current]{background:#fff;color:#0B1533;box-shadow:0 1px 3px rgba(11,21,51,.12)}
.inicio .ok,.inicio .error{margin:0}
.inicio .pase{position:relative;overflow:hidden;border-radius:24px;padding:28px 32px;color:#fff;background:radial-gradient(120% 140% at 100% 0%,#2F6BFF 0%,#1534A8 38%,#0A1A4F 70%);box-shadow:0 20px 50px rgba(10,26,79,.35);display:grid;grid-template-columns:minmax(0,1fr) minmax(0,.9fr);gap:24px;align-items:center}
.inicio .pase::after{content:"";position:absolute;inset:0;background:radial-gradient(circle at 18px 18px,rgba(255,255,255,.07) 1.2px,transparent 1.6px) 0 0/22px 22px;pointer-events:none}
.inicio .pase>*{position:relative;z-index:1;min-width:0}
.inicio .saludo{font-size:13px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#A9C2FF}
.clasico .inicio .pase h1{margin:8px 0 0;font:800 38px/1.1 Gabarito,Manrope,sans-serif;letter-spacing:-.015em;color:#fff}
.inicio .pase h1 em{font-style:normal;color:#A9C2FF}
.clasico .inicio .pase p{margin:10px 0 0;font-size:15px;color:#D6E2FF;line-height:1.5}
.inicio .acc{display:flex;gap:10px;margin-top:18px;align-items:center;flex-wrap:wrap}
.inicio .acc form{margin:0}
.clasico .inicio .pase button.claro{background:#fff;color:#0B1533;box-shadow:none;height:44px}
.clasico .inicio .b-borde{display:inline-flex;align-items:center;height:44px;padding:0 16px;border-radius:12px;border:1.5px solid rgba(255,255,255,.35);color:#fff;font-weight:700;font-size:14px;text-decoration:none}
.clasico .inicio .b-borde:hover{border-color:#fff}
.inicio .pase-cifras{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1px;background:rgba(255,255,255,.14);border-radius:16px;overflow:hidden;margin-top:18px}
.inicio .pase-cifras div{background:rgba(10,26,79,.55);padding:12px 14px;display:flex;flex-direction:column;gap:2px}
.inicio .pase-cifras b{font:800 24px/1.1 Gabarito,Manrope,sans-serif}.inicio .pase-cifras small{font-size:12px;color:#CFE0FF;font-weight:600}
.inicio .graf{display:flex;flex-direction:column;gap:6px}
.inicio .curva{display:block;width:100%;height:auto}
.inicio .curva .trazo{clip-path:inset(-10px 100% -10px -10px);animation:ini-trazo 1.1s cubic-bezier(.3,.7,.2,1) .15s forwards}
.inicio .curva .halo{transform-box:fill-box;transform-origin:center;animation:ini-halo 2.4s ease-out 1.2s infinite}
@keyframes ini-trazo{to{clip-path:inset(-10px -10px -10px -10px)}}
@keyframes ini-halo{0%{transform:scale(.6);opacity:1}100%{transform:scale(1.6);opacity:0}}
.inicio .ejes{display:flex;justify-content:space-between;font-size:11.5px;color:#A9C2FF;font-weight:600}
.inicio .ini-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}
.inicio .tarj{background:#fff;border-radius:18px;padding:20px 22px;display:flex;flex-direction:column;gap:14px;min-width:0;box-shadow:0 1px 0 rgba(11,21,51,.04),0 10px 30px rgba(11,21,51,.06)}
.inicio .tarj.ancha{grid-column:span 2}
.inicio .tarj-cab{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.clasico .inicio .tarj h2{margin:0;font:800 17px/1.2 Gabarito,Manrope,sans-serif}
.inicio .cuenta{font-size:12.5px;font-weight:700;color:#5D6A8A;white-space:nowrap}
.inicio .vacio{margin:0;font-size:13.5px;color:#5D6A8A;line-height:1.5}
.inicio .filas{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.inicio .filas li{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid #EEF1F7;min-height:56px}
.inicio .filas li:first-child{border-top:0;padding-top:0;min-height:46px}
.inicio .filas form{margin:0}
.inicio .ini{width:34px;height:34px;border-radius:50%;background:#EAF0FF;color:#1F3FBF;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12.5px;flex:none}
.clasico .inicio .fq{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px;color:inherit;text-decoration:none;font-weight:400}
.inicio a.fq:hover b{color:#1F4FD8}
.inicio .fq b{font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.inicio .fq small{font-size:12.5px;color:#5D6A8A;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.inicio .envuelve .fq b{white-space:normal}
.inicio .num{font-weight:800;font-size:14px;white-space:nowrap;text-align:right}
.inicio .num small{display:block;font-weight:600;font-size:11.5px;color:#5D6A8A}
.inicio .rosa{color:#C0264B}
.inicio .cf-ic{width:30px;height:30px;border-radius:9px;background:#EAF0FF;color:#2F6BFF;display:flex;align-items:center;justify-content:center;flex:none}
.clasico .inicio .filas button{height:36px;padding:0 12px;font-size:13px;border-radius:10px}
.inicio .calor-caja{overflow-x:auto}
.inicio .calor{display:grid;gap:4px;align-items:center;min-width:420px}
.inicio .calor i{display:block;height:24px;border-radius:5px}
.inicio .calor .hh{font-size:10.5px;color:#5D6A8A;text-align:center;font-weight:600}
.inicio .calor .dd{font-size:11.5px;color:#4B5878;font-weight:700}
.inicio .ley{display:flex;align-items:center;gap:6px;font-size:11.5px;color:#5D6A8A}.inicio .ley i{width:14px;height:10px;border-radius:3px;display:block}
.inicio .barras{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.inicio .barras li{display:grid;grid-template-columns:minmax(0,118px) minmax(0,1fr) 40px;align-items:center;gap:10px;font-size:13.5px}
.inicio .bt{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.inicio .bb{height:10px;border-radius:99px;background:#EEF1F7;overflow:hidden}.inicio .bb i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#0A1A4F,#2F6BFF)}
.inicio .barras b{text-align:right;font-size:13px}
.inicio .pie-plata{margin-top:auto;border-top:1px solid #EEF1F7;padding-top:12px;display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap}
.inicio .cf-t{font-size:13px;font-weight:700;color:#4B5878}
.inicio .plata{font:800 20px Gabarito,Manrope,sans-serif}
@media (max-width:1100px){
  .inicio .pase{grid-template-columns:minmax(0,1fr)}
  .inicio .curva{max-height:180px}
  .inicio .ini-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media (max-width:720px){
  .inicio .pase{padding:22px 20px;border-radius:20px}
  .clasico .inicio .pase h1{font-size:28px}
  .inicio .pase-cifras b{font-size:20px}
  .inicio .ini-grid{grid-template-columns:minmax(0,1fr)}
  .inicio .tarj.ancha{grid-column:auto}
}
@media (prefers-reduced-motion: reduce){.inicio .curva .trazo{animation:none;clip-path:none}}
`;
