// La página del cliente: le llega por correo, acepta y guarda su tarjeta en la wallet.
// Diseño aprobado en el lienzo "LoyalGrowth · entrar", mesa "Tarjeta del cliente".
import { e } from '../vistas.js';
import { CSS_LOGO, FAVICON, LOGO_CLARO } from './logos.js';
import { CSS_TARJETA, logoSvg, tarjetaHtml, type Diseno, type Momento } from './diseno.js';

const FUENTES = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=Gabarito:wght@800&family=JetBrains+Mono:wght@600;700&display=swap" rel="stylesheet">';

const CSS = `
*{box-sizing:border-box}
html,body{margin:0}
body{background:#F3F6FC;color:#0B1533;font-family:Manrope,system-ui,-apple-system,sans-serif}
.cel{max-width:440px;margin:0 auto;min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;gap:16px;padding:18px max(20px,env(safe-area-inset-right)) 18px max(20px,env(safe-area-inset-left))}
@keyframes sube{from{opacity:0;transform:translateY(16px) scale(.985)}to{opacity:1;transform:none}}
@keyframes aparece{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes tiembla{0%,100%{transform:none}20%{transform:translateX(-9px)}40%{transform:translateX(7px)}60%{transform:translateX(-5px)}80%{transform:translateX(3px)}}
@keyframes vaiven{0%{stroke-dashoffset:60}50%{stroke-dashoffset:0}100%{stroke-dashoffset:-60}}
.sube{animation:sube .5s cubic-bezier(.2,.8,.2,1) both}
.aparece{animation:aparece .35s ease-out both}
.tiembla{animation:tiembla .38s ease both}
.local{display:flex;align-items:center;gap:10px}
.inicial{width:34px;height:34px;flex:none;line-height:0}.inicial svg{width:34px;height:34px;display:block}
.local b{font:700 15px Manrope,sans-serif}
.mono{font-family:'JetBrains Mono',ui-monospace,monospace}
.c-titulo{margin:0;font:800 26px/1.1 Gabarito,Manrope,sans-serif;color:#0B1533}
.c-texto{margin:0;font:400 14px/1.5 Manrope,sans-serif;color:#4B5878}
.c-texto b{color:#0B1533}
form{display:flex;flex-direction:column;gap:16px;margin:0}
.casillas{display:flex;flex-direction:column;gap:12px}
.fila-caja{display:flex;gap:12px;align-items:flex-start;font:500 13.5px/1.45 Manrope,sans-serif;color:#24304F;cursor:pointer}
.fila-caja input{appearance:none;-webkit-appearance:none;flex:none;margin:0;width:24px;height:24px;border-radius:7px;border:1.8px solid #A9B5CF;background:#fff;cursor:pointer;transition:background .15s,border-color .15s;display:grid;place-content:center}
.fila-caja input::after{content:"";width:12px;height:12px;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 22 22'%3E%3Cpath d='M5 11.5 L9.5 16 L17.5 6.5' fill='none' stroke='white' stroke-width='3.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/contain no-repeat;opacity:0;transition:opacity .15s}
.fila-caja input:checked{background:#2F6BFF;border-color:#2F6BFF}.fila-caja input:checked::after{opacity:1}
.fila-caja input:focus-visible{outline:2px solid #2F6BFF;outline-offset:3px}
.fila-caja.mal input{border-color:#C0264B;box-shadow:0 0 0 4px rgba(192,38,75,.15)}
.suave{color:#7A88A8;font-weight:500}
.cumple{display:flex;flex-direction:column;gap:8px}
.cumple>span{font:600 13px Manrope,sans-serif;color:#24304F}
.selectores{display:flex;gap:10px}
.selector{height:46px;border:1.5px solid #C9D3E8;border-radius:12px;background:#fff;padding:0 12px;font:500 16px Manrope,sans-serif;color:#0B1533;flex:1;min-width:0}
.selector:focus{outline:none;border-color:#2F6BFF;box-shadow:0 0 0 4px rgba(47,107,255,.2)}
.botones{display:flex;flex-direction:column;gap:10px;margin-top:2px}
.btn{display:flex;align-items:center;justify-content:center;gap:10px;height:52px;width:100%;border:0;border-radius:14px;font:600 15px Manrope,sans-serif;cursor:pointer;text-decoration:none;transition:transform .08s,background .2s}
.btn:active{transform:scale(.97)}
.b-wallet{background:#000;color:#fff}.b-wallet:hover{background:#1a1a1a}
.b-marca{background:linear-gradient(120deg,#0A1A4F 0%,#2F6BFF 60%);color:#fff;box-shadow:0 8px 22px rgba(47,107,255,.3)}
.vaiven{width:44px;height:16px;display:block}.vaiven path{fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;stroke-dasharray:60;animation:vaiven 1.2s cubic-bezier(.6,0,.4,1) infinite}
.falta{margin:0;font:600 12.5px Manrope,sans-serif;color:#C0264B;text-align:center}
.aviso-ok{display:flex;gap:12px;align-items:center;padding:12px 14px;border-radius:14px;background:#fff;box-shadow:0 8px 24px rgba(11,21,51,.08)}
.premio{display:flex;flex-direction:column;gap:4px;padding:14px;border-radius:14px;background:#fff;border:1.5px solid #2F6BFF}
.premio b{font:700 15px Manrope,sans-serif}.premio .clave{font:700 26px 'JetBrains Mono',monospace;letter-spacing:.2em;color:#2F6BFF}
.id-grande{font:700 34px 'JetBrains Mono',monospace;color:#0B1533;letter-spacing:.06em}
.otros{display:flex;flex-direction:column;gap:8px}
.otro{display:flex;justify-content:space-between;padding:12px 14px;border-radius:12px;background:#fff;font:500 14px Manrope,sans-serif}
.pie{margin-top:auto;display:flex;align-items:center;justify-content:center;gap:6px;padding-top:12px;font:500 11.5px Manrope,sans-serif;color:#7A88A8}
.logo-claro{height:15px;width:auto;display:block}
[hidden]{display:none!important}
@media (prefers-reduced-motion: reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;

const JS = `
(function(){
  var f = document.querySelector('form[data-aceptar]');
  if (!f) return;
  var caja = f.querySelector('input[name=acepta]'), bloque = f.querySelector('[data-terminos]'), falta = f.querySelector('[data-falta]');
  var golpe = 0;
  f.addEventListener('submit', function(ev){
    if (!caja.checked) {
      ev.preventDefault();
      bloque.classList.remove('tiembla'); void bloque.offsetWidth; bloque.classList.add('tiembla');
      bloque.querySelector('.fila-caja').classList.add('mal'); falta.hidden = false; caja.focus();
      return;
    }
    if (f.getAttribute('data-enviando')) { ev.preventDefault(); return; }
    f.setAttribute('data-enviando', '1');
    var b = ev.submitter; if (b) { b.setAttribute('aria-busy', 'true'); b.innerHTML = '<span style="display:flex" aria-label="Cargando"><svg class="vaiven" viewBox="0 0 44 16" aria-hidden="true"><path d="M3 11 C 10 3, 16 3, 21 9 S 33 15, 41 5"/></svg></span>'; }
  });
  caja.addEventListener('change', function(){ if (caja.checked) { bloque.querySelector('.fila-caja').classList.remove('mal'); falta.hidden = true; } });
  addEventListener('pageshow', function(ev){ if (ev.persisted) location.reload(); });
})();
`;

const TIC_SELLO = '<svg width="12" height="12" viewBox="0 0 22 22" aria-hidden="true"><path d="M5 11.5 L9.5 16 L17.5 6.5" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function pagina(titulo: string, diseno: Diseno | null, cuerpo: string): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="referrer" content="no-referrer"><meta name="theme-color" content="#F3F6FC"><link rel="icon" href="${FAVICON}"><title>${e(titulo)}</title>${FUENTES}<style>${CSS}${CSS_LOGO}${CSS_TARJETA}</style></head><body>
<main class="cel">
  ${diseno ? `<div class="local"><span class="inicial" aria-hidden="true">${logoSvg(diseno, 68)}</span><b>${e(diseno.nombre)}</b></div>` : `<div class="local" style="height:34px">${LOGO_CLARO.replace('class="logo-claro"', 'class="logo-claro" style="height:22px"')}</div>`}
  ${cuerpo}
  <div class="pie"><span>Funciona con</span>${LOGO_CLARO}</div>
</main><script>${JS}</script></body></html>`;
}

export interface ProgramaVista { nombre: string; meta: number; sellos: number; premio: string }

const DIAS = Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
  .map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');

export function paginaAceptar(o: {
  token: string; diseno: Diseno; negocio: string; nombre: string; codigo: string;
  programa: (ProgramaVista & { regalo: number }) | null; wallets: { apple: boolean; google: boolean }; error?: string;
}): string {
  const p = o.programa;
  const regalo = p?.regalo ?? 0;
  const bajada = p
    ? regalo > 0
      ? `${e(o.negocio)} te regala <b>${regalo} ${regalo === 1 ? 'sello' : 'sellos'}</b> por sumarte. Te ${p.meta - regalo === 1 ? 'falta 1' : `faltan ${Math.max(p.meta - regalo, 0)}`} para ${e(p.premio.toLowerCase())}.`
      : `Con ${p.meta} sellos te llevas ${e(p.premio.toLowerCase())}. Cada compra suma uno.`
    : `Guarda tu tarjeta de ${e(o.negocio)} en el teléfono.`;
  const botones = o.wallets.apple || o.wallets.google
    ? `${o.wallets.apple ? '<button type="submit" name="destino" value="apple" class="btn b-wallet">Agregar a Apple Wallet</button>' : ''}${o.wallets.google ? '<button type="submit" name="destino" value="google" class="btn b-wallet">Agregar a Google Wallet</button>' : ''}`
    : '<button type="submit" name="destino" value="" class="btn b-marca">Aceptar y ver mi tarjeta</button>';
  const momento: Momento = p ? { tipo: 'sellos', llenos: Math.min(regalo, p.meta), meta: p.meta, premio: p.premio } : { tipo: 'vacia' };
  return pagina(`Tarjeta de ${o.negocio}`, o.diseno, `
  <div class="sube" style="display:flex;justify-content:center">${tarjetaHtml(o.diseno, { cliente: o.nombre, codigo: o.codigo, momento })}</div>
  <div style="display:flex;flex-direction:column;gap:6px"><h1 class="c-titulo">Hola, ${e(o.nombre.split(' ')[0])}</h1><p class="c-texto">${bajada}</p></div>
  <form method="post" action="/tarjeta/${e(o.token)}/aceptar" data-aceptar novalidate>
    <div class="casillas ${o.error ? 'tiembla' : ''}" data-terminos>
      <label class="fila-caja ${o.error ? 'mal' : ''}"><input type="checkbox" name="acepta" value="si"><span>Acepto que ${e(o.negocio)} anote mis compras en esta tarjeta para darme sellos.</span></label>
      <label class="fila-caja"><input type="checkbox" name="marketing" value="si"><span>Quiero que me avisen ofertas en la tarjeta. <span class="suave">Opcional</span></span></label>
    </div>
    <div class="cumple"><span>¿Cuándo es tu cumpleaños? <span class="suave">Opcional, te llega un regalo esa semana</span></span>
      <div class="selectores"><select class="selector" name="cumple_dia" aria-label="Día"><option value="">Día</option>${DIAS}</select><select class="selector" name="cumple_mes" aria-label="Mes" style="flex:1.6"><option value="">Mes</option>${MESES}</select></div></div>
    <div class="botones">${botones}<p class="falta" data-falta ${o.error ? '' : 'hidden'} role="alert">${e(o.error || 'Marca que aceptas para agregar la tarjeta.')}</p></div>
  </form>`);
}

export function paginaTarjeta(o: {
  token: string; diseno: Diseno; momento: Momento; negocio: string; nombre: string; codigo: string; programas: (ProgramaVista & { premios_disponibles: number })[];
  premios: { premio: string; clave: string; vence_en: Date }[]; wallets: { apple: boolean; google: boolean }; recien: boolean;
}): string {
  // En la tarjeta va el programa donde más avanza; los demás quedan abajo.
  // El mismo orden que la wallet: primero donde va más avanzado.
  const ordenados = [...o.programas].sort((x, y) => Math.min(y.sellos, y.meta) / y.meta - Math.min(x.sellos, x.meta) / x.meta);
  const principal = ordenados[0] ?? null;
  const base = `/tarjeta/${e(o.token)}`;
  const premios = o.premios.map((p) => `<div class="premio aparece"><b>${e(p.premio)}</b><span class="c-texto">Muestra esta clave en la caja para canjearlo</span><span class="clave">${e(p.clave)}</span><span class="c-texto">Vence el ${new Date(p.vence_en).toLocaleDateString('es-CL', { timeZone: 'America/Santiago', day: 'numeric', month: 'long' })}</span></div>`).join('');
  const otros = ordenados.slice(1).map((p) => `<div class="otro"><span>${e(p.nombre)}</span><b>${Math.min(p.sellos, p.meta)} de ${p.meta}</b></div>`).join('');
  const wallets = `${o.wallets.apple ? `<a class="btn b-wallet" href="${base}/apple.pkpass">Agregar a Apple Wallet</a>` : ''}${o.wallets.google ? `<a class="btn b-wallet" href="${base}/google">Agregar a Google Wallet</a>` : ''}`;
  return pagina(`Tarjeta de ${o.negocio}`, o.diseno, `
  <div class="sube" style="display:flex;justify-content:center">${tarjetaHtml(o.diseno, { cliente: o.nombre, codigo: o.codigo, momento: o.momento, animar: o.recien })}</div>
  ${o.recien ? `<div class="aviso-ok sube" style="animation-delay:.5s"><span style="width:34px;height:34px;border-radius:50%;background:#2F6BFF;display:flex;align-items:center;justify-content:center;flex:none">${TIC_SELLO.replace('width="12" height="12"', 'width="18" height="18"')}</span><div style="display:flex;flex-direction:column"><b style="font:700 15px Manrope,sans-serif">Tu tarjeta está lista</b><span class="c-texto" style="font-size:13px">${principal && principal.sellos > 0 ? `Ya tienes ${principal.sellos} ${principal.sellos === 1 ? 'sello' : 'sellos'}.` : 'Tu primera compra suma el primer sello.'}</span></div></div>` : ''}
  ${premios}
  <div class="aparece" style="display:flex;flex-direction:column;gap:8px;animation-delay:${o.recien ? '.8s' : '0s'}">
    <h2 class="c-titulo" style="font-size:22px">Al pagar, di tu ID</h2>
    <div class="id-grande" aria-label="ID ${e(o.codigo)}">${e(o.codigo.slice(0, 3))} ${e(o.codigo.slice(3))}</div>
    <p class="c-texto">También puedes mostrar la tarjeta. Cada compra suma un sello y renueva el plazo de los que ya tienes.</p>
  </div>
  ${otros ? `<div class="otros">${otros}</div>` : ''}
  ${wallets ? `<div class="botones">${wallets}</div>` : ''}`);
}

export const paginaTarjetaNoExiste = () => pagina('Tarjeta', null, `<div class="aparece" style="display:flex;flex-direction:column;gap:10px">
  <h1 class="c-titulo" style="font-size:23px">Este enlace ya no sirve</h1>
  <p class="c-texto">No encontramos esta tarjeta. Pide en la caja que te la reenvíen; tus sellos siguen guardados.</p></div>`);
