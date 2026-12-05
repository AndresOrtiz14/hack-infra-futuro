// La pantalla Equipo, forma BC1 elegida el 18-11: los grupos por rol a la izquierda (de la C)
// y la invitación con los dos roles a la vista a la derecha (de la B).
import { pool } from './db.js';
import { icono } from './marca/panel.js';
import { e } from './vistas.js';
import { tieneAcceso, type Usuario } from './usuarios.js';

export interface PersonaEquipo extends Usuario {
  /** Sellos sumados a mano por día, de hace 6 días a hoy, en la hora del local. */
  dias: number[];
  sellos: number;
  canjes: number;
  invitacion_vence: Date | null;
  invitado_por: string | null;
  invitado_en: Date | null;
}

/** El equipo del local con lo que hizo cada uno en la caja los últimos 7 días. */
export async function datosEquipo(ahora: Date = new Date()): Promise<PersonaEquipo[]> {
  const { rows } = await pool.query(
    `WITH z AS (SELECT zona_horaria AS zona FROM negocios WHERE id = negocio_activo()),
     hoy AS (SELECT ($1::timestamptz AT TIME ZONE z.zona)::date AS d, z.zona FROM z)
     SELECT u.*,
       ARRAY(SELECT COALESCE((SELECT SUM(m.delta) FROM movimientos_sellos m
                WHERE m.usuario_id = u.id AND m.motivo = 'manual' AND (m.creado_en AT TIME ZONE hoy.zona)::date = hoy.d - g), 0)::int
             FROM generate_series(6, 0, -1) g) AS dias,
       (SELECT COUNT(*) FROM premios r WHERE r.canjeado_por = u.id AND r.canjeado_en > $1::timestamptz - interval '7 days')::int AS canjes,
       l.vence_en AS invitacion_vence, l.creado_por AS invitado_por, l.creado_en AS invitado_en
     FROM usuarios u CROSS JOIN hoy
     LEFT JOIN LATERAL (SELECT vence_en, creado_por, creado_en FROM enlaces_usuario
                        WHERE usuario_id = u.id AND tipo = 'invitacion' AND usado_en IS NULL ORDER BY creado_en DESC LIMIT 1) l ON true
     WHERE u.negocio_id = negocio_activo()
     ORDER BY u.activo DESC, u.rol, u.nombre`,
    [ahora],
  );
  return rows.map((r) => ({ ...r, sellos: (r.dias as number[]).reduce((a, b) => a + b, 0) }));
}

const IC = {
  sobre: 'M4 6h16v12H4zM4 7l8 6 8-6',
  copiar: 'M9 9h10v10H9zM5 15V5h10',
  puntos: 'M5 12h.01M12 12h.01M19 12h.01',
  ok: 'M5 12.5l4.5 4.5L19 7.5',
  aviso: 'M12 8v5M12 16.5v.5M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z',
  inicio: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z',
  caja: 'M4 9h16v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM7 9V5h10v4M8 13h3M8 16h6',
  avisos: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  tarjeta: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18M7 15h4',
  equipo: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  google: 'M20 12.2c0-.6-.1-1.2-.2-1.7H12v3.3h4.5a3.9 3.9 0 0 1-1.7 2.5v2.1h2.7c1.6-1.5 2.5-3.6 2.5-6.2zM12 20.5c2.3 0 4.2-.8 5.5-2.1l-2.7-2.1c-.7.5-1.7.8-2.8.8a4.9 4.9 0 0 1-4.6-3.4H4.6v2.2A8.5 8.5 0 0 0 12 20.5zM7.4 13.7a5 5 0 0 1 0-3.4V8.1H4.6a8.5 8.5 0 0 0 0 7.8zM12 6.9c1.3 0 2.4.4 3.3 1.3l2.4-2.4A8.5 8.5 0 0 0 4.6 8.1l2.8 2.2A4.9 4.9 0 0 1 12 6.9z',
};

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const iniciales = (n: string) => n.trim().split(/\s+/).map((p) => p[0] ?? '').slice(0, 2).join('').toUpperCase();

/** "hoy, 08:02", "ayer, 19:12" o "2 de noviembre", en la hora del local. */
function cuando(d: Date | null, zona: string, ahora: Date): string {
  if (!d) return '';
  const f = (x: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(x);
  const hora = new Intl.DateTimeFormat('es-CL', { timeZone: zona, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  if (f(d) === f(ahora)) return `hoy, ${hora}`;
  if (f(d) === f(new Date(ahora.getTime() - 86_400_000))) return `ayer, ${hora}`;
  const [, m, dia] = f(d).split('-');
  return `${Number(dia)} de ${MESES[Number(m) - 1]}`;
}
/** "vence mañana", "vence en 2 días", "venció". */
function vence(d: Date | null, ahora: Date): string {
  if (!d) return '';
  const horas = (d.getTime() - ahora.getTime()) / 3_600_000;
  if (horas <= 0) return 'la invitación venció';
  if (horas < 12) return `vence en ${Math.max(1, Math.round(horas))} ${Math.round(horas) === 1 ? 'hora' : 'horas'}`;
  if (horas < 36) return 'vence mañana';
  return `vence en ${Math.round(horas / 24)} días`;
}

export interface OpcionesEquipo { ok?: string; error?: string; enlace?: string; enlacePara?: string; zona?: string; ahora?: Date }

export function vistaEquipo(slug: string, yo: Usuario, equipo: PersonaEquipo[], o: OpcionesEquipo = {}): string {
  const ruta = `/panel/${e(slug)}/equipo`;
  const zona = o.zona ?? 'America/Santiago';
  const ahora = o.ahora ?? new Date();
  const form = (accion: string, id: string, texto: string, clase = 'b2', extra = '') =>
    `<form method="post" action="${ruta}/${accion}"><input type="hidden" name="id" value="${e(id)}">${extra}<button type="submit" class="${clase}">${texto}</button></form>`;

  const activos = equipo.filter((u) => u.activo && (tieneAcceso(u) || u.externo_id));
  const pendientes = equipo.filter((u) => u.activo && !tieneAcceso(u) && !u.externo_id);
  const sinAcceso = equipo.filter((u) => !u.activo);
  const duenos = activos.filter((u) => u.rol === 'dueno');
  const cajeros = activos.filter((u) => u.rol === 'cajero');
  const duenosActivos = duenos.length;

  const av = (u: PersonaEquipo, t = 42) => `<span class="avp${!u.activo ? ' sin' : !tieneAcceso(u) && !u.externo_id ? ' pend' : u.google_sub ? ' g' : ''}" style="width:${t}px;height:${t}px">${e(iniciales(u.nombre))}</span>`;
  const estado = (u: PersonaEquipo) => u.externo_id && !tieneAcceso(u)
    ? '<span class="chip e-ok">Entra desde su sistema</span>'
    : u.google_sub ? `<span class="chip e-ok">${icono(IC.google, 13)}Activo, con Google</span>` : '<span class="chip e-ok">Activo</span>';
  const barras = (dias: number[]) => { const max = Math.max(1, ...dias); return `<span class="barras" aria-hidden="true">${dias.map((v) => `<i style="height:${Math.max(3, Math.round((v / max) * 24))}px"></i>`).join('')}</span>`; };

  // Los tres puntos: cambiar el rol y quitar el acceso. A uno mismo no se le muestra; al último dueño no se le baja el rol.
  const menu = (u: PersonaEquipo) => {
    if (u.id === yo.id) return '';
    const otroRol = u.rol === 'dueno' ? 'cajero' : 'dueno';
    const puedeCambiar = !(u.rol === 'dueno' && duenosActivos <= 1);
    return `<details class="menu"><summary class="ic-b" aria-label="Más acciones de ${e(u.nombre)}">${icono(IC.puntos, 18)}</summary><div class="menu-c">
      ${puedeCambiar ? form('rol', u.id, otroRol === 'dueno' ? 'Pasar a dueño: ve todo' : 'Pasar a cajero: solo la caja', 'item', `<input type="hidden" name="rol" value="${otroRol}">`) : ''}
      ${form('quitar', u.id, 'Quitar acceso', 'item rosa')}</div></details>`;
  };
  const fila = (u: PersonaEquipo, derecha: string) => `<div class="fila">${av(u)}<span class="fq"><b>${e(u.nombre)}${u.id === yo.id ? '<span class="tu">Tú</span>' : ''}</b><small>${e(u.correo ?? 'Sin correo')}${u.rol === 'cajero' && u.google_sub ? ' · con Google' : ''}${u.ultimo_ingreso ? ` · entró ${cuando(u.ultimo_ingreso, zona, ahora)}` : ''}</small></span>${derecha}${menu(u)}</div>`;

  // Lo del grupo de la caja cuenta solo a los cajeros.
  const totalSellos = cajeros.reduce((n, u) => n + u.sellos, 0);
  const totalCanjes = cajeros.reduce((n, u) => n + u.canjes, 0);

  const grupoDuenos = `<section class="sec grupo" aria-label="A cargo del local"><div class="grupo-cab"><div><h2>A cargo del local</h2><p class="sub">Ven todo: números, avisos, tarjeta y equipo.</p></div><span class="chip rol dueno">${duenos.length}</span></div>
    ${duenos.map((u) => fila(u, estado(u))).join('')}</section>`;
  const grupoCaja = `<section class="sec grupo" aria-label="En la caja"><div class="grupo-cab"><div><h2>En la caja</h2><p class="sub">Solo la caja.${totalSellos || totalCanjes ? ` Los últimos 7 días entre todos: ${plural(totalSellos, 'sello', 'sellos')} a mano y ${plural(totalCanjes, 'canje', 'canjes')}.` : ''}</p></div><span class="chip rol">${cajeros.length}</span></div>
    ${cajeros.length ? cajeros.map((u) => fila(u, `<span class="act">${barras(u.dias)}<small>${plural(u.sellos, 'sello', 'sellos')} · ${plural(u.canjes, 'canje', 'canjes')}</small></span>`)).join('') : '<p class="vacio">Todavía no hay nadie en la caja. Invita a quien atiende: solo verá la caja.</p>'}
    ${pendientes.map((u) => `<div class="pend-box">${av(u, 40)}<span class="fq"><b>${e(u.nombre)} todavía no entra</b><small>${u.rol === 'dueno' ? 'Como dueño · ' : ''}${u.invitado_por ? `invitado por ${e(u.invitado_por)}` : 'invitado'}${u.invitado_en ? ` ${cuando(u.invitado_en, zona, ahora)}` : ''}${u.invitacion_vence ? ` · ${vence(u.invitacion_vence, ahora)}` : ''}</small></span>
      <span class="pend-acc">${form('enlace', u.id, `${icono(IC.copiar, 15)}Copiar enlace`)}${form('reenviar', u.id, `${icono(IC.sobre, 15)}Reenviar`)}${menu(u)}</span></div>`).join('')}
  </section>`;
  const apagados = sinAcceso.length
    ? `<details class="sec apagados"><summary><span class="ap-izq">${av(sinAcceso[0]!, 36)}<span class="fq"><b>${plural(sinAcceso.length, 'persona sin acceso', 'personas sin acceso')}</b><small>${sinAcceso.slice(0, 3).map((u) => e(u.nombre)).join(', ')}${sinAcceso.length > 3 ? '…' : ''}</small></span></span><span class="b2 falso">Ver y devolver acceso</span></summary>
        <div class="ap-lista">${sinAcceso.map((u) => `<div class="fila">${av(u, 36)}<span class="fq"><b>${e(u.nombre)}</b><small>${e(u.correo ?? '')}${u.ultimo_ingreso ? ` · entró por última vez ${cuando(u.ultimo_ingreso, zona, ahora)}` : ''}</small></span>${form('devolver', u.id, 'Devolver acceso')}</div>`).join('')}</div></details>`
    : '';

  const mm = (todo: boolean) => `<span class="mini-menu" aria-hidden="true">${([['inicio', 'Inicio'], ['caja', 'Caja'], ['avisos', 'Avisos'], ['tarjeta', 'Tu tarjeta'], ['equipo', 'Equipo']] as const).map(([k, t]) => `<span class="${k === 'caja' || todo ? 'on' : 'off'}">${icono(IC[k], 12)}${t}</span>`).join('')}</span>`;
  const invitar = `<form class="sec inv" method="post" action="${ruta}/invitar"><h2>Invitar a alguien</h2>
    <label>Nombre<input type="text" name="nombre" required maxlength="80" autocomplete="off" placeholder="Javiera Castro"></label>
    <label>Correo<input type="email" name="correo" required maxlength="120" autocomplete="off" placeholder="javiera@correo.cl"></label>
    <fieldset class="roles"><legend>Qué puede hacer</legend>
      <label class="rolc"><input type="radio" name="rol" value="cajero" checked><b>Cajero</b><small>Solo la caja: inscribe, suma sellos y canjea.</small>${mm(false)}</label>
      <label class="rolc"><input type="radio" name="rol" value="dueno"><b>Dueño</b><small>Todo: ve los números, manda avisos y arma el equipo.</small>${mm(true)}</label>
    </fieldset>
    <button type="submit">${icono(IC.sobre, 17)}Mandar invitación</button>
    <p class="sub">Le llega un correo para crear su clave o entrar con Google. El enlace dura 2 días y sirve una vez.</p>
  </form>`;

  const mensajes = `${o.ok ? `<p class="ok" role="status">${icono(IC.ok, 18)}${e(o.ok)}</p>` : ''}${o.error ? `<p class="error" role="alert">${icono(IC.aviso, 18)}${e(o.error)}</p>` : ''}
    ${o.enlace ? `<div class="sec enlace"><div><b>${o.enlacePara ? `Enlace para ${e(o.enlacePara)}` : 'Enlace de la invitación'}</b><p class="sub">Mándaselo por WhatsApp o como quieras. Dura 2 días y sirve una vez; el enlace anterior ya no sirve.</p></div>
      <div class="enlace-fila"><code data-enlace>${e(o.enlace)}</code><button type="button" class="b2" data-copiar>${icono(IC.copiar, 15)}Copiar</button></div></div>` : ''}`;

  return `<style>${CSS_EQUIPO}</style>
<div class="equipo-bc">
  <div class="cab"><h1>Equipo</h1><p class="sub">Quién entra al panel de tu local y qué puede ver cada uno.</p></div>
  ${mensajes}
  <div class="bc-grid"><div class="bc-izq">${grupoDuenos}${grupoCaja}${apagados}</div>${invitar}</div>
</div>
<script>(function(){
  var b = document.querySelector('[data-copiar]'), c = document.querySelector('[data-enlace]');
  if (b && c && navigator.clipboard) b.addEventListener('click', function(){ navigator.clipboard.writeText(c.textContent).then(function(){ b.lastChild.textContent = 'Copiado'; }); });
  // Un solo menú abierto a la vez, y se cierra al tocar afuera.
  document.addEventListener('click', function(ev){ document.querySelectorAll('.equipo-bc details.menu[open]').forEach(function(d){ if (!d.contains(ev.target)) d.open = false; }); });
})();</script>`;
}

const CSS_EQUIPO = `
.clasico:has(.equipo-bc){max-width:1240px}
.equipo-bc{display:flex;flex-direction:column;gap:18px;color:#0B1533}
.clasico .equipo-bc .cab h1{margin:0}
.equipo-bc .sub{margin:2px 0 0;font-size:13px;color:#5D6A8A;line-height:1.45}
.equipo-bc .ok,.equipo-bc .error{margin:0}
.equipo-bc .sec{background:#fff;border-radius:18px;box-shadow:0 1px 0 rgba(11,21,51,.04),0 10px 30px rgba(11,21,51,.06)}
.equipo-bc .bc-grid{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:22px;align-items:start}
.equipo-bc .bc-izq{display:flex;flex-direction:column;gap:18px;min-width:0}
.equipo-bc .grupo{padding:20px 22px;display:flex;flex-direction:column;gap:4px}
.equipo-bc .grupo-cab{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:6px}
.clasico .equipo-bc h2{margin:0;font:800 18px/1.2 Gabarito,Manrope,sans-serif}
.equipo-bc .chip{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;border-radius:999px;font-weight:700;font-size:11.5px;white-space:nowrap}
.equipo-bc .chip.e-ok{background:#E3F5EC;color:#1F6B45}
.equipo-bc .chip.rol{background:#EAF0FF;color:#1F3FBF;min-width:24px;justify-content:center}.equipo-bc .chip.rol.dueno{background:#0B1533;color:#fff}
.equipo-bc .fila{display:flex;align-items:center;gap:14px;padding:12px 0;border-top:1px solid #EEF1F7;min-height:66px}
.equipo-bc .grupo-cab + .fila{border-top:0}
.equipo-bc .avp{border-radius:50%;background:#EAF0FF;color:#1F3FBF;display:flex;align-items:center;justify-content:center;font:800 14px Gabarito,Manrope,sans-serif;flex:none}
.equipo-bc .avp.g{background:#E3F5EC;color:#1F6B45}.equipo-bc .avp.pend{background:#fff;color:#8A4300;box-shadow:inset 0 0 0 2px #F2C98A}.equipo-bc .avp.sin{background:#EEF1F7;color:#7A88A8}
.equipo-bc .fq{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.equipo-bc .fq b{font-size:14.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.equipo-bc .fq small{font-size:12.5px;color:#5D6A8A;overflow:hidden;text-overflow:ellipsis}
.equipo-bc .tu{font-size:11.5px;font-weight:700;color:#5D6A8A;background:#EEF1F7;border-radius:99px;padding:2px 8px;margin-left:6px}
.equipo-bc .act{display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex:none}
.equipo-bc .act small{font-size:11.5px;color:#5D6A8A;font-weight:700;white-space:nowrap}
.equipo-bc .barras{display:inline-flex;align-items:flex-end;gap:3px;height:24px}.equipo-bc .barras i{display:block;width:7px;border-radius:3px;background:linear-gradient(180deg,#2F6BFF,#0A1A4F)}
.equipo-bc .vacio{margin:4px 0 8px;font-size:13.5px;color:#5D6A8A}
.equipo-bc .pend-box{border-radius:16px;background:#FFF8EE;border:1px solid #F5DDB5;padding:14px 16px;display:flex;align-items:center;gap:14px;margin-top:8px;flex-wrap:wrap}
.equipo-bc .pend-box .fq small{white-space:normal}
.equipo-bc .pend-acc{display:flex;gap:6px;align-items:center}
.equipo-bc form{margin:0}
.clasico .equipo-bc .b2,.equipo-bc .b2.falso{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:40px;padding:0 13px;border-radius:11px;border:1.5px solid #D6DDEB;background:#fff;color:#24304F;font:700 13px Manrope,sans-serif;box-shadow:none;white-space:nowrap}
.clasico .equipo-bc .b2:hover{border-color:#A9B5CF}
.equipo-bc .menu{position:relative;flex:none}
.equipo-bc .menu summary{list-style:none;cursor:pointer}.equipo-bc .menu summary::-webkit-details-marker{display:none}
.equipo-bc .ic-b{width:40px;height:40px;border-radius:11px;border:1.5px solid #E3E8F3;background:#fff;color:#4B5878;display:flex;align-items:center;justify-content:center}
.equipo-bc .menu[open] .ic-b{border-color:#2F6BFF;color:#1F4FD8}
.equipo-bc .menu-c{position:absolute;right:0;top:46px;z-index:5;min-width:230px;background:#fff;border-radius:14px;padding:6px;box-shadow:0 16px 40px rgba(11,21,51,.18),0 0 0 1px #E3E8F3;display:flex;flex-direction:column;gap:2px}
.clasico .equipo-bc .menu-c .item{width:100%;height:42px;justify-content:flex-start;padding:0 12px;border-radius:10px;background:transparent;color:#24304F;box-shadow:none;font:600 13.5px Manrope,sans-serif}
.clasico .equipo-bc .menu-c .item:hover{background:#F3F6FC}.clasico .equipo-bc .menu-c .item.rosa{color:#C0264B}
.equipo-bc .apagados{padding:0;background:#F8FAFD;box-shadow:inset 0 0 0 1px #E3E8F3}
.equipo-bc .apagados summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 22px}
.equipo-bc .apagados summary::-webkit-details-marker{display:none}
.equipo-bc .ap-izq{display:flex;align-items:center;gap:12px;min-width:0}
.equipo-bc .apagados[open] .falso{display:none}
.equipo-bc .ap-lista{padding:0 22px 10px}
.equipo-bc .inv{padding:22px;display:flex;flex-direction:column;gap:14px;position:sticky;top:20px}
.clasico .equipo-bc .inv h2{font-size:20px}
.clasico .equipo-bc .inv label{margin:0}
.equipo-bc .inv p{margin:0}
.equipo-bc .roles{border:0;padding:0;margin:0;display:grid;grid-template-columns:1fr 1fr;gap:10px}
.equipo-bc .roles legend{font:700 11px Manrope,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#5D6A8A;padding:0;margin-bottom:8px}
.clasico .equipo-bc .rolc{position:relative;border-radius:16px;border:1.5px solid #D6DDEB;padding:14px;display:flex;flex-direction:column;gap:8px;background:#fff;cursor:pointer;margin:0;font:inherit;letter-spacing:0;text-transform:none;color:#0B1533}
.equipo-bc .rolc input{position:absolute;opacity:0;pointer-events:none}
.equipo-bc .rolc:has(input:checked){border-color:#2F6BFF;background:#F2F6FF;box-shadow:0 0 0 3px rgba(47,107,255,.15)}
.equipo-bc .rolc:has(input:focus-visible){outline:2px solid #2F6BFF;outline-offset:2px}
.equipo-bc .rolc b{font:800 16px Gabarito,Manrope,sans-serif}.equipo-bc .rolc small{font-size:12px;color:#4B5878;line-height:1.4}
.equipo-bc .mini-menu{display:flex;flex-direction:column;gap:3px;padding:8px;border-radius:10px;background:#fff;border:1px solid #E3E8F3}
.equipo-bc .mini-menu span{display:flex;align-items:center;gap:6px;height:22px;padding:0 6px;border-radius:6px;font-size:11px;font-weight:700;color:#4B5878}
.equipo-bc .mini-menu span.on{background:#EAF0FF;color:#0B1533}.equipo-bc .mini-menu span.off{color:#B4BDD0;text-decoration:line-through}
.equipo-bc .enlace{padding:18px 22px;display:flex;flex-direction:column;gap:10px}
.equipo-bc .enlace-fila{display:flex;gap:10px;align-items:center}
.clasico .equipo-bc .enlace code{flex:1;min-width:0}
@media (max-width:1000px){
  .equipo-bc .bc-grid{grid-template-columns:minmax(0,1fr)}
  .equipo-bc .inv{position:static}
}
@media (max-width:620px){
  .equipo-bc .fila{flex-wrap:wrap;row-gap:8px}
  .equipo-bc .fila .fq{flex:1 1 0}
  .equipo-bc .fila .menu{order:2}
  .equipo-bc .fila .act,.equipo-bc .fila .chip.e-ok{order:3;margin-left:56px}
  .equipo-bc .fila .act{flex-basis:calc(100% - 56px);flex-direction:row;align-items:center;justify-content:flex-start;gap:10px}
  .equipo-bc .fq b,.equipo-bc .fq small{white-space:normal}
  .equipo-bc .pend-acc{width:100%;justify-content:flex-start;flex-wrap:wrap}
  .equipo-bc .roles{grid-template-columns:minmax(0,1fr)}
  .equipo-bc .enlace-fila{flex-direction:column;align-items:stretch}
}
`;
