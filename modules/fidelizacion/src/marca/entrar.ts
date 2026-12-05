// Pantallas de entrar de LoyalGrowth: el pase oscuro sobre fondo claro.
// Diseño aprobado en el lienzo "LoyalGrowth · entrar" (15-11-2026).
import { e } from '../vistas.js';
import { CSS_LOGO, FAVICON, LOGO_CLARO, LOGO_ESPERA, LOGO_FIRMA, LOGO_QUIETO } from './logos.js';
import { FONDO_CSS, FONDO_HTML, FONDO_JS } from './fondo.js';

const FUENTES = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=Gabarito:wght@800&family=JetBrains+Mono:wght@600;700&display=swap" rel="stylesheet">';

// Azul noche #0B1533, medianoche #0A1A4F, azul #2F6BFF, celeste #8FB0FF. Los errores van en rosa, nunca en el azul de marca.
const CSS = `
*{box-sizing:border-box}
html,body{margin:0;min-height:100%}
body{font-family:Manrope,system-ui,-apple-system,sans-serif;color:#0B1533;background:radial-gradient(900px 520px at 50% 35%,#E6EDFC 0%,#F3F6FC 60%,#F7F9FD 100%) fixed,#F5F7FC}
a{color:#2F6BFF}
.escena{min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:24px;padding:32px max(16px,env(safe-area-inset-right)) 40px max(16px,env(safe-area-inset-left));position:relative;overflow:hidden}
@keyframes sube{from{opacity:0;transform:translateY(16px) scale(.985)}to{opacity:1;transform:none}}
@keyframes aparece{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes tiembla{0%,100%{transform:none}20%{transform:translateX(-9px)}40%{transform:translateX(7px)}60%{transform:translateX(-5px)}80%{transform:translateX(3px)}}
@keyframes vaiven{0%{stroke-dashoffset:60}50%{stroke-dashoffset:0}100%{stroke-dashoffset:-60}}
@keyframes check{to{stroke-dashoffset:0}}
@keyframes guarda{0%{transform:none}25%{transform:translateY(-14px) rotate(-1.2deg)}100%{transform:translateY(33vh) scale(.92)}}
@keyframes ranura{from{opacity:0;transform:translateY(30px)}to{opacity:1;transform:none}}
.sube{animation:sube .5s cubic-bezier(.2,.8,.2,1) both}
.aparece{animation:aparece .35s ease-out both}
.tiembla{animation:tiembla .38s ease both}
.guardando{animation:guarda 1.1s cubic-bezier(.6,0,.4,1) 1s both}
.ranura{animation:ranura .45s cubic-bezier(.2,.8,.2,1) .2s both}
.marco{width:min(440px,100%);position:relative;z-index:2}
.pase{position:relative;width:100%;padding:26px 30px 30px;border-radius:24px;background:linear-gradient(160deg,#0B1533 0%,#0A1A4F 100%);display:flex;flex-direction:column;gap:22px;box-shadow:0 30px 70px rgba(11,21,51,.28),inset 0 1px 0 rgba(255,255,255,.06);overflow:hidden;color:#fff}
.pase::before{content:"";position:absolute;right:-90px;top:-110px;width:280px;height:280px;border-radius:50%;background:radial-gradient(circle,rgba(47,107,255,.45),rgba(47,107,255,0) 70%);pointer-events:none}
.pase>*{position:relative}
@media (max-width:420px){.pase{padding:22px 20px 24px;border-radius:20px}}
.cabeza{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
.logo{height:30px;width:auto;display:block;overflow:visible}
.campo-cab{display:flex;flex-direction:column;align-items:flex-end;gap:2px;text-align:right}
.mini{font:700 10px Manrope,sans-serif;letter-spacing:.12em;color:#8FB0FF;text-transform:uppercase}
.valor{font:600 13px Manrope,sans-serif;color:#fff}
.titulo{margin:0;font:800 28px/1.1 Gabarito,Manrope,sans-serif;color:#fff;letter-spacing:-.01em;text-wrap:balance}
.bajada{margin:0;font:400 14px/1.55 Manrope,sans-serif;color:#B7C3E0}
.bloque{display:flex;flex-direction:column;gap:8px}
form,.form{display:flex;flex-direction:column;gap:16px;margin:0}
.grupo{display:flex;flex-direction:column;gap:7px}
.fila{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.etiqueta{font:600 13px Manrope,sans-serif;color:#C9D4EA}
.campo{width:100%;height:48px;padding:0 14px;border:1.5px solid rgba(255,255,255,.16);border-radius:12px;font:500 16px Manrope,sans-serif;color:#fff;background:rgba(255,255,255,.06);transition:border-color .15s,background .15s,box-shadow .15s}
.campo::placeholder{color:#7F8DB0}
.campo:focus{outline:none;border-color:#2F6BFF;background:rgba(255,255,255,.09);box-shadow:0 0 0 4px rgba(47,107,255,.28)}
.campo.mal{border-color:#FF8FA3;box-shadow:0 0 0 4px rgba(255,143,163,.18)}
.campo.fijo{display:flex;align-items:center;color:#B7C3E0;background:rgba(255,255,255,.03);border-style:dashed}
.con-ver{position:relative}.con-ver .campo{padding-right:90px}
.ver{position:absolute;right:7px;top:8px;height:32px;padding:0 11px;border:0;border-radius:8px;background:rgba(255,255,255,.1);font:600 12px Manrope,sans-serif;color:#fff;cursor:pointer}
.ver:hover{background:rgba(255,255,255,.18)}
.error{margin:0;display:flex;gap:8px;align-items:flex-start;font:600 13px/1.45 Manrope,sans-serif;color:#FFB3C1}
.error i{flex:none;width:16px;height:16px;margin-top:1px;border-radius:50%;border:1.5px solid #FF8FA3;font:800 10px/13px Manrope;color:#FF8FA3;text-align:center;font-style:normal}
.btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:10px;height:48px;padding:0 24px;border-radius:999px;font:700 15px Manrope,sans-serif;cursor:pointer;text-decoration:none;transition:transform .08s,box-shadow .2s,background .2s,border-color .2s;white-space:nowrap}
.btn:active{transform:scale(.97)}
.btn .flecha{transition:transform .2s cubic-bezier(.2,.8,.2,1)}
.btn:hover .flecha{transform:translateX(4px)}
.btn:disabled{cursor:not-allowed;opacity:.42;transform:none}
.btn[aria-busy=true]{cursor:progress}
.b-blanco{border:0;background:#fff;color:#0B1533;box-shadow:0 8px 22px rgba(0,0,0,.25)}
.b-blanco:hover{box-shadow:0 10px 28px rgba(47,107,255,.45)}
.b-borde-o{border:1.5px solid rgba(255,255,255,.35);background:transparent;color:#fff}
.b-borde-o:hover{border-color:#fff;background:rgba(255,255,255,.06)}
.o-linea{display:flex;align-items:center;gap:12px;color:rgba(255,255,255,.55);font:600 12px Manrope,sans-serif;margin:2px 0}
.o-linea:before,.o-linea:after{content:"";flex:1;height:1px;background:rgba(255,255,255,.16)}
.enlace-o{font:600 13px Manrope,sans-serif;color:#8FB0FF;text-decoration:none;background:linear-gradient(currentColor,currentColor) 0 100%/0 1.5px no-repeat;transition:background-size .25s;padding-bottom:2px}
.enlace-o:hover,.enlace-o:focus-visible{color:#BFD0FF;background-size:100% 1.5px}
.centro{align-self:center}
:focus-visible{outline:2px solid #8FB0FF;outline-offset:3px}
.vaiven{width:44px;height:16px;display:block}
.vaiven path{fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;stroke-dasharray:60;animation:vaiven 1.2s cubic-bezier(.6,0,.4,1) infinite}
.tic path{fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:24;stroke-dashoffset:24;animation:check .4s cubic-bezier(.6,0,.3,1) .05s forwards}
.circulo{flex:none;width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;background:#2F6BFF;box-shadow:0 0 0 6px rgba(47,107,255,.18)}
.circulo.malo{background:transparent;color:#FF8FA3;border:2px solid #FF8FA3;box-shadow:none;font:800 18px Manrope}
.saludo{display:flex;gap:14px;align-items:center}
.saludo div{display:flex;flex-direction:column;gap:2px}
.chips{display:flex;gap:8px;flex-wrap:wrap}
.chip{display:inline-flex;align-items:center;height:28px;padding:0 12px;border-radius:999px;background:rgba(143,176,255,.14);font:600 12px Manrope,sans-serif;color:#DCE5FF}
.reglas{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}
.reglas li{display:flex;gap:10px;align-items:center;font:400 13px Manrope,sans-serif;color:#B7C3E0}
.reglas li::before{content:"";flex:none;width:20px;height:20px;border-radius:50%;border:1.5px solid rgba(255,255,255,.28);box-sizing:border-box;transition:background .2s,border-color .2s}
.reglas li.ok::before{background:#2F6BFF url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 22 22'%3E%3Cpath d='M5 11.5 L9.5 16 L17.5 6.5' fill='none' stroke='white' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/14px no-repeat;border-color:#2F6BFF}
.fuerza{display:flex;align-items:center;gap:10px;margin-top:4px}
.fuerza .pista{flex:1;height:5px;border-radius:99px;background:rgba(255,255,255,.1);overflow:hidden}
.fuerza .barra{height:100%;width:0;border-radius:99px;background:linear-gradient(90deg,#2F6BFF,#8FB0FF);transition:width .35s cubic-bezier(.2,.8,.2,1)}
.fuerza .mini{min-width:70px;text-align:right}
.pie{margin:0;font:500 13px/1.6 Manrope,sans-serif;color:#5D6A8A;text-align:center;max-width:440px;display:flex;flex-direction:column;gap:2px;text-wrap:balance}
.pie a{color:#2F6BFF;font-weight:600}
.bolsillo{position:fixed;left:50%;bottom:0;width:min(520px,92vw);height:22vh;transform:translateX(-50%);border-radius:12px 12px 0 0;background:linear-gradient(#DCE4F3,#E9EEF7);box-shadow:inset 0 3px 0 #C6D1E6;z-index:3}
.bolsillo.ranura{animation:ranura2 .45s cubic-bezier(.2,.8,.2,1) .2s both}
@keyframes ranura2{from{opacity:0;transform:translate(-50%,30px)}to{opacity:1;transform:translateX(-50%)}}
.final{position:absolute;left:0;right:0;top:26vh;display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;padding:0 16px;animation:aparece .45s ease-out 1.8s both;z-index:4}
.final h2{margin:0;font:800 34px Gabarito,Manrope,sans-serif;color:#0B1533}
.final p{margin:0;font:500 15px Manrope,sans-serif;color:#4B5878}
.final .vaiven{color:#2F6BFF}
.nota{margin:0;display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:12px;background:rgba(143,176,255,.12);font:600 13px/1.4 Manrope,sans-serif;color:#DCE5FF}
.nota i{flex:none;width:18px;height:18px;border-radius:50%;background:#8FB0FF;color:#0B1533;font:800 11px/18px Manrope;text-align:center;font-style:normal}
.mayus{margin:0;font:600 12px Manrope,sans-serif;color:#FFD38A;display:flex;gap:6px;align-items:center}
.reglas.fila{display:grid;grid-template-columns:repeat(2,max-content);gap:7px 20px}
.reglas.fila li{font-size:12.5px;gap:7px}.reglas.fila li::before{width:16px;height:16px;background-size:11px}
.resumen{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 14px;border-radius:12px;background:rgba(255,255,255,.05);border:1px dashed rgba(255,255,255,.16)}
.resumen span{font:600 13.5px Manrope,sans-serif;color:#DCE5FF;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.resumen button{flex:none;border:0;background:none;cursor:pointer;padding:0}
.pasos-guia{display:flex;gap:6px;align-items:center}
.pasos-guia i{width:22px;height:4px;border-radius:99px;background:rgba(143,176,255,.3);transition:background .3s,width .3s}
.pasos-guia i.ahora{width:34px;background:#8FB0FF}
.error a{color:#fff;font-weight:700}
.con-avance{overflow:hidden}
.con-avance .avance{position:absolute;left:0;bottom:0;height:3px;width:100%;background:#2F6BFF;transform-origin:left;animation:avance 3.2s linear .2s both}
@keyframes avance{from{transform:scaleX(0)}to{transform:scaleX(1)}}
[hidden]{display:none!important}
@media (prefers-reduced-motion: reduce){*,*::before,*::after{animation:none!important;transition:none!important}.tic path{stroke-dashoffset:0!important}}
`;

export const VAIVEN = '<svg class="vaiven" viewBox="0 0 44 16" aria-hidden="true"><path d="M3 11 C 10 3, 16 3, 21 9 S 33 15, 41 5"/></svg>';
export const TIC = '<svg class="tic" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><path d="M5 11.5 L9.5 16 L17.5 6.5"/></svg>';
export const FLECHA = '<svg class="flecha" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h9M8.5 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// Al mandar un formulario: el botón muestra la línea de growth y el logo pasa a la Espera.
const JS = `
(function(){
  var reducir = matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelectorAll('[data-ver]').forEach(function(b){
    b.addEventListener('click', function(){
      var i = document.getElementById(b.getAttribute('data-ver'));
      var oculta = i.type === 'password';
      document.querySelectorAll('[data-par="' + i.id + '"]').forEach(function(o){ o.type = oculta ? 'text' : 'password'; });
      i.type = oculta ? 'text' : 'password';
      b.textContent = oculta ? 'Ocultar' : 'Mostrar';
    });
  });
  function esperar(si){
    var n = document.querySelector('[data-logo-normal]'), s = document.querySelector('[data-logo-espera]');
    if (n && s) { n.hidden = si; s.hidden = !si; }
  }
  document.querySelectorAll('form[data-carga]').forEach(function(f){
    f.addEventListener('submit', function(ev){
      if (f.getAttribute('data-enviando')) { ev.preventDefault(); return; }
      f.setAttribute('data-enviando', '1');
      var b = ev.submitter || f.querySelector('button[type=submit]');
      if (b) { b.setAttribute('data-texto', b.innerHTML); b.setAttribute('aria-busy', 'true'); b.innerHTML = '<span style="display:flex" aria-label="Cargando">${VAIVEN.replaceAll('"', '\\"')}</span>'; }
      esperar(true);
    });
  });
  addEventListener('pageshow', function(ev){
    if (!ev.persisted) return;
    document.querySelectorAll('form[data-enviando]').forEach(function(f){ f.removeAttribute('data-enviando'); });
    document.querySelectorAll('[aria-busy=true]').forEach(function(b){ b.innerHTML = b.getAttribute('data-texto'); b.removeAttribute('aria-busy'); });
    esperar(false);
  });
  document.querySelectorAll('input[type=password]').forEach(function(i){
    var aviso = document.createElement('p'); aviso.className = 'mayus'; aviso.hidden = true; aviso.setAttribute('role', 'status');
    aviso.textContent = 'Tienes las mayúsculas activadas';
    (i.closest('.grupo') || i.parentNode).appendChild(aviso);
    var mirar = function(ev){ if (ev.getModifierState) aviso.hidden = !ev.getModifierState('CapsLock'); };
    i.addEventListener('keydown', mirar); i.addEventListener('keyup', mirar); i.addEventListener('blur', function(){ aviso.hidden = true; });
  });
  var clave = document.querySelector('[data-reglas]');
  if (clave) {
    var campoCorreo = document.getElementById(clave.getAttribute('data-correo-de') || '');
    var correoFijo = (clave.getAttribute('data-correo') || '').split('@')[0].toLowerCase();
    var repite = document.getElementById(clave.getAttribute('data-repite') || '');
    var boton = document.querySelector('[data-crear]');
    var aviso = document.querySelector('[data-distintas]');
    var barra = document.querySelector('.fuerza .barra'), nivel = document.querySelector('.fuerza .mini');
    var revisar = function(){
      var c = clave.value;
      var correo = campoCorreo ? campoCorreo.value.split('@')[0].toLowerCase() : correoFijo;
      var r = { largo: c.length >= 8, mezcla: /[a-zA-ZñÑáéíóúÁÉÍÓÚ]/.test(c) && /\\d/.test(c), correo: c.length > 0 && !(correo.length >= 3 && c.toLowerCase().indexOf(correo) >= 0) };
      Object.keys(r).forEach(function(k){ var li = document.querySelector('[data-regla=' + k + ']'); if (li) li.classList.toggle('ok', r[k]); });
      var puntos = [r.largo, r.mezcla, r.correo, c.length >= 12].filter(Boolean).length;
      barra.style.width = ['0%', '28%', '55%', '80%', '100%'][puntos];
      nivel.textContent = c ? ['Débil', 'Débil', 'Regular', 'Buena', 'Muy buena'][puntos] : '';
      var iguales = true;
      if (repite) {
        iguales = repite.value.length > 0 && repite.value === c;
        var distintas = repite.value.length >= c.length && repite.value.length > 0 && !iguales;
        repite.classList.toggle('mal', distintas);
        aviso.hidden = !distintas;
      }
      boton.disabled = !(r.largo && r.mezcla && r.correo && iguales);
    };
    clave.addEventListener('input', revisar); if (repite) repite.addEventListener('input', revisar); if (campoCorreo) campoCorreo.addEventListener('input', revisar); revisar();
  }
  document.querySelectorAll('[data-espera]').forEach(function(b){
    var quedan = Number(b.getAttribute('data-espera')), listo = b.getAttribute('data-texto-listo'), t = b.querySelector('span');
    b.disabled = true;
    var paso = function(){ if (quedan <= 0) { b.disabled = false; t.textContent = listo; return; } t.textContent = 'Reenviar en ' + quedan + ' s'; quedan--; setTimeout(paso, 1000); };
    paso();
  });
  var conPasos = document.querySelector('form[data-pasos]');
  if (conPasos) {
    var pasos = conPasos.querySelectorAll('[data-paso]'), guia = document.querySelectorAll('.pasos-guia i');
    var cab = document.querySelector('.campo-cab .valor'), bajada = document.querySelector('.bloque .bajada');
    var resumen = conPasos.querySelector('[data-resumen]');
    var mostrar = function(n, foco){
      pasos.forEach(function(p){ var es = p.getAttribute('data-paso') === String(n); p.hidden = !es; if (es) { p.classList.remove('aparece'); void p.offsetWidth; p.classList.add('aparece'); } });
      guia.forEach(function(g, i){ g.classList.toggle('ahora', i === n - 1); });
      if (cab) cab.textContent = 'Paso ' + n + ' de 2';
      if (bajada) bajada.textContent = bajada.getAttribute('data-paso' + n) || bajada.textContent;
      if (n === 2 && resumen) resumen.textContent = conPasos.nombre.value + ' · ' + conPasos.tu_nombre.value;
      var f = foco || conPasos.querySelector('[data-paso="' + n + '"] input:not([type=hidden])'); if (f) f.focus();
    };
    var pase = document.querySelector('.pase');
    var faltan = function(){
      var vacio = ['nombre', 'tu_nombre'].map(function(k){ return conPasos[k]; }).filter(function(i){ i.classList.toggle('mal', !i.value.trim()); return !i.value.trim(); });
      if (vacio.length) { pase.classList.remove('tiembla'); void pase.offsetWidth; pase.classList.add('tiembla'); vacio[0].focus(); }
      return vacio.length > 0;
    };
    conPasos.querySelector('[data-seguir]').addEventListener('click', function(){ if (!faltan()) mostrar(2); });
    conPasos.querySelector('[data-volver]').addEventListener('click', function(){ mostrar(1); });
    // Enter en el primer paso avanza en vez de mandar el formulario a medias
    pasos[0].addEventListener('keydown', function(ev){ if (ev.key === 'Enter') { ev.preventDefault(); if (!faltan()) mostrar(2); } });
    var inicio = Number(conPasos.getAttribute('data-pasos')) || 1;
    var malo = conPasos.querySelector('.campo.mal');
    mostrar(inicio, malo);
  }
  // Volver a la caja: si la pestaña anterior existe, se vuelve a ella; si no, el botón no tiene a dónde ir y se esconde.
  document.querySelectorAll('[data-volver-atras]').forEach(function(b){
    if (history.length < 2) { b.hidden = true; return; }
    b.addEventListener('click', function(){ history.back(); });
  });
  // El código del acceso no queda en la barra ni en el historial una vez usado.
  if (document.querySelector('[data-limpiar-url]') && location.search) history.replaceState(null, '', location.pathname);
  var destino = document.querySelector('[data-destino]');
  if (destino) setTimeout(function(){ location.replace(destino.getAttribute('data-destino')); }, reducir ? 0 : Number(destino.getAttribute('data-ms') || 2600));
})();
`;

export interface OpcionesPase {
  titulo: string;
  cabeza: { mini: string; valor: string };
  cuerpo: string;
  /** firma al abrir; quieto cuando la pantalla viene de una acción (un error, por ejemplo). */
  logo?: 'firma' | 'quieto';
  clase?: '' | 'tiembla' | 'guardando';
  pie?: string;
  /** Contenido fuera del pase: el bolsillo y el saludo final al entrar. */
  fuera?: string;
}

export function paginaPase(o: OpcionesPase): string {
  const logo = o.logo === 'quieto' ? LOGO_QUIETO : LOGO_FIRMA;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="referrer" content="no-referrer"><meta name="theme-color" content="#F3F6FC"><link rel="icon" href="${FAVICON}"><title>${e(o.titulo)} · LoyalGrowth</title>${FUENTES}<style>${CSS}${CSS_LOGO}${FONDO_CSS}</style><script>${FONDO_JS}</script></head><body>
${FONDO_HTML}
<main class="escena">
  <div class="marco ${o.clase === 'guardando' ? 'guardando' : 'sube'}">
  <div class="pase ${o.clase === 'tiembla' ? 'tiembla' : ''}">
    <div class="cabeza">
      <div><span data-logo-normal>${logo}</span><span data-logo-espera hidden>${LOGO_ESPERA}</span></div>
      <div class="campo-cab"><span class="mini">${e(o.cabeza.mini)}</span><span class="valor">${e(o.cabeza.valor)}</span></div>
    </div>
    ${o.cuerpo}
  </div>
  </div>
  ${o.pie ? `<div class="pie">${o.pie}</div>` : ''}
  ${o.fuera ?? ''}
</main>
<script>${JS}</script>
</body></html>`;
}

export const nota = (mensaje: string) => mensaje ? `<p class="nota aparece" role="status"><i>i</i><span>${e(mensaje)}</span></p>` : '';

export const error = (mensaje: string) => mensaje ? `<p class="error aparece" role="alert"><i>!</i><span>${e(mensaje)}</span></p>` : '';

export const encabezado = (titulo: string, bajada = '') =>
  `<div class="bloque"><h1 class="titulo">${e(titulo)}</h1>${bajada ? `<p class="bajada">${bajada}</p>` : ''}</div>`;

export const botonEnviar = (texto: string, extra = '') =>
  `<button type="submit" class="btn b-blanco" ${extra}><span>${e(texto)}</span>${FLECHA}</button>`;

export const campoClave = (id: string, nombre: string, autocompletar: string, etiqueta: string, extra = '', mal = false, enlace = '') =>
  `<div class="grupo"><div class="fila"><label for="${id}" class="etiqueta">${e(etiqueta)}</label>${enlace}</div><div class="con-ver"><input id="${id}" class="campo ${mal ? 'mal' : ''}" type="password" name="${nombre}" autocomplete="${autocompletar}" required ${extra}><button type="button" class="ver" data-ver="${id}" aria-controls="${id}">Mostrar</button></div></div>`;

/** Pantalla de transición al entrar: el pase baja al bolsillo, saluda y lleva al panel. */
export function paginaAdentro(o: { nombre: string; negocio: string; rol: 'dueno' | 'cajero'; destino: string; cabeza: { mini: string; valor: string }; titulo?: string; detalle?: string }): string {
  const rol = o.rol === 'dueno' ? 'dueño' : 'cajero';
  const detalle = o.detalle ?? `Entrando a ${e(o.negocio)} como ${rol}`;
  return paginaPase({
    titulo: 'Entrando', cabeza: o.cabeza, logo: 'quieto', clase: 'guardando',
    cuerpo: `<div class="saludo aparece"><span class="circulo">${TIC}</span><div><span class="valor" style="font-size:16px">${e(o.titulo ?? `Hola, ${o.nombre}`)}</span><span class="bajada" style="font-size:13px">${detalle}</span></div></div>`,
    fuera: `<div class="bolsillo ranura" aria-hidden="true"></div>
      <div class="final" role="status"><h2>${e(o.titulo ?? `Hola, ${o.nombre}`)}</h2><p>Entrando a ${e(o.negocio)}</p>${VAIVEN}</div>
      <span data-destino="${e(o.destino)}" data-ms="2700" hidden></span>
      <noscript><p class="pie"><a href="${e(o.destino)}">Seguir</a></p></noscript>`,
  });
}

export { LOGO_CLARO };
