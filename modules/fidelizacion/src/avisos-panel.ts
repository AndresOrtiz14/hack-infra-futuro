// La pantalla Avisos, forma C2 elegida el 18-11: la semana de ofertas con la banda oscura arriba.
// Cada día muestra sus ofertas; en los días que pasaron, a cuántos les llegó y cuántos volvieron.
// Abajo, lo que sale solo; y al final las reglas, la ubicación y los últimos avisos de siempre.
import { pool } from './db.js';
import { icono } from './marca/panel.js';
import { e, fecha, tabla } from './vistas.js';

export const SEMANAS_ATRAS = 8;
export const SEMANAS_ADELANTE = 8;

export interface OfertaDia {
  id: string;
  fecha: string;
  titulo: string;
  producto: string | null;
  para: 'todos' | 'fieles' | 'se_van';
  /** Cuántos la recibirían a su hora: con permiso de ofertas, fuera del grupo de comparación y con hora habitual. */
  alcance: number;
  llegaron: number;
  volvieron: number;
}

export interface SemanaAvisos {
  desplazamiento: number;
  hoy: string;
  dias: { fecha: string; ofertas: OfertaDia[] }[];
  automaticos: { tipo: string; enviados: number }[];
}

/** La semana del local (lunes a domingo, en su hora), corrida tantas semanas como diga el desplazamiento. */
export async function datosSemana(desplazamiento = 0, ahora: Date = new Date()): Promise<SemanaAvisos> {
  const d = Math.max(-SEMANAS_ATRAS, Math.min(SEMANAS_ADELANTE, Math.trunc(desplazamiento) || 0));
  const { rows: [r] } = await pool.query(
    `SELECT to_char(hoy, 'YYYY-MM-DD') AS hoy, to_char(date_trunc('week', hoy) + make_interval(days => 7 * $2), 'YYYY-MM-DD') AS lunes
     FROM (SELECT ($1::timestamptz AT TIME ZONE zona_horaria)::date AS hoy FROM negocios WHERE id = negocio_activo()) x`,
    [ahora, d],
  );
  const { rows: ofertas } = await pool.query(
    `SELECT o.id, to_char(o.fecha, 'YYYY-MM-DD') AS fecha, o.titulo, o.producto, o.para,
       (SELECT COUNT(*) FROM clientes c JOIN costumbres k ON k.cliente_id = c.id
         WHERE c.acepto_marketing_en IS NOT NULL AND NOT c.grupo_control AND k.minuto_habitual BETWEEN 510 AND 1290
           AND (lower(o.producto) = lower(k.favorito)
                OR (o.producto IS NULL AND (o.para = 'todos' OR (o.para = 'fieles' AND k.fiel) OR (o.para = 'se_van' AND k.se_va)))))::int AS alcance,
       (SELECT COUNT(*) FROM avisos a WHERE a.tipo = 'oferta' AND a.estado = 'enviado' AND a.clave = 'dia:' || o.fecha AND a.mensaje = o.titulo)::int AS llegaron,
       -- Volvió: compró en los 7 días después de que le llegó la oferta.
       (SELECT COUNT(*) FROM avisos a WHERE a.tipo = 'oferta' AND a.estado = 'enviado' AND a.clave = 'dia:' || o.fecha AND a.mensaje = o.titulo
          AND EXISTS (SELECT 1 FROM compras v WHERE v.cliente_id = a.cliente_id AND NOT v.anulada
                        AND v.fecha > a.enviado_en AND v.fecha <= a.enviado_en + interval '7 days'))::int AS volvieron
     FROM ofertas o WHERE o.activa AND o.fecha BETWEEN $1::date AND $1::date + 6 ORDER BY o.fecha, o.creado_en`,
    [r.lunes],
  );
  const { rows: automaticos } = await pool.query(
    `SELECT tipo, COUNT(*)::int AS enviados FROM avisos
     WHERE estado = 'enviado' AND tipo NOT IN ('oferta', 'manual') AND enviado_en > $1::timestamptz - interval '30 days' GROUP BY tipo`,
    [ahora],
  );
  const lunes = new Date(`${r.lunes}T12:00:00Z`);
  const dias = Array.from({ length: 7 }, (_, i) => {
    const f = new Date(lunes.getTime() + i * 86_400_000).toISOString().slice(0, 10);
    return { fecha: f, ofertas: ofertas.filter((o) => o.fecha === f) as OfertaDia[] };
  });
  return { desplazamiento: d, hoy: r.hoy, dias, automaticos };
}

const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DIAS_LARGOS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const dia = (f: string) => new Date(`${f}T12:00:00Z`);
const corto = (f: string) => `${DIAS[dia(f).getUTCDay()]} ${dia(f).getUTCDate()}`;
const rango = (a: string, b: string) => {
  const x = dia(a), y = dia(b);
  return x.getUTCMonth() === y.getUTCMonth()
    ? `${x.getUTCDate()} al ${y.getUTCDate()} de ${MESES[y.getUTCMonth()]}`
    : `${x.getUTCDate()} de ${MESES[x.getUTCMonth()]} al ${y.getUTCDate()} de ${MESES[y.getUTCMonth()]}`;
};
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const PARA: Record<string, string> = { todos: 'Todos', fieles: 'Fieles', se_van: 'Los que se están yendo' };

/** Los avisos que salen solos, en el orden en que le llegan a un cliente. */
const AUTOMATICOS: { tipo: string; nombre: string; cuando: string; ic: string }[] = [
  { tipo: 'primer_sello', nombre: 'Primer sello', cuando: 'Al sumar su primer sello', ic: 'M12 3a5 5 0 0 1 3 9v2h3a2 2 0 0 1 2 2v3H4v-3a2 2 0 0 1 2-2h3v-2a5 5 0 0 1 3-9z' },
  { tipo: 'mitad', nombre: 'La mitad', cuando: 'Al pasar la mitad de la tarjeta', ic: 'M12 21a9 9 0 1 0 0-18v18z' },
  { tipo: 'falta_uno', nombre: 'Le falta uno', cuando: 'Cuando le falta 1 sello', ic: 'M12 8v8M9 10l3-2M5 12a7 7 0 1 0 14 0 7 7 0 0 0-14 0' },
  { tipo: 'premio', nombre: 'Premio listo', cuando: 'Al completar la tarjeta', ic: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-1.5-3-5-3-5-1s3 1 5 1zm0 0c1.5-3 5-3 5-1s-3 1-5 1z' },
  { tipo: 'premio_por_vencer', nombre: 'Premio por vencer', cuando: 'Antes de que venza su premio', ic: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z' },
  { tipo: 'sellos_por_vencer', nombre: 'Sellos por vencer', cuando: 'Antes de perder sus sellos', ic: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z' },
  { tipo: 'cumpleanos', nombre: 'Cumpleaños', cuando: 'El día de su cumpleaños', ic: 'M4 20h16v-7H4zM4 15c2 1.5 4 1.5 5.3 0 1.4 1.5 3.4 1.5 4.7 0 1.4 1.5 3.4 1.5 6 0M12 13V9M12 6.5V5' },
  { tipo: 'sello', nombre: 'Cada sello', cuando: 'Cada vez que suma, si lo activas', ic: 'M12 3a5 5 0 0 1 3 9v2h3a2 2 0 0 1 2 2v3H4v-3a2 2 0 0 1 2-2h3v-2a5 5 0 0 1 3-9z' },
];

const IC = {
  mas: 'M12 5v14M5 12h14',
  izq: 'M15 6l-6 6 6 6',
  der: 'M9 6l6 6-6 6',
  ok: 'M5 12.5l4.5 4.5L19 7.5',
  aviso: 'M12 8v5M12 16.5v.5M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z',
  cerrar: 'M6 6l12 12M18 6 6 18',
};

export interface ExtrasAvisos {
  config: { fiel_visitas: number; fiel_dias: number; avisar_cada_sello: boolean; regalo_cumple: string | null };
  ubicaciones: { nombre: string; latitud: number; longitud: number }[];
  recientes: { creado_en: Date; nombre: string; tipo: string; mensaje: string; estado: string; motivo_omision: string | null }[];
}

export function vistaAvisos(slug: string, s: SemanaAvisos, x: ExtrasAvisos, o: { nueva?: string; aviso?: string; error?: string; abrirReglas?: boolean } = {}): string {
  const ruta = `/panel/${e(slug)}/avisos`;
  const semana = (n: number) => `${ruta}${n === 0 ? '' : `?semana=${n}`}`;
  const todas = s.dias.flatMap((d) => d.ofertas);
  const pasadas = todas.filter((of) => of.fecha < s.hoy && of.llegaron > 0);
  const mejor = [...pasadas].sort((a, b) => b.volvieron - a.volvieron)[0];
  const cuando = s.desplazamiento === 0 ? 'esta semana' : s.desplazamiento < 0 ? 'esa semana' : 'esa semana';
  const titular = todas.length === 0
    ? (s.desplazamiento < 0 ? 'No hubo ofertas esa semana.' : `Todavía no tienes ofertas ${cuando}. Agrega una y suena a la hora en que suele venir cada cliente.`)
    : `Tienes <em>${plural(todas.length, 'oferta', 'ofertas')}</em> ${cuando}.${mejor && mejor.volvieron > 0 ? ` La del ${DIAS_LARGOS[dia(mejor.fecha).getUTCDay()]} trajo de vuelta a ${plural(mejor.volvieron, 'cliente', 'clientes')}.` : ''}`;
  const mensajes = `${o.aviso ? `<p class="ok" role="status">${icono(IC.ok, 18)}${e(o.aviso)}</p>` : ''}${o.error ? `<p class="error" role="alert">${icono(IC.aviso, 18)}${e(o.error)}</p>` : ''}`;

  const tarjetaOferta = (of: OfertaDia, pasada: boolean) => `<div class="of${of.producto ? ' prod' : ''}">
      <b>${e(of.titulo)}</b>
      <small>${of.producto ? `Les gusta ${e(of.producto)}` : PARA[of.para]}${pasada ? '' : ` · le llega a ${of.alcance}`}</small>
      ${pasada ? `<span class="res">${of.llegaron ? `Volvieron ${of.volvieron} de ${of.llegaron}` : 'No le llegó a nadie'}</span>`
        : `<form method="post" action="${ruta}/oferta/${e(of.id)}/quitar"><input type="hidden" name="semana" value="${s.desplazamiento}"><button type="submit" class="quitar" aria-label="Quitar la oferta ${e(of.titulo)}">Quitar</button></form>`}
    </div>`;
  const dias = s.dias.map((d) => {
    const pasado = d.fecha < s.hoy, hoy = d.fecha === s.hoy;
    return `<section class="dia${pasado ? ' pasado' : ''}${hoy ? ' hoy' : ''}${o.nueva === d.fecha ? ' elegido' : ''}" aria-label="${corto(d.fecha)}">
      <div class="d-cab"><b>${corto(d.fecha)}</b>${hoy ? '<small class="azul">Hoy</small>' : pasado ? '<small>Pasó</small>' : ''}</div>
      ${d.ofertas.map((of) => tarjetaOferta(of, pasado)).join('')}
      ${pasado ? (d.ofertas.length ? '' : '<small class="sin">Sin ofertas</small>') : `<a class="agregar" href="${ruta}?semana=${s.desplazamiento}&amp;nueva=${d.fecha}#nueva">${icono(IC.mas, 15)}Agregar</a>`}
    </section>`;
  }).join('');

  const nueva = o.nueva
    ? `<form class="sec caja nueva" id="nueva" method="post" action="${ruta}/oferta">
        <div class="caja-cab"><h2>Nueva oferta para el ${DIAS_LARGOS[dia(o.nueva).getUTCDay()]} ${dia(o.nueva).getUTCDate()}</h2><a class="cerrar" href="${semana(s.desplazamiento)}" aria-label="Cerrar">${icono(IC.cerrar, 18)}</a></div>
        <input type="hidden" name="fecha" value="${e(o.nueva)}"><input type="hidden" name="semana" value="${s.desplazamiento}">
        <div class="nueva-grid">
          <label>Lo que dice<input type="text" name="titulo" required maxlength="120" placeholder="Hoy tu latte tiene 20%" autocomplete="off" autofocus></label>
          <label>Producto, si es de uno<input type="text" name="producto" maxlength="80" placeholder="Latte" autocomplete="off"></label>
          <label>Para quién<select name="para"><option value="todos">Todos</option><option value="fieles">Fieles</option><option value="se_van">Los que se están yendo</option></select></label>
        </div>
        <p class="suave">Si pones un producto, le llega a quienes más lo piden. Suena a la hora en que suele venir cada uno, y se muestra al pasar cerca del local.</p>
        <div class="acc"><button type="submit">${icono(IC.mas, 17)}Programar oferta</button><a class="b2" href="${semana(s.desplazamiento)}">Cancelar</a></div>
      </form>`
    : '';

  const conteo = (t: string) => s.automaticos.find((a) => a.tipo === t)?.enviados ?? 0;
  const autos = AUTOMATICOS.filter((a) => a.tipo !== 'sello' || x.config.avisar_cada_sello);
  const totalAutos = s.automaticos.reduce((n, a) => n + a.enviados, 0);
  const franja = `<section class="sec caja"><div class="caja-cab"><h2>Lo que sale solo</h2><span class="sub">${plural(totalAutos, 'aviso', 'avisos')} de sellos y premios en 30 días</span></div>
    <div class="franja">${autos.map((a) => `<div class="mini"><span class="ico${a.tipo === 'premio' || a.tipo === 'cumpleanos' ? ' cafe' : ''}">${icono(a.ic, 16)}</span><span class="fq"><b>${a.nombre}</b><small>${a.cuando} · ${conteo(a.tipo)} en 30 días</small></span></div>`).join('')}
      <a class="mini borde" href="#reglas"><span class="fq"><b>Reglas de los avisos</b><small>Cliente fiel, cada sello, cumpleaños</small></span>${icono(IC.der, 16)}</a></div>
  </section>`;

  const reglas = `<details class="sec reglas" id="reglas"${o.abrirReglas ? ' open' : ''}><summary><h2>Reglas, ubicación y últimos avisos</h2><span class="sub">Cliente fiel: ${x.config.fiel_visitas} visitas en ${x.config.fiel_dias} días</span></summary>
    <div class="reglas-c">
      <form method="post" action="${ruta}/configuracion"><h3>Reglas</h3><div class="dos">
        <label>Cliente fiel: visitas<input type="text" inputmode="numeric" name="fiel_visitas" value="${e(x.config.fiel_visitas)}"></label>
        <label>En cuántos días<input type="text" inputmode="numeric" name="fiel_dias" value="${e(x.config.fiel_dias)}"></label>
        <label>Regalo de cumpleaños (opcional)<input type="text" name="regalo_cumple" maxlength="80" value="${e(x.config.regalo_cumple ?? '')}"></label>
        <label class="check"><input type="checkbox" name="avisar_cada_sello" value="si" ${x.config.avisar_cada_sello ? 'checked' : ''}><span>Avisar cada sello, no solo el primero, la mitad y el premio</span></label>
      </div><button type="submit">Guardar reglas</button></form>
      <div><h3>Ubicación del local</h3><p class="suave">El teléfono muestra el aviso al pasar a unos 100 metros. Copia las coordenadas desde Google Maps.</p>
        ${tabla(['Local', 'Latitud', 'Longitud'], x.ubicaciones.map((u) => [e(u.nombre), String(u.latitud), String(u.longitud)]))}
        <form method="post" action="${ruta}/ubicacion" style="margin-top:14px"><div class="dos"><label>Nombre<input type="text" name="nombre" required maxlength="80" placeholder="Local Centro"></label><label>Latitud<input type="text" name="latitud" required placeholder="-36.8270"></label><label>Longitud<input type="text" name="longitud" required placeholder="-73.0498"></label></div><button type="submit">Agregar ubicación</button></form></div>
      <div><h3>Últimos avisos</h3>${tabla(['Fecha', 'Cliente', 'Tipo', 'Mensaje', 'Estado'], x.recientes.map((a) => [fecha(a.creado_en), e(a.nombre), e(a.tipo), e(a.mensaje), e(a.motivo_omision ? `${a.estado}: ${a.motivo_omision}` : a.estado)]))}</div>
    </div>
  </details>`;

  const primero = s.dias[0]!.fecha, ultimo = s.dias[6]!.fecha;
  const nuevaHref = `${ruta}?semana=${s.desplazamiento}&amp;nueva=${s.desplazamiento <= 0 ? s.hoy : primero}#nueva`;
  return `<style>${CSS_AVISOS}</style>
<div class="avisos-c">
  <section class="banda"><div><span class="lab">Avisos · ${rango(primero, ultimo)}</span><h1>${titular}</h1><p>Cada cliente recibe máximo 2 ofertas por semana, a la hora en que suele venir.</p></div>
    <div class="der"><nav class="nav-sem" aria-label="Cambiar de semana">${s.desplazamiento > -SEMANAS_ATRAS ? `<a href="${semana(s.desplazamiento - 1)}" aria-label="Semana anterior">${icono(IC.izq, 18)}</a>` : ''}${s.desplazamiento !== 0 ? `<a href="${semana(0)}" class="hoy-a">Hoy</a>` : ''}${s.desplazamiento < SEMANAS_ADELANTE ? `<a href="${semana(s.desplazamiento + 1)}" aria-label="Semana siguiente">${icono(IC.der, 18)}</a>` : ''}</nav>
      ${s.desplazamiento >= 0 ? `<a class="blanco" href="${nuevaHref}">${icono(IC.mas, 17)}Nueva oferta</a>` : ''}</div></section>
  ${mensajes}
  ${nueva}
  <div class="semana-scroll"><div class="semana">${dias}</div></div>
  ${franja}
  ${reglas}
</div>`;
}

const CSS_AVISOS = `
.clasico:has(.avisos-c){max-width:1240px}
.avisos-c{display:flex;flex-direction:column;gap:18px;color:#0B1533}
.avisos-c .ok,.avisos-c .error{margin:0}
.avisos-c .banda{position:relative;overflow:hidden;border-radius:22px;padding:22px 26px;color:#fff;background:radial-gradient(120% 160% at 100% 0%,#2F6BFF 0%,#1534A8 40%,#0A1A4F 75%);box-shadow:0 16px 40px rgba(10,26,79,.3);display:flex;align-items:center;justify-content:space-between;gap:24px}
.avisos-c .banda::after{content:"";position:absolute;inset:0;background:radial-gradient(circle at 18px 18px,rgba(255,255,255,.07) 1.2px,transparent 1.6px) 0 0/22px 22px;pointer-events:none}
.avisos-c .banda>*{position:relative;z-index:1;min-width:0}
.avisos-c .lab{font:700 11px Manrope,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#A9C2FF}
.clasico .avisos-c .banda h1{margin:6px 0 0;font:800 28px/1.15 Gabarito,Manrope,sans-serif;color:#fff}.avisos-c .banda h1 em{font-style:normal;color:#A9C2FF}
.clasico .avisos-c .banda p{margin:6px 0 0;color:#D6E2FF;font-size:14px}
.avisos-c .der{display:flex;align-items:center;gap:10px;flex:none}
.avisos-c .nav-sem{display:inline-flex;gap:6px}
.clasico .avisos-c .nav-sem a{min-width:44px;height:44px;padding:0 12px;border-radius:12px;border:1.5px solid rgba(255,255,255,.3);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13.5px;text-decoration:none}
.clasico .avisos-c .nav-sem a:hover{border-color:#fff}
.clasico .avisos-c .blanco{height:44px;padding:0 18px;border-radius:12px;background:#fff;color:#0B1533;font-weight:800;font-size:14px;display:inline-flex;align-items:center;gap:8px;text-decoration:none;white-space:nowrap}
.avisos-c .sec{background:#fff;border-radius:18px;box-shadow:0 1px 0 rgba(11,21,51,.04),0 10px 30px rgba(11,21,51,.06)}
.avisos-c .caja{padding:20px 22px;display:flex;flex-direction:column;gap:14px;min-width:0;margin:0}
.avisos-c .caja-cab{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap}
.clasico .avisos-c h2{margin:0;font:800 17px/1.2 Gabarito,Manrope,sans-serif}
.clasico .avisos-c h3{margin:0 0 10px;font:800 15px Gabarito,Manrope,sans-serif}
.avisos-c .sub{font-size:13px;color:#5D6A8A}
.avisos-c .semana-scroll{overflow-x:auto;margin:0 -4px;padding:0 4px 6px}
.avisos-c .semana{display:grid;grid-template-columns:repeat(7,minmax(130px,1fr));gap:10px}
.avisos-c .dia{background:#fff;border-radius:16px;padding:12px;display:flex;flex-direction:column;gap:10px;min-height:300px;box-shadow:0 1px 0 rgba(11,21,51,.04),0 10px 30px rgba(11,21,51,.06)}
.avisos-c .dia.hoy{box-shadow:inset 0 0 0 2px #2F6BFF,0 10px 30px rgba(47,107,255,.12)}
.avisos-c .dia.elegido{box-shadow:inset 0 0 0 2px #0B1533;background:#F7F9FD}
.avisos-c .dia.pasado{background:#F8FAFD;box-shadow:inset 0 0 0 1px #E3E8F3}
.avisos-c .d-cab{display:flex;align-items:baseline;justify-content:space-between}.avisos-c .d-cab b{font:800 16px Gabarito,Manrope,sans-serif}.avisos-c .d-cab small{font-size:12px;color:#5D6A8A;font-weight:700}.avisos-c .d-cab .azul{color:#1F4FD8}
.avisos-c .of{border-radius:12px;padding:10px;background:#EAF0FF;display:flex;flex-direction:column;gap:4px}
.avisos-c .of b{font-size:12.5px;line-height:1.35;overflow-wrap:anywhere}.avisos-c .of small{font-size:11px;color:#3B4B79;font-weight:700}
.avisos-c .of.prod{background:#F4E7D3}.avisos-c .of.prod small{color:#5A3A22}
.avisos-c .of .res{font-size:11px;font-weight:800;color:#1F6B45;border-top:1px solid rgba(11,21,51,.08);padding-top:5px;margin-top:2px}
.avisos-c .of form{margin:2px 0 0}
.clasico .avisos-c .of .quitar{height:28px;padding:0 10px;border-radius:8px;background:rgba(255,255,255,.7);color:#4B5878;border:0;box-shadow:none;font-size:11.5px;font-weight:700}
.clasico .avisos-c .of .quitar:hover{color:#C0264B}
.avisos-c .sin{font-size:12px;color:#7A88A8}
.clasico .avisos-c .agregar{margin-top:auto;height:40px;border-radius:11px;border:1.5px dashed #C3CBDC;color:#4B5878;font-weight:700;font-size:12.5px;display:flex;align-items:center;justify-content:center;gap:6px;text-decoration:none}
.clasico .avisos-c .agregar:hover{border-color:#2F6BFF;color:#1F4FD8}
.avisos-c .franja{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}
.avisos-c .mini{display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:14px;border:1px solid #E3E8F3;color:inherit;text-decoration:none}
.clasico .avisos-c a.mini{font-weight:400}.avisos-c .mini.borde{border-style:dashed}
.avisos-c .ico{width:34px;height:34px;border-radius:10px;background:#EAF0FF;color:#2F6BFF;display:flex;align-items:center;justify-content:center;flex:none}.avisos-c .ico.cafe{background:#F4E7D3;color:#4A2C1D}
.avisos-c .fq{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}.avisos-c .fq b{font-size:13.5px}.avisos-c .fq small{font-size:12px;color:#5D6A8A}
.avisos-c .nueva .nueva-grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1fr);gap:4px 16px}
.avisos-c .nueva p{margin:0}
.avisos-c .acc{display:flex;gap:10px;flex-wrap:wrap}
.clasico .avisos-c .b2{display:inline-flex;align-items:center;height:42px;padding:0 16px;border-radius:12px;border:1.5px solid #D6DDEB;background:#fff;color:#24304F;font-weight:700;font-size:14px;text-decoration:none}
.clasico .avisos-c .cerrar{width:40px;height:40px;border-radius:11px;border:1.5px solid #E3E8F3;display:flex;align-items:center;justify-content:center;color:#4B5878}
.avisos-c .reglas{padding:0;margin:0}
.avisos-c .reglas summary{cursor:pointer;list-style:none;display:flex;align-items:baseline;justify-content:space-between;gap:12px;padding:18px 22px;flex-wrap:wrap}
.avisos-c .reglas summary::-webkit-details-marker{display:none}
.avisos-c .reglas summary h2::after{content:" +";color:#7A88A8}.avisos-c .reglas[open] summary h2::after{content:" −"}
.avisos-c .reglas-c{display:flex;flex-direction:column;gap:26px;padding:0 22px 22px}
@media (max-width:900px){
  .avisos-c .banda{flex-direction:column;align-items:stretch}
  .avisos-c .der{justify-content:space-between}
  .avisos-c .nueva .nueva-grid{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:620px){
  /* En el teléfono la semana va hacia abajo, un día bajo el otro. */
  .avisos-c .semana{grid-template-columns:minmax(0,1fr)}
  .avisos-c .dia{min-height:0}
  .avisos-c .dia.pasado{flex-direction:row;flex-wrap:wrap;align-items:baseline;gap:8px 12px}
  .avisos-c .dia.pasado .d-cab{gap:10px}
  .clasico .avisos-c .agregar{margin-top:4px}
  .clasico .avisos-c .banda h1{font-size:22px}
  .avisos-c .banda{padding:20px}
}
`;
