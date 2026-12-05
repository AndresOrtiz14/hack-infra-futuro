// La pantalla Ajustes, forma A elegida el 18-11: un índice al costado y, a la derecha, Tu local,
// los programas de sellos (con sus reglas a la vista, interruptor y Editar), las conexiones y tus datos.
import { pool } from './db.js';
import { icono } from './marca/panel.js';
import { e, pesos } from './vistas.js';

export interface ProgramaAjustes {
  id: string; nombre: string; premio: string; meta: number; modo: 'por_compra' | 'por_unidad';
  categoria: string | null; canal: string | null; monto_minimo: number; sellos_iniciales: number;
  vigencia_sellos_dias: number; vigencia_premio_dias: number; activo: boolean;
  juntando: number; entregados: number;
}
export interface ConexionAjustes { id: string; nombre: string; tipo: string; prefijo: string | null; activa: boolean; ventas_mes: number; ultima: Date | null }
export interface DatosAjustes { programas: ProgramaAjustes[]; conexiones: ConexionAjustes[]; clientes: number; compras: number }

export async function datosAjustes(negocioId: string): Promise<DatosAjustes> {
  const [programas, conexiones, cuentas] = await Promise.all([
    pool.query(
      `SELECT p.*,
         (SELECT COUNT(*) FROM (SELECT cliente_id FROM movimientos_sellos m WHERE m.programa_id = p.id GROUP BY cliente_id HAVING SUM(delta) > 0) x)::int AS juntando,
         (SELECT COUNT(*) FROM premios r WHERE r.programa_id = p.id AND r.estado IN ('disponible','canjeado','vencido'))::int AS entregados
       FROM programas p WHERE p.negocio_id = $1 ORDER BY p.activo DESC, p.creado_en`, [negocioId]).then((r) => r.rows),
    pool.query(
      `SELECT c.id, c.nombre, c.tipo, c.prefijo, c.activa,
         (SELECT COUNT(*) FROM compras v WHERE v.conexion_id = c.id AND v.creado_en > now() - interval '30 days')::int AS ventas_mes,
         (SELECT MAX(v.creado_en) FROM compras v WHERE v.conexion_id = c.id) AS ultima
       FROM conexiones c WHERE c.negocio_id = $1 ORDER BY c.activa DESC, c.creado_en`, [negocioId]).then((r) => r.rows),
    pool.query(
      `SELECT (SELECT COUNT(*) FROM clientes WHERE negocio_id = $1 AND acepto_datos_en IS NOT NULL)::int AS clientes,
              (SELECT COUNT(*) FROM compras WHERE negocio_id = $1)::int AS compras`, [negocioId]).then((r) => r.rows[0]),
  ]);
  return { programas, conexiones, clientes: cuentas.clientes, compras: cuentas.compras };
}

const IC = {
  local: 'M4 10l1.5-5h13L20 10M4 10h16v10H4zM10 20v-4h4v4',
  sello: 'M12 3a5 5 0 0 1 3 9v2h3a2 2 0 0 1 2 2v3H4v-3a2 2 0 0 1 2-2h3v-2a5 5 0 0 1 3-9z',
  enchufe: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
  bajar: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  mas: 'M12 5v14M5 12h14',
  lapiz: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  llave: 'M14 10a4 4 0 1 0-3.5 4L12 15.5V18h2.5v2H17v-2.5l-3.5-3.5A4 4 0 0 0 14 10zM9 10h.01',
  ok: 'M5 12.5l4.5 4.5L19 7.5',
  aviso: 'M12 8v5M12 16.5v.5M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z',
  copiar: 'M9 9h10v10H9zM5 15V5h10',
  cerrar: 'M6 6l12 12M18 6 6 18',
};
const SISTEMA: Record<string, string> = { generica: 'API genérica', fudo: 'Fudo', toteat: 'Toteat', higestio: 'HiGestio', restaurant: 'HiGestio Restaurant' };
const plural = (n: number, uno: string, varios: string) => `${n.toLocaleString('es-CL')} ${n === 1 ? uno : varios}`;
const hace = (d: Date, ahora: Date) => {
  const min = Math.max(0, Math.round((ahora.getTime() - new Date(d).getTime()) / 60000));
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${plural(Math.round(h / 24), 'día', 'días')}`;
};

export interface OpcionesAjustes { ok?: string; error?: string; llave?: string; editar?: string; nuevo?: boolean; ahora?: Date }

export function vistaAjustes(n: { slug: string; nombre: string }, d: DatosAjustes, o: OpcionesAjustes = {}): string {
  const ruta = `/panel/${e(n.slug)}/ajustes`;
  const ahora = o.ahora ?? new Date();

  // El formulario de un programa, para crearlo o editarlo. Los campos y límites son los mismos del esquema.
  const formPrograma = (p?: ProgramaAjustes) => {
    const v = (k: keyof ProgramaAjustes, def: string | number) => e(p ? (p[k] ?? '') : def);
    return `<form class="prog-form" method="post" action="${ruta}/${p ? `programa/${e(p.id)}` : 'programa'}">
      <div class="pf-cab"><h3>${p ? `Editar ${e(p.nombre)}` : 'Nuevo programa'}</h3><a class="ic-b" href="${ruta}#programas" aria-label="Cerrar">${icono(IC.cerrar, 16)}</a></div>
      <div class="pf-grid">
        <label>Nombre<input type="text" name="nombre" required maxlength="40" placeholder="Cafés" value="${v('nombre', '')}"></label>
        <label>Premio<input type="text" name="premio" required maxlength="80" placeholder="Un café gratis" value="${v('premio', '')}"></label>
        <label>Sellos para el premio<input type="text" inputmode="numeric" name="meta" required value="${v('meta', 10)}"></label>
        <label>Suma un sello por<select name="modo"><option value="por_compra"${p?.modo !== 'por_unidad' ? ' selected' : ''}>Cada compra</option><option value="por_unidad"${p?.modo === 'por_unidad' ? ' selected' : ''}>Cada unidad</option></select></label>
        <label>Solo esta categoría (opcional)<input type="text" name="categoria" maxlength="60" placeholder="Todas" value="${v('categoria', '')}"></label>
        <label>Solo este canal (opcional)<input type="text" name="canal" maxlength="60" placeholder="Todos" value="${v('canal', '')}"></label>
        <label>Monto mínimo<input type="text" inputmode="numeric" name="monto_minimo" value="${v('monto_minimo', 0)}"></label>
        <label>Sellos de regalo al inscribirse<input type="text" inputmode="numeric" name="sellos_iniciales" value="${v('sellos_iniciales', 0)}"></label>
        <label>Días que duran los sellos<input type="text" inputmode="numeric" name="vigencia_sellos_dias" value="${v('vigencia_sellos_dias', 180)}"></label>
        <label>Días para cobrar el premio<input type="text" inputmode="numeric" name="vigencia_premio_dias" value="${v('vigencia_premio_dias', 30)}"></label>
      </div>
      ${p ? '<p class="sub">Los cambios valen desde la próxima compra. Los sellos y premios que ya tienen tus clientes no se tocan.</p>' : ''}
      <div class="acc"><button type="submit">${p ? 'Guardar cambios' : `${icono(IC.mas, 16)}Agregar programa`}</button><a class="b2" href="${ruta}#programas">Cancelar</a></div>
    </form>`;
  };

  const tarjetaPrograma = (p: ProgramaAjustes) => o.editar === p.id ? `<div class="prog editando">${formPrograma(p)}</div>` : `<div class="prog${p.activo ? '' : ' pausa'}" id="programa-${e(p.id)}">
    <div class="prog-cab"><span class="ico cafe">${icono(IC.sello, 18)}</span>
      <span class="fq"><b>${e(p.nombre)}</b><small>${p.meta} sellos para ${e(p.premio.toLowerCase())} · ${plural(p.juntando, 'cliente juntando', 'clientes juntando')} · ${plural(p.entregados, 'premio entregado', 'premios entregados')}</small></span>
      <span class="chip ${p.activo ? 'verde' : 'gris'}">${p.activo ? 'Activo' : 'Pausado'}</span>
      <form method="post" action="${ruta}/programa-estado"><input type="hidden" name="id" value="${e(p.id)}"><button type="submit" role="switch" aria-checked="${p.activo}" class="sw${p.activo ? ' on' : ''}" aria-label="${p.activo ? 'Pausar' : 'Activar'} ${e(p.nombre)}"><i></i></button></form>
      <a class="b2" href="${ruta}?editar=${e(p.id)}#programas">${icono(IC.lapiz, 15)}Editar</a></div>
    <div class="reglas">
      <div><small>Suma un sello</small><b>${p.modo === 'por_compra' ? 'Cada compra' : 'Cada unidad'}</b></div>
      <div><small>Qué cuenta</small><b>${e(p.categoria ?? 'Todo')} · ${e(p.canal ?? 'Todos los canales')}</b></div>
      <div><small>Desde</small><b>${p.monto_minimo ? pesos(p.monto_minimo) : 'Cualquier monto'}</b></div>
      <div><small>Duran</small><b>Sellos ${p.vigencia_sellos_dias} días · premio ${p.vigencia_premio_dias}</b></div>
    </div>${p.sellos_iniciales ? `<p class="sub">Regala ${plural(p.sellos_iniciales, 'sello', 'sellos')} al inscribirse.</p>` : ''}
  </div>`;

  const conexion = (c: ConexionAjustes) => `<div class="fila"><span class="ico${c.activa ? '' : ' apagada'}">${icono(IC.enchufe, 18)}</span>
    <span class="fq"><b>${e(c.nombre)} · ${e(SISTEMA[c.tipo] ?? c.tipo)}</b><small><span class="mono">${e(c.prefijo || 'fid_')}…</span> · ${c.activa ? plural(c.ventas_mes, 'venta en 30 días', 'ventas en 30 días') : 'Revocada'}</small></span>
    ${c.activa ? `${c.ultima ? `<span class="vivo${ahora.getTime() - new Date(c.ultima).getTime() > 36 * 3600_000 ? ' quieta' : ''}"><i></i>Última venta ${hace(c.ultima, ahora)}</span>` : '<span class="vivo quieta"><i></i>Todavía no llegan ventas</span>'}
      <form method="post" action="${ruta}/conexion-revocar" onsubmit="return confirm('¿Revocar esta llave? El sistema que la usa deja de mandar ventas.')"><input type="hidden" name="id" value="${e(c.id)}"><button type="submit" class="b2 rosa">Revocar</button></form>`
      : '<span class="chip gris">Revocada</span>'}</div>`;

  const mensajes = `${o.ok ? `<p class="ok" role="status">${icono(IC.ok, 18)}${e(o.ok)}</p>` : ''}${o.error ? `<p class="error" role="alert">${icono(IC.aviso, 18)}${e(o.error)}</p>` : ''}
    ${o.llave ? `<div class="sec llave-nueva"><div><b>Copia esta llave ahora</b><p class="sub">No se vuelve a mostrar. Pégala en el sistema de ventas; la guía está en <a href="/docs">/docs</a>.</p></div><div class="llave-fila"><code id="llave">${e(o.llave)}</code><button type="button" class="b2" data-copiar>${icono(IC.copiar, 15)}Copiar</button></div></div>` : ''}`;

  const activos = d.programas.filter((p) => p.activo).length;
  return `<style>${CSS_AJUSTES}</style>
<div class="ajustes-a">
  <div class="cab"><h1>Ajustes</h1><p class="sub">Tu local, cómo se ganan los sellos y con qué sistema de ventas se conecta.</p></div>
  ${mensajes}
  <div class="a-grid">
    <nav class="indice" aria-label="Secciones"><a href="#local">${icono(IC.local, 18)}Tu local</a><a href="#programas">${icono(IC.sello, 18)}Programas de sellos</a><a href="#conexiones">${icono(IC.enchufe, 18)}Conexiones</a><a href="#datos">${icono(IC.bajar, 18)}Tus datos</a></nav>
    <div class="a-der">
      <section class="sec caja" id="local"><h2>Tu local</h2>
        <form class="local-f" method="post" action="${ruta}/marca"><label>Nombre del local<input type="text" name="nombre" required maxlength="80" value="${e(n.nombre)}"></label><button type="submit">Guardar</button></form>
        <p class="sub">El color, el logo y los sellos se eligen en <a href="/panel/${e(n.slug)}/tarjeta">Tu tarjeta</a>. El nombre sale en la tarjeta de tus clientes.</p></section>
      <section class="sec caja" id="programas"><div class="caja-cab"><div><h2>Programas de sellos</h2><p class="sub">${d.programas.length ? `${plural(activos, 'activo', 'activos')} de ${d.programas.length}. Si hay varios, cada compra suma en todos los que calcen.` : 'Crea el primero: es lo que tus clientes juntan en su tarjeta.'}</p></div>${o.nuevo ? '' : `<a class="b2" href="${ruta}?nuevo=1#programas">${icono(IC.mas, 15)}Nuevo programa</a>`}</div>
        ${o.nuevo ? `<div class="prog editando">${formPrograma()}</div>` : ''}
        ${d.programas.map(tarjetaPrograma).join('')}</section>
      <section class="sec caja" id="conexiones"><div class="caja-cab"><div><h2>Conexiones con sistemas de venta</h2><p class="sub">Cada sistema manda sus ventas con su propia llave. Las ventas suman sellos solas.</p></div></div>
        ${d.conexiones.length ? d.conexiones.map(conexion).join('') : '<p class="sub">Todavía no hay conexiones. Sin una, los sellos se suman a mano en la Caja.</p>'}
        <form class="nueva-llave" method="post" action="${ruta}/conexion"><label>Nombre<input type="text" name="nombre" required maxlength="60" placeholder="Caja del centro"></label><label>Sistema<select name="tipo"><option value="generica">API genérica</option><option value="fudo">Fudo</option><option value="toteat">Toteat</option></select></label><button type="submit" class="secundario">${icono(IC.llave, 15)}Crear llave</button></form></section>
      <section class="sec caja" id="datos"><h2>Tus datos</h2>
        <div class="fila"><span class="ico">${icono(IC.bajar, 18)}</span><span class="fq"><b>${plural(d.clientes, 'cliente', 'clientes')} · ${plural(d.compras, 'compra', 'compras')}</b><small>Son tuyos. Descarga una planilla con cada compra, sus productos y el cliente.</small></span><a class="b2" href="/panel/${e(n.slug)}/compras.csv">${icono(IC.bajar, 15)}Descargar compras</a></div></section>
    </div>
  </div>
</div>
<script>(function(){
  var b = document.querySelector('[data-copiar]'), c = document.getElementById('llave');
  if (b && c && navigator.clipboard) b.addEventListener('click', function(){ navigator.clipboard.writeText(c.textContent).then(function(){ b.lastChild.textContent = 'Copiada'; }); });
  // El índice marca la sección que se está mirando.
  var enlaces = [].slice.call(document.querySelectorAll('.indice a'));
  var marcar = function(){ var actual = enlaces[0]; enlaces.forEach(function(a){ var s = document.querySelector(a.getAttribute('href')); if (s && s.getBoundingClientRect().top < Math.max(160, innerHeight * 0.3)) actual = a; }); enlaces.forEach(function(a){ a.classList.toggle('si', a === actual); }); };
  // El panel puede desplazarse en el body y no en la ventana: se escucha cualquier desplazamiento.
  var fijo = null;
  var marcarFijo = function(){ var h = location.hash; var a = enlaces.find(function(x){ return x.getAttribute('href') === h; }); if (a) { enlaces.forEach(function(x){ x.classList.toggle('si', x === a); }); clearTimeout(fijo); fijo = setTimeout(function(){ fijo = null; }, 700); } };
  document.addEventListener('scroll', function(){ if (!fijo) marcar(); }, { passive: true, capture: true });
  // Cuando termina de desplazarse, se vuelve a mirar dónde quedó.
  document.addEventListener('scrollend', function(){ if (!fijo) marcar(); }, { capture: true });
  addEventListener('hashchange', marcarFijo);
  marcar(); if (location.hash) marcarFijo();
})();</script>`;
}

const CSS_AJUSTES = `
.clasico:has(.ajustes-a){max-width:1240px}
.ajustes-a{display:flex;flex-direction:column;gap:18px;color:#0B1533}
.clasico .ajustes-a .cab h1{margin:0}
.ajustes-a .sub{margin:2px 0 0;font-size:13px;color:#5D6A8A;line-height:1.45}
.ajustes-a .ok,.ajustes-a .error{margin:0}
.ajustes-a .sec{background:#fff;border-radius:18px;box-shadow:0 1px 0 rgba(11,21,51,.04),0 10px 30px rgba(11,21,51,.06)}
.ajustes-a .a-grid{display:grid;grid-template-columns:220px minmax(0,1fr);gap:22px;align-items:start}
.ajustes-a .indice{display:flex;flex-direction:column;gap:2px;position:sticky;top:20px}
.clasico .ajustes-a .indice a{display:flex;align-items:center;gap:10px;height:44px;padding:0 12px;border-radius:11px;font-weight:700;font-size:14px;color:#4B5878;text-decoration:none}
.clasico .ajustes-a .indice a.si{background:#fff;color:#0B1533;box-shadow:0 1px 0 rgba(11,21,51,.04),0 6px 18px rgba(11,21,51,.06)}
.ajustes-a .indice a.si svg{color:#2F6BFF}
.ajustes-a .a-der{display:flex;flex-direction:column;gap:18px;min-width:0}
.clasico .ajustes-a .caja{margin:0;padding:20px 22px;display:flex;flex-direction:column;gap:14px;scroll-margin-top:20px}
.ajustes-a .caja-cab{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.clasico .ajustes-a h2{margin:0;font:800 18px/1.2 Gabarito,Manrope,sans-serif}
.clasico .ajustes-a h3{margin:0;font:800 16px Gabarito,Manrope,sans-serif}
.ajustes-a form{margin:0}
.ajustes-a .local-f{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:14px;align-items:end}
.clasico .ajustes-a .local-f label{margin:0}
.clasico .ajustes-a .b2{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:40px;padding:0 14px;border-radius:11px;border:1.5px solid #D6DDEB;background:#fff;color:#24304F;font:700 13px Manrope,sans-serif;box-shadow:none;text-decoration:none;white-space:nowrap}
.clasico .ajustes-a .b2:hover{border-color:#A9B5CF}
.clasico .ajustes-a .b2.rosa{color:#C0264B}
.ajustes-a .chip{display:inline-flex;align-items:center;height:24px;padding:0 9px;border-radius:999px;font-weight:700;font-size:11.5px;white-space:nowrap}
.ajustes-a .chip.verde{background:#E3F5EC;color:#1F6B45}.ajustes-a .chip.gris{background:#EEF1F7;color:#4B5878}
.ajustes-a .ico{width:38px;height:38px;border-radius:11px;background:#EAF0FF;color:#2F6BFF;display:flex;align-items:center;justify-content:center;flex:none}
.ajustes-a .ico.cafe{background:#F4E7D3;color:#4A2C1D}.ajustes-a .ico.apagada{background:#EEF1F7;color:#7A88A8}
.ajustes-a .fq{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}.ajustes-a .fq b{font-size:14.5px}.ajustes-a .fq small{font-size:12.5px;color:#5D6A8A}
.ajustes-a .prog{border:1.5px solid #E3E8F3;border-radius:16px;padding:16px 18px;display:flex;flex-direction:column;gap:12px}
.ajustes-a .prog.pausa{background:#F8FAFD}
.ajustes-a .prog.editando{border-color:#2F6BFF;box-shadow:0 0 0 3px rgba(47,107,255,.12)}
.ajustes-a .prog-cab{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.ajustes-a .prog-cab .fq b{font:800 17px Gabarito,Manrope,sans-serif}
.clasico .ajustes-a .sw{width:44px;height:26px;border-radius:99px;border:0;background:#D6DDEB;position:relative;flex:none;padding:0;box-shadow:none}
.ajustes-a .sw i{position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(11,21,51,.25);transition:left .15s}
.clasico .ajustes-a .sw.on{background:#2F6BFF}.ajustes-a .sw.on i{left:21px}
.ajustes-a .reglas{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;background:#EEF1F7;border-radius:12px;overflow:hidden}
.ajustes-a .reglas div{background:#fff;padding:10px 12px;display:flex;flex-direction:column;gap:2px;min-width:0}
.ajustes-a .reglas small{font-size:11.5px;color:#5D6A8A;font-weight:600}.ajustes-a .reglas b{font-size:13.5px;overflow-wrap:anywhere}
.ajustes-a .prog.pausa .reglas div{background:#F8FAFD}
.ajustes-a .prog-form{display:flex;flex-direction:column;gap:12px}
.ajustes-a .pf-cab{display:flex;align-items:center;justify-content:space-between}
.ajustes-a .pf-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 16px}
.ajustes-a .acc{display:flex;gap:10px;flex-wrap:wrap}
.clasico .ajustes-a .ic-b{width:38px;height:38px;border-radius:11px;border:1.5px solid #E3E8F3;display:flex;align-items:center;justify-content:center;color:#4B5878}
.ajustes-a .fila{display:flex;align-items:center;gap:14px;padding:12px 0;border-top:1px solid #EEF1F7;flex-wrap:wrap}
.ajustes-a .caja-cab + .fila,.ajustes-a h2 + .fila{border-top:0}
.ajustes-a .mono{font-family:JetBrains Mono,ui-monospace,Menlo,monospace;font-weight:700}
.ajustes-a .vivo{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;color:#1F6B45;white-space:nowrap}.ajustes-a .vivo i{width:8px;height:8px;border-radius:50%;background:#1F9D60;box-shadow:0 0 0 4px rgba(31,157,96,.18)}
.ajustes-a .vivo.quieta{color:#4B5878}.ajustes-a .vivo.quieta i{background:#7A88A8;box-shadow:none}
.ajustes-a .nueva-llave{display:grid;grid-template-columns:minmax(0,1fr) 200px auto;gap:12px;align-items:end;border-top:1px solid #EEF1F7;padding-top:14px}
.clasico .ajustes-a .nueva-llave label{margin:0}
.ajustes-a .llave-nueva{padding:18px 22px;display:flex;flex-direction:column;gap:10px}
.ajustes-a .llave-fila{display:flex;gap:10px;align-items:center}
.clasico .ajustes-a .llave-fila code{flex:1;min-width:0}
@media (max-width:1000px){
  .ajustes-a .a-grid{grid-template-columns:minmax(0,1fr)}
  .ajustes-a .indice{position:static;flex-direction:row;overflow-x:auto;gap:6px}
  .clasico .ajustes-a .indice a{flex:none}
  .ajustes-a .reglas{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media (max-width:620px){
  .ajustes-a .caja-cab{flex-direction:column;align-items:stretch}
  .ajustes-a .prog-cab .fq{flex:1 1 calc(100% - 52px)}
  .ajustes-a .prog-cab .chip{margin-left:50px}
  .ajustes-a .fila .fq{flex:1 1 calc(100% - 52px)}
  .ajustes-a .pf-grid,.ajustes-a .nueva-llave,.ajustes-a .local-f{grid-template-columns:minmax(0,1fr)}
  .ajustes-a .llave-fila{flex-direction:column;align-items:stretch}
}
`;
