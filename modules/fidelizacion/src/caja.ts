// La Caja del panel, forma B elegida el 18-11: el teclado del mostrador.
// A la izquierda un teclado grande que escribe el ID, el número o la clave del premio (también sirve el teclado
// del computador y el lector de códigos, que escribe como teclado). A la derecha la clienta y dos botones grandes.
import { pool } from './db.js';
import { ICONOS } from './marca/diseno.js';
import { icono } from './marca/panel.js';
import { e, fecha, pesos } from './vistas.js';
import type { Tarjeta } from './wallet/tarjeta.js';
import { MAX_SELLOS_A_MANO } from './motor.js';

const IC = {
  nuevo: 'M15 19a6 6 0 0 0-12 0M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M16 11h6',
  borrar: 'M20 6H9l-6 6 6 6h11a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1zM12 10l4 4M16 10l-4 4',
  camara: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  ok: 'M5 12.5l4.5 4.5L19 7.5',
  enlace: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  cerrar: 'M6 6l12 12M18 6 6 18',
  aviso: 'M12 8v5M12 16.5v.5M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z',
};

export interface MovimientoHoy { hora: string; quien: string; que: string; tipo: 'sello' | 'premio' | 'nuevo'; por: string | null }

/** Lo que pasó hoy en el local, en su hora: sellos, canjes e inscripciones, lo último primero. */
export async function hoyEnElLocal(limite = 8): Promise<{ lista: MovimientoHoy[]; sellos: number; premios: number; inscritos: number }> {
  const desde = `(date_trunc('day', now() AT TIME ZONE (SELECT zona_horaria FROM negocios WHERE id = negocio_activo())) AT TIME ZONE (SELECT zona_horaria FROM negocios WHERE id = negocio_activo()))`;
  const zona = `(SELECT zona_horaria FROM negocios WHERE id = negocio_activo())`;
  const { rows } = await pool.query(
    `SELECT * FROM (
       SELECT m.creado_en AS en, c.nombre AS quien, m.delta AS n, 'sello' AS tipo, u.nombre AS por
       FROM movimientos_sellos m JOIN clientes c ON c.id = m.cliente_id LEFT JOIN usuarios u ON u.id = m.usuario_id
       WHERE m.motivo IN ('compra', 'manual') AND m.creado_en >= ${desde}
       UNION ALL
       SELECT r.canjeado_en, c.nombre, 0, 'premio', u.nombre FROM premios r JOIN clientes c ON c.id = r.cliente_id LEFT JOIN usuarios u ON u.id = r.canjeado_por
       WHERE r.estado = 'canjeado' AND r.canjeado_en >= ${desde}
       UNION ALL
       SELECT c.creado_en, c.nombre, 0, 'nuevo', NULL FROM clientes c WHERE c.creado_en >= ${desde}
     ) x ORDER BY en DESC`,
  );
  const hora = async (d: Date) => (await pool.query(`SELECT to_char($1::timestamptz AT TIME ZONE ${zona}, 'HH24:MI') AS h`, [d])).rows[0].h as string;
  const lista: MovimientoHoy[] = [];
  for (const r of rows.slice(0, limite)) {
    lista.push({
      hora: await hora(r.en), quien: r.quien, tipo: r.tipo, por: r.por,
      que: r.tipo === 'sello' ? `+${r.n} ${r.n === 1 ? 'sello' : 'sellos'}` : r.tipo === 'premio' ? 'Canjeó su premio' : 'Se inscribió',
    });
  }
  return {
    lista,
    sellos: rows.filter((r) => r.tipo === 'sello').reduce((s, r) => s + Number(r.n), 0),
    premios: rows.filter((r) => r.tipo === 'premio').length,
    inscritos: rows.filter((r) => r.tipo === 'nuevo').length,
  };
}

export interface DatosCaja {
  slug: string;
  codigo: string;
  modo: 'buscar' | 'clave';
  inscribir: boolean;
  tarjeta: Tarjeta | null;
  visitas: number;
  ventasSinCliente: { id: string; externo_id: string; fecha: Date; total: number; local: string }[];
  hoy: Awaited<ReturnType<typeof hoyEnElLocal>>;
  aviso?: string;
  error?: string;
}

const iniciales = (n: string) => n.trim().split(/\s+/).map((p) => p[0] ?? '').slice(0, 2).join('').toUpperCase();
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

function sellos(llenos: number, meta: number, color: string, icono: keyof typeof ICONOS): string {
  // Sobre 12 sellos se dibuja como barra, igual que en la tarjeta, para que siempre quepa.
  if (meta > 12) return `<span class="barra-sellos" role="img" aria-label="${llenos} de ${meta} sellos"><i style="width:${Math.min(100, (llenos / meta) * 100)}%;background:${e(color)}"></i></span>`;
  return `<span class="sellos" role="img" aria-label="${llenos} de ${meta} sellos">${Array.from({ length: meta }, (_, i) => i < llenos
    ? `<i class="si" style="background:${e(color)}"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONOS[icono][1]}" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></i>`
    : '<i></i>').join('')}</span>`;
}

export function vistaCaja(d: DatosCaja): string {
  const s = e(d.slug);
  const ruta = `/panel/${s}/caja`;
  const t = d.tarjeta;
  const premio = t?.premios[0];
  const modo = premio && d.modo === 'clave' ? 'clave' : 'buscar';

  const mensajes = `${d.aviso ? `<p class="ok" role="status">${icono(IC.ok, 18)}${e(d.aviso)}</p>` : ''}${d.error ? `<p class="error" role="alert">${icono(IC.aviso, 18)}${e(d.error)}</p>` : ''}`;

  // El teclado: escribe en el campo del modo activo. Sin JavaScript, el campo se escribe a mano igual.
  const teclas = `<div class="teclas" aria-hidden="true">${['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => `<button type="button" tabindex="-1" data-tecla="${n}">${n}</button>`).join('')}
    <button type="button" tabindex="-1" class="f" data-tecla="borrar" aria-label="Borrar">${icono(IC.borrar, 24)}</button><button type="button" tabindex="-1" data-tecla="0">0</button>
    <button type="submit" tabindex="-1" class="f ir" form="${modo === 'clave' ? 'f-clave' : 'f-buscar'}">${modo === 'clave' ? 'Canjear' : 'Buscar'}</button></div>`;
  const pestanas = premio
    ? `<nav class="modo" aria-label="Qué escribes"><a href="${ruta}?codigo=${e(t!.codigo)}"${modo === 'buscar' ? ' aria-current="page"' : ''}>ID o número</a><a href="${ruta}?codigo=${e(t!.codigo)}&amp;modo=clave"${modo === 'clave' ? ' aria-current="page"' : ''}>Clave del premio</a></nav>`
    : '';
  const pantalla = modo === 'clave'
    ? `<form id="f-clave" class="pantalla" method="post" action="${ruta}/canjear"><input type="hidden" name="codigo" value="${e(t!.codigo)}"><input type="hidden" name="premio" value="${e(premio!.id)}">
        <label><span class="lab">Clave de su tarjeta · ${e(premio!.premio)}</span><input name="clave" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" required autofocus placeholder="····" data-pantalla></label></form>`
    : `<form id="f-buscar" class="pantalla" method="get" action="${ruta}">
        <label><span class="lab">ID de la tarjeta o número</span><input name="codigo" inputmode="numeric" maxlength="16" autocomplete="off" ${t ? '' : 'autofocus'} placeholder="482913" value="${e(t ? '' : d.codigo)}" data-pantalla></label></form>`;
  const teclado = `<section class="sec tecl" aria-label="Teclado">${pestanas}${pantalla}${teclas}
    <button type="button" class="b2 camara" data-camara hidden>${icono(IC.camara, 20)}Leer la tarjeta con la cámara</button>
    <dialog class="visor" data-visor aria-label="Leer la tarjeta"><video playsinline muted></video><p>Apunta al código de la tarjeta.</p><button type="button" class="b2" data-cerrar>${icono(IC.cerrar, 18)}Cerrar</button></dialog>
  </section>`;

  let cliente = '';
  if (t) {
    const programas = t.programas;
    const unSolo = programas.length === 1;
    const elegido = programas[0];
    const progreso = programas.map((p, i) => {
      const falta = Math.max(0, p.meta - p.sellos);
      return `<label class="prog">${unSolo ? '' : `<input type="radio" name="programa" value="${e(p.id)}" form="f-sello"${i === 0 ? ' checked' : ''}>`}
        <span class="prog-izq"><span class="lab">${e(p.nombre)} · ${Math.min(p.sellos, p.meta)} de ${p.meta}</span>${sellos(Math.min(p.sellos, p.meta), p.meta, t.color, t.diseno.icono)}</span>
        <span class="prog-der"><b>${falta === 0 ? 'Completo' : falta === 1 ? 'Le falta 1' : `Le faltan ${falta}`}</b><small>${falta === 0 ? 'el premio sale al sumar' : `para ${e(p.premio.toLowerCase())}`}</small></span></label>`;
    }).join('');
    const botonSello = elegido && t.aceptada
      ? `<form id="f-sello" method="post" action="${ruta}/sellos" class="grande-f">${unSolo ? `<input type="hidden" name="programa" value="${e(elegido.id)}">` : ''}<input type="hidden" name="codigo" value="${e(t.codigo)}"><input type="hidden" name="cantidad" value="1" data-cantidad>
          <button type="submit" class="grande uno" data-mantener><b data-etiqueta>+1 sello</b><small>Mantén apretado para sumar hasta ${MAX_SELLOS_A_MANO}</small></button></form>`
      : `<div class="grande nada"><b>${t.aceptada ? 'Sin programa activo' : 'Falta activar la tarjeta'}</b><small>${t.aceptada ? 'Crea uno en Ajustes para sumar sellos' : 'Pídele que revise su correo'}</small></div>`;
    const botonPremio = premio
      ? `<a class="grande dos" href="${ruta}?codigo=${e(t.codigo)}&amp;modo=clave"${modo === 'clave' ? ' aria-current="true"' : ''}><b>Canjear premio</b><small>${e(premio.premio)}${t.premios.length > 1 ? ` y ${t.premios.length - 1} más` : ''} · le pide su clave</small></a>`
      : `<div class="grande nada"><b>Sin premio listo</b><small>${elegido ? `Sale al juntar ${elegido.meta} sellos` : 'Todavía no hay premios'}</small></div>`;
    const ventas = d.ventasSinCliente.length
      ? `<section class="sec caja-v"><h2>¿Pagó recién? Súmale la venta</h2><ul class="filas">${d.ventasSinCliente.slice(0, 5).map((v) => `<li><span class="fq"><b>Venta ${e(v.externo_id)} · ${pesos(v.total)}</b><small>${fecha(v.fecha)} · ${e(v.local)}</small></span>
          <form method="post" action="${ruta}/vincular"><input type="hidden" name="codigo" value="${e(t.codigo)}"><input type="hidden" name="compra" value="${e(v.id)}"><button type="submit" class="secundario">${icono(IC.enlace, 16)}Sumar a ${e(t.nombre.split(' ')[0])}</button></form></li>`).join('')}</ul></section>`
      : '';
    cliente = `<section class="sec b-cli" aria-label="Cliente">
        <div class="b-cab"><span class="av2">${e(iniciales(t.nombre))}</span><span class="b-nom"><b>${e(t.nombre)}</b><small>ID ${e(t.codigo)}<span class="solo-cel"> · ${plural(d.visitas, 'visita', 'visitas')}</span>${t.aceptada ? '' : ' · tarjeta sin activar'}</small></span><span class="chip visitas">${plural(d.visitas, 'visita', 'visitas')}</span><a class="cerrar" href="${ruta}" aria-label="Buscar a otro cliente">${icono(IC.cerrar, 18)}</a></div>
        ${progreso || '<p class="suave">Este local todavía no tiene un programa de sellos activo.</p>'}
        <div class="grandes">${botonSello}${botonPremio}</div>
      </section>${ventas}`;
  } else {
    cliente = `<section class="sec b-vacio"><h2>Busca a un cliente</h2><p>Escribe el ID de 6 números de su tarjeta o su celular, o pasa la tarjeta por el lector.</p>${d.codigo ? `<p class="error" role="alert">${icono(IC.aviso, 18)}No hay un cliente con ese ID o número.</p>` : ''}</section>`;
  }

  const hoy = `<section class="sec caja-v"><div class="hoy-cab"><h2>Hoy en el local</h2><span class="cifras"><span><b>${d.hoy.sellos}</b> ${d.hoy.sellos === 1 ? 'sello' : 'sellos'}</span><span><b>${d.hoy.premios}</b> ${d.hoy.premios === 1 ? 'premio' : 'premios'}</span><span><b>${d.hoy.inscritos}</b> ${d.hoy.inscritos === 1 ? 'inscrito' : 'inscritos'}</span></span></div>
    ${d.hoy.lista.length ? `<ul class="filas">${d.hoy.lista.map((h) => `<li><span class="hora">${e(h.hora)}</span><span class="fq"><b>${e(h.quien)}</b>${h.por ? `<small>por ${e(h.por)}</small>` : ''}</span><span class="chip t-${h.tipo}">${e(h.que)}</span></li>`).join('')}</ul>` : '<p class="suave">Todavía no hay movimientos hoy.</p>'}</section>`;

  const inscribir = d.inscribir
    ? `<form class="sec caja-v" method="post" action="${ruta}/inscribir" id="inscribir"><h2>Inscribir cliente</h2><p class="suave">Le llega la tarjeta al correo. Queda activa cuando la acepta.</p>
        <div class="dos"><label>Nombre<input type="text" name="nombre" required maxlength="80" autocomplete="off" autofocus></label><label>Celular<input type="tel" name="telefono" required maxlength="16" placeholder="+56 9 1234 5678" autocomplete="off"></label><label>Correo<input type="email" name="correo" required maxlength="120" autocomplete="off"></label></div>
        <div class="acc"><button type="submit">Inscribir y enviar tarjeta</button><a class="b2" href="${ruta}">Cancelar</a></div></form>`
    : '';

  return `<style>${CSS_CAJA}</style>
<div class="caja-b">
  <div class="cab"><div><h1>Caja</h1><p class="suave">Escribe el ID de la tarjeta o el número. También puedes pasar la tarjeta por el lector.</p></div><a class="b2" href="${ruta}?inscribir=1#inscribir">${icono(IC.nuevo, 18)}Inscribir cliente</a></div>
  ${mensajes}
  ${inscribir}
  <div class="b-grid">${teclado}<div class="b-der">${cliente}${hoy}</div></div>
</div>
<script>${JS_CAJA}</script>`;
}

const JS_CAJA = `(function(){
  var campo = document.querySelector('[data-pantalla]');
  // En pantallas táctiles el teclado de la página reemplaza al del teléfono o la tablet: que no se abra encima.
  if (campo && matchMedia('(pointer: coarse)').matches) campo.inputMode = 'none';
  // El teclado escribe en el campo; el foco se queda en el campo para que el lector de códigos también escriba ahí.
  document.querySelectorAll('[data-tecla]').forEach(function(b){
    b.addEventListener('click', function(){
      if (!campo) return;
      var t = b.getAttribute('data-tecla');
      if (t === 'borrar') campo.value = campo.value.slice(0, -1);
      else if (campo.value.length < (campo.maxLength > 0 ? campo.maxLength : 16)) campo.value += t;
      campo.focus();
      if (campo.name === 'clave' && campo.value.length === 4) campo.form.requestSubmit();
    });
  });
  // Mantener apretado suma más sellos: uno por cada medio segundo, hasta el tope.
  var boton = document.querySelector('[data-mantener]');
  if (boton) {
    var cant = boton.form.querySelector('[data-cantidad]'), etiqueta = boton.querySelector('[data-etiqueta]'), reloj = null, max = ${MAX_SELLOS_A_MANO};
    var pintar = function(){ etiqueta.textContent = '+' + cant.value + (cant.value === '1' ? ' sello' : ' sellos'); };
    var parar = function(){ clearInterval(reloj); reloj = null; boton.classList.remove('apretado'); };
    boton.addEventListener('pointerdown', function(){
      cant.value = '1'; pintar(); boton.classList.add('apretado');
      reloj = setInterval(function(){ if (Number(cant.value) < max) { cant.value = String(Number(cant.value) + 1); pintar(); if (navigator.vibrate) navigator.vibrate(12); } }, 550);
    });
    ['pointerup','pointerleave','pointercancel'].forEach(function(ev){ boton.addEventListener(ev, parar); });
    boton.addEventListener('contextmenu', function(e){ e.preventDefault(); });
    boton.form.addEventListener('submit', function(){ boton.disabled = true; });
  }
  // Leer la tarjeta con la cámara, donde el navegador sabe leer códigos.
  var camara = document.querySelector('[data-camara]'), visor = document.querySelector('[data-visor]');
  if (camara && visor && 'BarcodeDetector' in window && navigator.mediaDevices && document.getElementById('f-buscar')) {
    camara.hidden = false;
    var video = visor.querySelector('video'), flujo = null, vuelta = null;
    var cerrar = function(){ if (vuelta) clearTimeout(vuelta); if (flujo) flujo.getTracks().forEach(function(p){ p.stop(); }); flujo = null; if (visor.open) visor.close(); };
    visor.querySelector('[data-cerrar]').addEventListener('click', cerrar);
    visor.addEventListener('close', cerrar);
    camara.addEventListener('click', function(){
      var lector = new BarcodeDetector({ formats: ['qr_code', 'code_128'] });
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }).then(function(f){
        flujo = f; video.srcObject = f; video.play(); visor.showModal();
        var mirar = function(){
          lector.detect(video).then(function(codigos){
            var leido = codigos.map(function(c){ return (c.rawValue || '').replace(/\\D/g, ''); }).find(function(v){ return v.length >= 6; });
            if (leido) { var f2 = document.getElementById('f-buscar'); f2.querySelector('[name=codigo]').value = leido; cerrar(); f2.submit(); return; }
            vuelta = setTimeout(mirar, 250);
          }).catch(function(){ vuelta = setTimeout(mirar, 400); });
        };
        mirar();
      }).catch(function(){ camara.textContent = 'No se pudo abrir la cámara'; camara.disabled = true; });
    });
  }
})();`;

const CSS_CAJA = `
.clasico:has(.caja-b){max-width:1240px}
.caja-b{display:flex;flex-direction:column;gap:18px;color:#0B1533}
.caja-b .cab{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap}
.caja-b .cab p{margin:0}
.clasico .caja-b .b2,.clasico .caja-b a.b2{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:44px;padding:0 16px;border-radius:12px;border:1.5px solid #D6DDEB;background:#fff;color:#24304F;font:700 14px Manrope,sans-serif;text-decoration:none;box-shadow:none;white-space:nowrap}
.clasico .caja-b .b2:hover{border-color:#A9B5CF}
.caja-b .ok,.caja-b .error{margin:0}
.caja-b .sec{background:#fff;border-radius:18px;box-shadow:0 1px 0 rgba(11,21,51,.04),0 10px 30px rgba(11,21,51,.06)}
.caja-b .b-grid{display:grid;grid-template-columns:380px minmax(0,1fr);gap:22px;align-items:start}
.caja-b .tecl{padding:20px;display:flex;flex-direction:column;gap:14px;position:sticky;top:20px}
.caja-b .modo{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:4px;border-radius:13px;background:#E7ECF6}
.clasico .caja-b .modo a{display:flex;align-items:center;justify-content:center;height:40px;border-radius:10px;font-weight:700;font-size:13.5px;color:#4B5878;text-decoration:none}
.clasico .caja-b .modo a[aria-current]{background:#fff;color:#0B1533;box-shadow:0 1px 3px rgba(11,21,51,.12)}
.caja-b .pantalla{margin:0}
.clasico .caja-b .pantalla label{margin:0;display:flex;flex-direction:column;gap:6px;padding:12px 16px;border-radius:16px;background:#F3F6FC}
.caja-b .lab{font:700 11px Manrope,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#5D6A8A}
.clasico .caja-b .pantalla input{height:46px;margin:0;padding:0;border:0;background:transparent;box-shadow:none;font:700 32px JetBrains Mono,ui-monospace,Menlo,monospace;letter-spacing:.1em;color:#0B1533}
.clasico .caja-b .pantalla input:focus{box-shadow:none}
.caja-b .pantalla input::placeholder{color:#C3CBDC}
.caja-b .teclas{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.clasico .caja-b .teclas button{height:72px;border-radius:16px;border:1.5px solid #E3E8F3;background:#fff;font:700 28px Manrope,sans-serif;color:#0B1533;box-shadow:0 2px 0 #E3E8F3;padding:0;touch-action:manipulation;user-select:none}
.clasico .caja-b .teclas button:active{transform:translateY(2px);box-shadow:none;background:#F2F6FF}
.clasico .caja-b .teclas button.f{font-size:15px;color:#4B5878}
.clasico .caja-b .teclas button.ir{background:#0B1533;color:#fff;border-color:#0B1533;box-shadow:none}
.caja-b .camara{height:52px}
.caja-b .visor{border:0;border-radius:20px;padding:16px;width:min(92vw,520px);background:#0B1533;color:#fff;text-align:center}
.caja-b .visor::backdrop{background:rgba(11,21,51,.6)}
.caja-b .visor video{width:100%;border-radius:14px;background:#000;aspect-ratio:4/3;object-fit:cover}
.caja-b .visor p{margin:12px 0;color:#CFE0FF}
.caja-b .b-der{display:flex;flex-direction:column;gap:18px;min-width:0}
.caja-b .b-cli{padding:22px 24px;display:flex;flex-direction:column;gap:16px}
.caja-b .b-cab{display:flex;align-items:center;gap:14px}
.caja-b .av2{width:56px;height:56px;border-radius:50%;background:#EAF0FF;color:#1F3FBF;display:flex;align-items:center;justify-content:center;font:800 20px Gabarito,Manrope,sans-serif;flex:none}
.caja-b .b-nom{display:flex;flex-direction:column;min-width:0;flex:1}
.caja-b .b-nom b{font:800 26px/1.15 Gabarito,Manrope,sans-serif;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.caja-b .b-nom small{font-size:13.5px;color:#5D6A8A}
.clasico .caja-b .cerrar{width:44px;height:44px;border-radius:12px;border:1.5px solid #E3E8F3;display:flex;align-items:center;justify-content:center;color:#4B5878;flex:none}
.caja-b .chip{display:inline-flex;align-items:center;height:28px;padding:0 11px;border-radius:999px;background:#EAF0FF;color:#1F3FBF;font-weight:700;font-size:12.5px;white-space:nowrap}
.caja-b .chip.t-sello{background:#F1EDE6;color:#5A3A22}.caja-b .chip.t-nuevo{background:#E3F5EC;color:#1F6B45}
.clasico .caja-b .prog{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 16px;margin:0;border-radius:16px;background:#F7F9FD;border:1px solid #E3E8F3;font:inherit;letter-spacing:0;text-transform:none;color:inherit}
.caja-b .prog:has(input:checked){border-color:#2F6BFF;box-shadow:0 0 0 3px rgba(47,107,255,.14)}
.clasico .caja-b .prog input{width:20px;height:20px;accent-color:#2F6BFF;margin:0;flex:none}
.caja-b .prog-izq{display:flex;flex-direction:column;gap:8px;min-width:0;flex:1}
.caja-b .prog-der{display:flex;flex-direction:column;align-items:flex-end;text-align:right}
.caja-b .prog-der b{font:800 18px Gabarito,Manrope,sans-serif}.caja-b .prog-der small{font-size:12.5px;color:#5D6A8A;font-weight:600}
.caja-b .sellos{display:flex;flex-wrap:wrap;gap:6px}
.caja-b .sellos i{width:32px;height:32px;border-radius:50%;box-shadow:inset 0 0 0 2px #D6DDEB;display:flex;align-items:center;justify-content:center}
.caja-b .sellos i.si{box-shadow:none}
.caja-b .barra-sellos{display:block;height:12px;border-radius:99px;background:#E3E8F3;overflow:hidden}.caja-b .barra-sellos i{display:block;height:100%;border-radius:99px}
.caja-b .grandes{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.caja-b .grande-f{margin:0;display:flex}
.clasico .caja-b .grande{width:100%;min-height:108px;height:auto;border-radius:20px;border:0;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:4px;padding:16px 22px;text-align:left;text-decoration:none;font-weight:400;user-select:none;-webkit-user-select:none;touch-action:manipulation}
.caja-b .grande b{font:800 22px Gabarito,Manrope,sans-serif}.caja-b .grande small{font-size:13px;font-weight:600}
.clasico .caja-b .grande.uno{background:linear-gradient(120deg,#0A1A4F 0%,#2F6BFF 70%);color:#fff;box-shadow:0 12px 26px rgba(47,107,255,.3);transition:transform .12s}
.caja-b .grande.uno small{color:#CFE0FF}
.caja-b .grande.uno.apretado{transform:scale(.97)}
.clasico .caja-b .grande.dos{background:#fff;color:#0B1533;box-shadow:inset 0 0 0 2px #0B1533}.caja-b .grande.dos small{color:#4B5878}
.caja-b .grande.dos[aria-current]{box-shadow:inset 0 0 0 2px #2F6BFF,0 0 0 4px rgba(47,107,255,.15)}
.caja-b .grande.nada{background:#F3F6FC;color:#4B5878}.caja-b .grande.nada small{color:#5D6A8A}
.caja-b .solo-cel{display:none}
.caja-b .b-vacio{padding:26px;display:flex;flex-direction:column;gap:10px}
.caja-b .b-vacio p{margin:0;color:#4B5878}
.clasico .caja-b h2{margin:0;font:800 17px/1.2 Gabarito,Manrope,sans-serif}
.caja-b .caja-v{padding:20px 22px;display:flex;flex-direction:column;gap:12px}
.caja-b .caja-v .acc{display:flex;gap:10px;flex-wrap:wrap}
.caja-b .hoy-cab{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap}
.caja-b .cifras{display:flex;gap:14px;font-size:12.5px;color:#5D6A8A;font-weight:600}.caja-b .cifras b{color:#0B1533;font-size:14px}
.caja-b .filas{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.caja-b .filas li{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid #EEF1F7;min-height:52px}
.caja-b .filas li:first-child{border-top:0}
.caja-b .filas form{margin:0}
.caja-b .hora{font:700 13px JetBrains Mono,ui-monospace,Menlo,monospace;color:#5D6A8A;width:46px;flex:none}
.caja-b .fq{flex:1;min-width:0;display:flex;flex-direction:column}
.caja-b .fq b{font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.caja-b .fq small{font-size:12.5px;color:#5D6A8A}
.clasico .caja-b .filas button.secundario{height:38px;font-size:13px}
@media (max-width:1000px){
  .caja-b .b-grid{grid-template-columns:minmax(0,1fr)}
  .caja-b .tecl{position:static}
  /* Con un cliente encontrado, lo primero en la pantalla chica es el cliente; el teclado queda debajo. */
  .caja-b .b-grid:has(.b-cli) .b-der{order:-1}
}
@media (max-width:620px){
  .clasico .caja-b .teclas button{height:58px;font-size:24px}
  .caja-b .grandes{grid-template-columns:minmax(0,1fr)}
  .caja-b .b-nom b{font-size:21px}
  .clasico .caja-b .prog{flex-wrap:wrap;align-items:flex-start}
  .caja-b .prog-der{flex-basis:100%;flex-direction:row;gap:8px;align-items:baseline;justify-content:flex-start;text-align:left}
  .caja-b .prog-der b{white-space:nowrap}
  .caja-b .b-cab .visitas{display:none}
  .caja-b .solo-cel{display:inline}
  .caja-b .cab .b2{width:100%}
}
`;
