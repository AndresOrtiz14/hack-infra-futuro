// "Tu tarjeta" con la forma D del lienzo, "La tarjeta manda": la tarjeta grande sobre un escenario oscuro, con su
// aurora moviéndose. Se toca una parte de la tarjeta y aparece al lado lo que se puede cambiar ahí; el color, el
// movimiento y el brillo van en la barra de abajo. Arriba se elige el momento y si se ve como en la web, Apple o Google.
import { e } from '../vistas.js';
import { CABECERAS, CODIGOS, CSS_TARJETA, ESTILOS, FONDOS, ICONOS, LETRAS, MAX_SELLOS_DIBUJADOS, MOVIMIENTOS, RELLENOS, aurora, paleta, type Diseno } from './diseno.js';
import { icono } from './panel.js';

export const ZONAS = {
  arriba: ['Arriba de la tarjeta', 'Tu logo y tu nombre: lo primero que se ve.'],
  sellos: ['Los sellos', 'Lo que más mira tu cliente.'],
  datos: ['Los datos', 'El nombre de tu cliente y su premio.'],
  codigo: ['El código', 'Lo que lee la caja para encontrar a tu cliente.'],
  reverso: ['El reverso', 'Lo que tu cliente lee al dar vuelta la tarjeta.'],
} as const;
export type Zona = keyof typeof ZONAS;

const COLORES = [['#4A2C1D', 'Café'], ['#1F4D3A', 'Verde botella'], ['#9E1B32', 'Rojo vino'], ['#151515', 'Negro'], ['#1D3FAF', 'Azul'], ['#5B2A86', 'Morado'], ['#C2185B', 'Frambuesa'], ['#EFE4D2', 'Crema']] as const;
const AYUDA_CODIGO = {
  qr: 'Un QR de puntos en el color de tu local. Se lee con la cámara o con un lector de QR.',
  barras: 'Barras finas para cajas con lector de barras.',
  ninguno: 'Sin código: el ID va en grande y tu cliente lo dice al pagar.',
} as const;
export const VISTAS = { juntando: 'Juntando', falta: 'Le falta uno', premio: 'Premio listo' } as const;
const CANALES_VISTA = { web: 'Web', apple: 'Apple', google: 'Google' } as const;

export const FUENTES_EDITOR = '<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=Gabarito:wght@800&family=JetBrains+Mono:wght@600;700&family=Montserrat:wght@800&family=Nunito:wght@800&family=Playfair+Display:wght@800&family=Lora:wght@700&family=Fraunces:wght@800&family=DM+Serif+Display&family=Bebas+Neue&family=Pacifico&family=Caveat:wght@700&display=swap" rel="stylesheet">';

export interface Elegido {
  nombre: string | null; color: string; icono: string; estilo: string; codigo: string; datos: string | null;
  cabecera: string; letra: string; negrita: boolean; mayusculas: boolean;
  logo_zoom: number | null; logo_x: number; logo_y: number; logo_relleno: string;
  movimiento: string; brillo: boolean; fondo: string;
}
export interface Programa { premio: string; meta: number; modo?: string; vigencia_sellos_dias?: number; ejemplo?: boolean }

/** Los tonos de la tarjeta como variables, para que las miniaturas del panel sigan al color elegido. */
export const variablesPaleta = (color: string, solido = false) => {
  const p = paleta(color, solido);
  const a = aurora(color, solido).tonos;
  return `--mf:${p.fondo};--mse:${p.sello};--mhu:${p.hueco};--mtx:${p.texto};--ma1:${a[0]};--ma2:${a[1]};--ma3:${a[2]};--ma4:${a[3]};--ma5:${a[4]}`;
};

/** El reverso, como lo muestra el teléfono: una lista blanca, en orden. */
export function reversoHtml(d: Diseno, programa: Programa): string {
  const meses = (dias = 180) => (dias % 30 === 0 ? `${dias / 30} ${dias === 30 ? 'mes' : 'meses'}` : `${dias} días`);
  const filas: [string, string, boolean?][] = [
    ['Cómo funciona', `Di tu ID 482 913 al pagar. Cada ${programa.modo === 'por_unidad' ? 'producto' : 'compra'} suma 1 sello y con ${programa.meta} te llevas ${programa.premio}. Tus sellos duran ${meses(programa.vigencia_sellos_dias)} desde tu última compra.`],
    ...(d.datos ? [[d.nombre, d.datos, true] as [string, string, boolean]] : [[d.nombre, 'Aquí van tu dirección, tu horario y tus redes. Escríbelos en el panel de al lado.', true] as [string, string, boolean]]),
    ['Tu tarjeta en la web', '<a>Ver mis sellos y premios</a>'],
    ['Tus datos', `${e(d.nombre)} anota tus compras para darte sellos. Puedes dejar de recibir ofertas cuando quieras.`],
    ['Funciona con', 'LoyalGrowth'],
  ];
  return `<div class="rev" role="img" aria-label="Reverso de la tarjeta">${filas.map(([t, v, tuyo], i) => `<div class="rev-f${tuyo ? ' tuyo' : ''}"><span>${e(t)}</span><p>${i === 0 || i === 2 || i === 3 ? v : e(v).replace(/\n/g, '<br>')}</p></div>`).join('')}</div>`;
}

const opcion = (nombre: string, valor: string, elegido: string, dentro: string, clase = 'chip') =>
  `<label class="${clase}"><input type="radio" name="${nombre}" value="${valor}"${valor === elegido ? ' checked' : ''}><span>${dentro}</span></label>`;
const casilla = (nombre: string, si: boolean, dentro: string) =>
  `<label class="chip"><input type="checkbox" name="${nombre}" value="si"${si ? ' checked' : ''}><span>${dentro}</span></label>`;
const iconoSello = (k: keyof typeof ICONOS, t = 16) => icono(ICONOS[k][1], t);
const mini = (dentro: string, estilo = '') => `<span class="mini" style="${estilo}">${dentro}</span>`;
const sellosMini = (estilo: string) => estilo === 'barra'
  ? mini(`<span class="mbarra">${Array.from({ length: 8 }, (_, i) => `<i class="${i < 3 ? 'l' : ''}"></i>`).join('')}</span>`)
  : mini(`<span class="mgrid ${estilo}">${Array.from({ length: 8 }, (_, i) => `<i class="${i < 3 ? 'l' : ''}"></i>`).join('')}</span>`);
const degradado = (color: string) => { const a = aurora(color).tonos; return `linear-gradient(135deg,${a[0]},${a[2]} 50%,${a[4]})`; };
const segmento = (atrib: string, etiqueta: string, ops: Record<string, string>, primero: string) =>
  `<div class="seg" role="group" aria-label="${etiqueta}"><span class="pas" aria-hidden="true"></span>${Object.entries(ops).map(([k, t]) => `<button type="button" ${atrib}="${k}" aria-pressed="${k === primero}">${t}</button>`).join('')}</div>`;

export function paginaEditorTarjeta(o: {
  ruta: string; local: string; elegido: Elegido; d: Diseno; logo: string | null; programa: Programa; carta: string;
  aviso?: string; error?: string; guardado?: boolean;
}): { cuerpo: string; cabeza: string } {
  const { ruta, elegido: x, d, programa } = o;
  const p = (z: Zona, dentro: string) => `<section class="zp" data-zp="${z}" aria-labelledby="zt-${z}"><header class="zp-cab"><small>Editando</small><h2 id="zt-${z}">${ZONAS[z][0]}</h2><p>${ZONAS[z][1]}</p></header><div class="zp-c">${dentro}</div></section>`;
  const campo = (titulo: string, dentro: string, ayuda = '', atrib = '') => `<div class="campo"${atrib}><span class="lab">${titulo}</span>${dentro}${ayuda ? `<p class="ayuda">${ayuda}</p>` : ''}</div>`;
  const muchos = programa.meta > MAX_SELLOS_DIBUJADOS;
  const notaPrograma = programa.ejemplo
    ? '<div class="nota">Todavía no tienes un programa activo: la meta y el premio son de ejemplo. <a href="AJUSTES">Crear el programa</a></div>'
    : `<div class="nota"><span>${programa.meta} sellos para ${e(programa.premio)}</span><a href="AJUSTES">Cambiar en el programa</a></div>`;

  const arriba = p('arriba', `
    ${campo('Nombre en la tarjeta', `<input class="txt" id="pz-nombre" name="nombre" maxlength="24" value="${e(x.nombre ?? '')}" placeholder="${e(o.local)}" autocomplete="off" aria-label="Nombre en la tarjeta">`, 'Si lo dejas vacío, va el nombre de tu local. Hasta 24 letras.')}
    ${campo('Qué va arriba', `<div class="tiles">${Object.entries(CABECERAS).map(([k, t]) => opcion('cabecera', k, x.cabecera, `${mini(k === 'logo_nombre' ? '<b class="mlogo"></b><i class="mlinea"></i>' : k === 'logo' ? '<b class="mlogo ancho"></b>' : '<i class="mlinea larga"></i>', 'justify-content:flex-start;padding:0 10px')}<small>${t}</small>`, 'tile')).join('')}</div>`)}
    <p class="ayuda" data-ayuda-cab="logo_nombre"${x.cabecera === 'logo_nombre' ? '' : ' hidden'}>Tu logo en su cuadrado, encuadrado como quieras, y el nombre al lado con tu letra.</p>
    <p class="ayuda" data-ayuda-cab="logo"${x.cabecera === 'logo' ? '' : ' hidden'}>Tu logo entero, sin recortar, en todo el espacio de arriba. Ideal si tu logo ya trae el nombre. Con fondo blanco lleva una placa blanca detrás.</p>
    <p class="ayuda" data-ayuda-cab="nombre"${x.cabecera === 'nombre' ? '' : ' hidden'}>Tu nombre escrito con la letra que elijas, usando todo el espacio.</p>
    ${campo('Logo', `
      <div class="enc" data-encuadre${o.logo ? '' : ' hidden'}>
        <div class="marco${x.cabecera === 'logo_nombre' ? '' : ' apagado'}" data-marco tabindex="0" role="application" aria-label="Encuadre del logo: arrastra o usa las flechas para moverlo" style="background:${x.logo_relleno === 'tarjeta' ? e(paleta(x.color, x.fondo === 'liso').fondo) : '#fff'}"><img data-marco-img src="${o.logo ? `${ruta}/logo.img?v=${Date.now()}` : ''}" alt="" draggable="false"></div>
        <div class="enc-ctl">
          <label class="rango${x.cabecera === 'logo_nombre' ? '' : ' apagado'}" data-zoom-caja><span>Tamaño</span><input type="range" min="0.05" max="4" step="0.01" value="1" data-zoom aria-label="Tamaño del logo"></label>
          <p class="ayuda" data-ayuda-marco>${x.cabecera === 'logo_nombre' ? 'Arrastra el logo para elegir qué parte se ve.' : 'El encuadre se usa en <b>Logo y nombre</b>. Con las otras opciones el logo va entero.'}</p>
          <div class="fila">${Object.entries(RELLENOS).map(([k, v]) => opcion('logo_relleno', k, x.logo_relleno, `Fondo ${v.toLowerCase()}`)).join('')}</div>
          <div class="fila"><label class="b2">Cambiar logo<input type="file" accept="image/png,image/jpeg" data-logo></label><button type="button" class="b2" data-entero>Verlo entero</button><button type="submit" class="b2 rosa" formaction="${ruta}/logo/quitar" data-quitar>Quitar</button></div>
        </div>
      </div>
      <div class="sinlogo" data-sinlogo${o.logo ? ' hidden' : ''}><label class="b2 grande">${icono('M12 16V5M7 10l5-5 5 5M5 19h14', 18)}Subir logo<input type="file" accept="image/png,image/jpeg" data-logo></label><p class="ayuda">PNG o JPG, de cualquier forma. Después lo encuadras.</p></div>
      <input type="hidden" name="logo_zoom" value="${x.logo_zoom ?? ''}"><input type="hidden" name="logo_x" value="${x.logo_x}"><input type="hidden" name="logo_y" value="${x.logo_y}">
      <p class="mal" data-logo-mal hidden role="alert"></p>`)}
    ${campo('Letra del nombre', `<div class="letras">${Object.entries(LETRAS).map(([k, l]) => opcion('letra', k, x.letra, `<b style="font-family:'${l.css}'">Aa</b><small>${l.nombre}</small>`, 'letra')).join('')}</div>
      <div class="fila">${casilla('negrita', x.negrita, '<b>Gruesa</b>')}${casilla('mayusculas', x.mayusculas, 'MAYÚSCULAS')}</div>`,
      'Vitrina, Titular y Letrero tienen un solo grosor. Los demás textos de la tarjeta usan la letra del teléfono: Apple y Google no dejan cambiarla.')}`);

  const sellos = p('sellos', `
    ${campo('Ícono del sello', `<div class="fila">${Object.entries(ICONOS).map(([k, [n]]) => opcion('icono', k, x.icono, `${iconoSello(k as keyof typeof ICONOS)}${n}`)).join('')}</div>`)}
    ${campo('Estilo', `<div class="tiles">${Object.entries(ESTILOS).map(([k, t]) => opcion('estilo', k, x.estilo, `${sellosMini(k)}<small>${t}</small>`, 'tile')).join('')}</div>`,
      muchos ? `Tu programa pide ${programa.meta} sellos y no caben en dos filas: se dibujan como barra.` : 'Sobre 12 sellos se dibujan como barra, para que siempre quepan.')}
    ${notaPrograma}`);

  const datos = p('datos', `
    <p class="texto">Estos datos los pone la tarjeta sola, para que siempre digan la verdad: el nombre de tu cliente, su ID y el premio que va juntando.</p>
    <ul class="lista"><li><b>Nombre</b> el que anotó la caja al inscribirlo.</li><li><b>Te falta</b> aparece cuando le falta un sello, en vez del ID.</li><li><b>Premio</b> el de tu programa.</li></ul>
    ${notaPrograma}`);

  const codigo = p('codigo', `
    ${campo('Tipo de código', `<div class="tiles">${Object.entries(CODIGOS).map(([k, t]) => opcion('codigo', k, x.codigo, `${mini(k === 'barras' ? '<span class="mbarras"></span>' : k === 'qr' ? '<span class="mqr"></span>' : '<span class="mdicta">482 913</span>', 'background:#fff;box-shadow:inset 0 0 0 1px #E3E8F3')}<small>${t}</small>`, 'tile')).join('')}</div>`)}
    ${Object.entries(AYUDA_CODIGO).map(([k, v]) => `<p class="ayuda" data-ayuda-cod="${k}"${k === x.codigo ? '' : ' hidden'}>${v}</p>`).join('')}
    <p class="ayuda">El ID de 6 dígitos siempre aparece escrito: la caja también lo puede digitar. En la wallet el código lo dibuja Apple o Google, en negro.</p>`);

  const reverso = p('reverso', `
    ${campo('Tus datos', `<textarea class="txt area" name="datos" maxlength="150" rows="4" placeholder="Barros Arana 845, Concepción · Lunes a sábado de 8:00 a 20:00 · @tulocal" aria-label="Tus datos al reverso">${e(x.datos ?? '')}</textarea><span class="cuenta" data-cuenta aria-live="polite"></span>`,
      'Dirección, horario y redes. Hasta 150 letras.')}
    <p class="ayuda">Lo demás del reverso lo arma la tarjeta sola: cómo funciona tu programa, el enlace a la web y lo que tu cliente aceptó.</p>`);

  const rotulos = (['arriba', 'sellos', 'datos', 'codigo'] as const).map((z) => `<button type="button" class="rot" data-rot="${z}">${{ arriba: 'Arriba', sellos: 'Sellos', datos: 'Datos', codigo: 'Código' }[z]}</button>`).join('');
  const avisoHtml = o.error
    ? `<div class="aviso mal" role="alert">${icono('M12 8v5M12 16.5v.5M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z', 18)}${e(o.error)}</div>`
    : o.aviso ? `<div class="aviso" role="status" data-aviso>${icono('M5 12.5l4.5 4.5L19 7.5', 18)}${e(o.aviso)}</div>` : '';
  const propio = !COLORES.some(([c]) => c.toLowerCase() === x.color.toLowerCase());

  const cuerpo = `<form class="ed${x.fondo === 'liso' ? ' solido' : ''}" method="post" action="${ruta}" data-editor data-zona="" data-vista-url="${ruta}/vista" data-subir-url="${ruta}/logo" data-logo-url="${ruta}/logo.img"${o.guardado ? ' data-guardado' : ''} style="${variablesPaleta(x.color, x.fondo === 'liso')}" novalidate>
  <header class="ed-cab">
    <div class="ed-tit"><h1>Tu tarjeta</h1><p data-pista>Toca una parte de la tarjeta para cambiarla. El color se cambia abajo.</p></div>
    <div class="ed-acc"><span class="pend" data-pend><i></i><span>Todo guardado</span></span><button type="button" class="b2" data-descartar hidden>Descartar</button><button class="b1" data-guardar><span class="g1"><span class="largo">Guardar y mandar a los teléfonos</span><span class="corto">Guardar</span></span><span class="g2" aria-hidden="true"><svg class="onda" viewBox="0 0 44 16"><path d="M3 11 C 10 3, 16 3, 21 9 S 33 15, 41 5"/></svg></span><span class="g3" aria-hidden="true">${icono('M5 12.5l4.5 4.5L19 7.5', 15)}Guardado</span></button></div>
  </header>
  ${avisoHtml}
  <section class="esc" aria-label="Tu tarjeta">
    <div class="esc-top">
      ${segmento('data-vista', 'Momento de la tarjeta', VISTAS, 'juntando')}
      <div class="esc-der">${segmento('data-canal', 'Dónde se ve', CANALES_VISTA, 'web')}<button type="button" class="b3" data-vuelta>${icono('M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5', 16)}<span>Dar vuelta</span></button></div>
    </div>
    <div class="escena">
      <div class="rotulos" aria-hidden="true">${rotulos}</div>
      <div class="carta" data-carta aria-live="polite">${o.carta}</div>
      <div class="dorso" data-dorso hidden>${reversoHtml(d, programa)}</div>
      <p class="canal-nota" data-canal-nota hidden>En la wallet la aurora queda quieta, sin movimiento, y el código lo dibuja la wallet en negro.</p>
    </div>
    <div class="esc-barra">
      <div class="muestras" role="group" aria-label="Color de la tarjeta">${COLORES.map(([hex, nombre]) => `<button type="button" class="mues" data-color="${hex}" style="background:${degradado(hex)};--c:${hex}" aria-label="${nombre}" title="${nombre}" aria-pressed="false"></button>`).join('')}<label class="mues otro${propio ? ' propio' : ''}" title="Otro color"><input type="color" name="color" value="${e(x.color.toLowerCase())}" aria-label="Elegir otro color">${icono('M12 5v14M5 12h14', 16)}</label></div>
      <span class="sep" aria-hidden="true"></span>
      <div class="bloque"><span class="lab">Fondo</span><div class="seg radios" role="radiogroup" aria-label="Fondo de la tarjeta">${Object.entries(FONDOS).map(([k, t]) => `<label><input type="radio" name="fondo" value="${k}"${k === x.fondo ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
      <span class="sep" aria-hidden="true"></span>
      <div class="bloque"><span class="lab">Movimiento</span><div class="seg radios" role="radiogroup" aria-label="Movimiento de la aurora">${Object.entries(MOVIMIENTOS).map(([k, t]) => `<label><input type="radio" name="movimiento" value="${k}"${k === x.movimiento ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
      <span class="sep" aria-hidden="true"></span>
      <label class="bloque"><span class="lab">Brillo</span><input type="checkbox" class="sw" name="brillo" value="si" role="switch"${x.brillo ? ' checked' : ''} aria-label="Brillo de la aurora"></label>
    </div>
    <aside class="insp" aria-label="Editar la parte elegida">
      <span class="asa" aria-hidden="true"></span>
      <button type="button" class="cerrar" data-cerrar aria-label="Cerrar">${icono('M6 6l12 12M18 6 6 18', 18)}</button>
      <div class="insp-c">${arriba}${sellos}${datos}${codigo}${reverso}</div>
    </aside>
  </section>
</form>`.replaceAll('href="AJUSTES"', `href="${ruta.replace(/\/tarjeta$/, '/ajustes')}"`);

  return { cuerpo, cabeza: `${FUENTES_EDITOR}<style>${CSS}</style><script>addEventListener('DOMContentLoaded',function(){${JS}})</script>` };
}

const CSS = `
.principal{min-width:0;display:flex;flex-direction:column}
.ed{flex:1;display:flex;flex-direction:column;gap:16px;margin:0;padding:24px 28px 28px;min-height:100vh;min-height:100dvh}
.ed-cab{display:flex;align-items:flex-end;justify-content:space-between;gap:20px;flex-wrap:wrap}
.ed-tit h1{margin:0;font:800 30px/1.1 Gabarito,Manrope,sans-serif;color:#0B1533}.ed-tit p{margin:6px 0 0;font-size:14px;color:#4B5878}
.ed-acc{display:flex;align-items:center;gap:10px}
.aviso{align-self:flex-start;display:flex;gap:10px;align-items:center;padding:10px 14px;border-radius:12px;background:#fff;box-shadow:0 8px 24px rgba(11,21,51,.08);font-weight:600;font-size:13.5px;color:#1F7A4D}
.aviso.mal{color:#C0264B}
/* El escenario oscuro: la tarjeta manda */
.esc{position:relative;flex:1;min-height:max(620px,calc(100dvh - 150px));border-radius:26px;overflow:hidden;background:#0B1020;display:flex;flex-direction:column;isolation:isolate}
.esc::before{content:"";position:absolute;inset:0;z-index:-1;background:radial-gradient(50% 60% at 50% 45%,rgba(47,107,255,.25),transparent 70%)}
.esc-top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:18px 20px 0}
.esc-der{display:flex;align-items:center;gap:10px}
.seg{position:relative;display:inline-flex;padding:3px;border-radius:11px;background:rgba(255,255,255,.1);gap:2px}
.seg button,.seg.radios label>span{height:30px;padding:0 12px;border:0;border-radius:8px;background:none;font:700 12.5px Manrope,sans-serif;color:#CFE0FF;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center}
.seg button[aria-pressed=true]{background:#fff;color:#0B1533;box-shadow:0 1px 3px rgba(0,0,0,.2)}
.seg .pas{display:none}
.con-js .seg button{position:relative;z-index:1;transition:color .2s}.con-js .seg button[aria-pressed=true]{background:none;box-shadow:none}
.con-js .seg .pas{display:block;position:absolute;top:3px;bottom:3px;left:0;border-radius:8px;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.2);transition:transform .28s cubic-bezier(.2,.8,.2,1),width .28s cubic-bezier(.2,.8,.2,1)}
.seg.radios label{position:relative;margin:0}.seg.radios input{position:absolute;inset:0;opacity:0;margin:0;cursor:pointer}
.seg.radios input:checked+span{background:#fff;color:#0B1533;box-shadow:0 1px 3px rgba(0,0,0,.2)}
.seg.radios input:focus-visible+span,.seg button:focus-visible{outline:2px solid #8FB0FF;outline-offset:2px}
.b3{height:36px;padding:0 13px;border-radius:11px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);font:700 12.5px Manrope,sans-serif;color:#CFE0FF;cursor:pointer;display:inline-flex;align-items:center;gap:7px;white-space:nowrap}
.b3:hover{background:rgba(255,255,255,.12);color:#fff}
.escena{position:relative;flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:18px 20px;transition:transform .42s cubic-bezier(.2,.8,.2,1)}
.carta,.dorso{zoom:1.25;width:358px}
.carta{position:relative}.carta .viejo{position:absolute;inset:0;pointer-events:none}
.carta .lgt{cursor:pointer}
.carta .lgt>div{position:relative}
.carta .lgt>div::after{content:"";position:absolute;inset:3px;border-radius:10px;border:1.5px dashed rgba(255,255,255,0);transition:border-color .15s;pointer-events:none}
.carta .lgt:hover>div::after{border-color:rgba(255,255,255,.3)}
.carta .lgt>div:hover::after{border-color:rgba(255,255,255,.75)}
[data-zona=arriba] .carta .lgt-cab::after,[data-zona=sellos] .carta .lgt-franja::after,[data-zona=datos] .carta .lgt-campos::after,[data-zona=codigo] .carta .lgt-cod::after{border:2px solid #fff!important;box-shadow:0 0 0 3px rgba(143,176,255,.55);inset:2px}
.carta .lgt>div.late::after{animation:late .6s ease-out}
@keyframes late{0%{box-shadow:0 0 0 0 rgba(143,176,255,.7)}35%{box-shadow:0 0 0 10px rgba(143,176,255,.25)}100%{box-shadow:0 0 0 3px rgba(143,176,255,.55)}}
.carta.cargando{opacity:.75;transition:opacity .15s}
.canal-nota{margin:0;max-width:440px;text-align:center;font-size:12.5px;color:#A9C2FF}
.rotulos{position:absolute;inset:0;pointer-events:none}
.rot{position:absolute;transform:translateY(-50%);display:flex;align-items:center;gap:8px;border:0;background:none;padding:4px 0;font:700 12.5px Manrope,sans-serif;color:#7A88A8;cursor:pointer;pointer-events:auto;white-space:nowrap}
.rot::after{content:"";width:20px;height:1.5px;background:#34405F}
.rot.si{color:#8FB0FF}.rot.si::after{background:#8FB0FF}
.rot:hover{color:#fff}
.rev{width:358px;border-radius:15px;background:#fff;box-shadow:0 18px 40px rgba(0,0,0,.35);overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,Manrope,sans-serif}
.rev-f{padding:11px 15px;border-bottom:1px solid #EEF0F4}.rev-f:last-child{border:0}
.rev-f span{font-weight:600;font-size:10.5px;letter-spacing:.04em;text-transform:uppercase;color:#8E8E93}
.rev-f p{margin:3px 0 0;font-size:14px;line-height:1.38;color:#000}.rev-f a{color:#0A84FF}
.rev-f.tuyo{background:#F2F6FF;box-shadow:inset 3px 0 0 #2F6BFF}
/* La barra de abajo: color, movimiento y brillo */
.esc-barra{align-self:center;display:flex;align-items:center;flex-wrap:wrap;justify-content:center;gap:12px 14px;margin:0 16px 20px;padding:10px 14px;border-radius:20px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);transition:margin .42s cubic-bezier(.2,.8,.2,1)}
.esc-barra .sep{width:1px;height:28px;background:rgba(255,255,255,.18)}
.esc-barra .lab{color:#A9C2FF}
.bloque{display:flex;align-items:center;gap:10px;margin:0}
.muestras{display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:center}
.mues{position:relative;width:30px;height:30px;border-radius:50%;border:0;padding:0;margin:0;cursor:pointer;box-shadow:inset 0 0 0 1px rgba(255,255,255,.18);transition:transform .1s;display:inline-flex;align-items:center;justify-content:center;flex:none}
.mues:active{transform:scale(.92)}.mues[aria-pressed=true]{box-shadow:0 0 0 2.5px #0B1020,0 0 0 4.5px #fff}
.mues.otro{background:rgba(255,255,255,.1);color:#CFE0FF;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.3)}
.mues.otro input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;margin:0;padding:0;border:0}
.mues.otro:focus-within{outline:2px solid #8FB0FF;outline-offset:3px}
.ed.solido .mues:not(.otro){background:var(--c)!important}
.mues.otro.propio{background:linear-gradient(135deg,var(--ma1),var(--ma3) 50%,var(--ma5));box-shadow:0 0 0 2.5px #0B1020,0 0 0 4.5px #fff}.mues.otro.propio svg{display:none}.ed.solido .mues.otro.propio{background:var(--ma3)}
.sw{appearance:none;-webkit-appearance:none;width:44px;height:26px;border-radius:99px;background:rgba(255,255,255,.22);position:relative;flex:none;margin:0;cursor:pointer;transition:background .2s}
.sw::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.3);transition:transform .2s cubic-bezier(.2,.8,.2,1)}
.sw:checked{background:#2F6BFF}.sw:checked::after{transform:translateX(18px)}
.sw:focus-visible{outline:2px solid #8FB0FF;outline-offset:3px}
/* El panel de la parte elegida: aparece al costado y la tarjeta se corre para dejarle sitio */
.insp{position:absolute;top:66px;right:16px;bottom:16px;width:372px;display:flex;flex-direction:column;border-radius:20px;background:#fff;box-shadow:0 24px 60px rgba(0,0,0,.4);overflow:hidden;z-index:5;transition:transform .42s cubic-bezier(.2,.8,.2,1),opacity .25s}
.con-js[data-zona=""] .insp{transform:translateX(calc(100% + 30px));opacity:0;pointer-events:none;visibility:hidden;transition:transform .42s cubic-bezier(.2,.8,.2,1),opacity .25s,visibility 0s .42s}
.con-js:not([data-zona=""]) .escena{transform:translateX(-196px)}
.con-js:not([data-zona=""]) .esc-barra{margin-right:404px}
.con-js:not([data-zona=""]) .esc-barra{gap:12px 10px;padding:10px 12px}.con-js:not([data-zona=""]) .esc-barra .sep{display:none}.con-js:not([data-zona=""]) .muestras{gap:6px}
.asa{display:none}
.cerrar{position:absolute;top:14px;right:14px;z-index:3;width:34px;height:34px;border-radius:10px;border:0;background:#F3F6FC;color:#4B5878;cursor:pointer;display:flex;align-items:center;justify-content:center}
.cerrar:hover{background:#E6EBF5;color:#0B1533}
.insp-c{flex:1;overflow-y:auto;overscroll-behavior:contain}
.zp-cab{padding:20px 60px 14px 22px;border-bottom:1px solid #EEF1F7;position:sticky;top:0;background:#fff;z-index:2}
.zp-cab small{font:700 11px Manrope,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#2F6BFF}
.zp-cab h2{margin:4px 0 2px;font:800 21px Gabarito,Manrope,sans-serif;color:#0B1533}.zp-cab p{margin:0;font-size:13px;color:#7A88A8}
.zp-c{padding:18px 22px 24px;display:flex;flex-direction:column;gap:20px;color:#0B1533}
.con-js .zp{display:none;animation:zpEntra .24s cubic-bezier(.2,.8,.2,1)}
@keyframes zpEntra{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
${Object.keys(ZONAS).map((z) => `.con-js[data-zona=${z}] .zp[data-zp=${z}]`).join(',')}{display:block}
.ed:not(.con-js) .insp{position:static;width:auto;margin:0 16px 16px}
.campo{display:flex;flex-direction:column;gap:8px;min-width:0}
.lab{font:700 11px Manrope,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#5D6A8A}
.ayuda{margin:0;font-size:12.5px;line-height:1.45;color:#7A88A8}.ayuda b{color:#4B5878}
.texto{margin:0;font-size:14px;line-height:1.5;color:#24304F}
.lista{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px}.lista li{font-size:13.5px;color:#4B5878;line-height:1.45}.lista b{color:#0B1533;margin-right:4px}
.txt{display:block;width:100%;height:42px;border:1.5px solid #D6DDEB;border-radius:11px;padding:0 12px;font:500 15px Manrope,sans-serif;color:#0B1533;background:#fff;margin:0}
.txt.area{height:auto;min-height:92px;padding:10px 12px;resize:vertical;line-height:1.45}
.txt:focus{outline:none;border-color:#2F6BFF;box-shadow:0 0 0 4px rgba(47,107,255,.18)}
.cuenta{align-self:flex-end;font-size:12px;color:#7A88A8;margin-top:-4px}
.fila{display:flex;flex-wrap:wrap;gap:6px}
.chip,.tile,.letra{position:relative;margin:0;display:block}
.chip input,.tile input,.letra input{position:absolute;opacity:0;inset:0;margin:0;cursor:pointer;width:100%;height:100%}
.chip>span{height:34px;padding:0 12px;border-radius:999px;border:1.5px solid #D6DDEB;background:#fff;font:600 13px Manrope,sans-serif;color:#24304F;display:inline-flex;align-items:center;gap:7px;transition:background .15s,border-color .15s,color .15s}
.chip>input:checked+span{background:#0B1533;border-color:#0B1533;color:#fff}
.chip:hover input:not(:checked)+span,.tile:hover input:not(:checked)+span,.letra:hover input:not(:checked)+span{border-color:#A9B5CF}
.chip input:focus-visible+span,.tile input:focus-visible+span,.letra input:focus-visible+span{outline:2px solid #2F6BFF;outline-offset:2px}
.tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.tile>span{position:relative;border-radius:12px;border:1.5px solid #D6DDEB;background:#fff;padding:8px;display:flex;flex-direction:column;gap:7px;transition:border-color .15s,background .15s}
.tile small{font:700 12px Manrope,sans-serif;color:#24304F;text-align:center}
.tile>span,.chip>span,.letra>span{will-change:transform}
.tile:active>span,.chip:active>span,.letra:active>span{transform:scale(.95);transition:transform .08s}
.tile input:checked+span::after{content:"";position:absolute;top:-7px;right:-7px;width:20px;height:20px;border-radius:50%;background:#2F6BFF url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5' fill='none' stroke='white' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/12px no-repeat;box-shadow:0 0 0 2px #fff;animation:chk .3s cubic-bezier(.3,1.6,.5,1)}
@keyframes chk{from{transform:scale(0)}to{transform:none}}
.tile input:checked+span,.letra input:checked+span{border-color:#2F6BFF;background:#F2F6FF;box-shadow:0 0 0 3px rgba(47,107,255,.15)}
.mini{height:44px;border-radius:8px;background:linear-gradient(115deg,var(--ma1),var(--ma2) 30%,var(--ma3) 55%,var(--ma4) 78%,var(--ma5));display:flex;align-items:center;justify-content:center;gap:6px;overflow:hidden;position:relative}
.mini .mlogo{width:22px;height:22px;border-radius:6px;background:#fff;flex:none}.mini .mlogo.ancho{width:64px;height:20px;border-radius:5px}
.mini .mlinea{height:7px;width:46px;border-radius:9px;background:var(--mtx);opacity:.85}.mini .mlinea.larga{width:78px;height:9px}
.mgrid{display:grid;grid-template-columns:repeat(4,auto);gap:4px 6px}.mgrid i{width:12px;height:12px;border-radius:50%;box-shadow:inset 0 0 0 1.3px var(--mhu)}
.mgrid i.l{background:var(--mse);box-shadow:none}
.mgrid.timbres i{width:14px;height:14px;box-shadow:inset 0 0 0 1px var(--mhu)}.mgrid.timbres i.l{background:none;box-shadow:inset 0 0 0 1.5px var(--mse),inset 0 0 0 3px transparent,inset 0 0 0 4px var(--mse)}
.mbarra{display:flex;gap:3px;width:80%}.mbarra i{flex:1;height:5px;border-radius:9px;background:var(--mhu)}.mbarra i.l{background:var(--mse)}
.mbarras{width:62%;height:24px;background:repeating-linear-gradient(90deg,#111 0 2px,#fff 2px 4px,#111 4px 7px,#fff 7px 8px,#111 8px 9px,#fff 9px 12px)}
.mqr{width:26px;height:26px;background:conic-gradient(from 90deg at 2px 2px,#111 25%,#fff 0) 0 0/6px 6px;outline:2.5px solid #111;outline-offset:-2.5px}
.mdicta{font:700 11px Manrope,sans-serif;color:#4B5878}
.letras{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:7px}
.letra>span{height:60px;border-radius:12px;border:1.5px solid #D6DDEB;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;transition:border-color .15s,background .15s}
.letra b{font-size:21px;font-weight:800;line-height:1;color:#0B1533}.letra small{font:600 10.5px Manrope,sans-serif;color:#5D6A8A;white-space:nowrap}
.nota{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 14px;border-radius:12px;background:#F3F6FC;font-size:13px;color:#24304F}
.nota span{font-weight:700}.nota a{font-weight:700;font-size:12.5px;color:#2F6BFF;white-space:nowrap;text-decoration:none}
.enc{display:flex;gap:14px;align-items:flex-start}
.marco{position:relative;width:118px;height:118px;flex:none;border-radius:23%;overflow:hidden;cursor:grab;touch-action:none;box-shadow:0 0 0 1px rgba(11,21,51,.12),0 6px 18px rgba(11,21,51,.10);user-select:none}
.marco:active{cursor:grabbing}.marco:focus-visible{outline:2px solid #2F6BFF;outline-offset:3px}
.marco.subiendo::after{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 30%,rgba(47,107,255,.22) 50%,transparent 70%);background-size:200% 100%;animation:bri 1s linear infinite}
@keyframes bri{from{background-position:150% 0}to{background-position:-50% 0}}
.marco img.cae{animation:cae .45s cubic-bezier(.3,1.5,.5,1)}
@keyframes cae{from{transform:scale(1.3);opacity:0}to{transform:none;opacity:1}}
.marco img{position:absolute;max-width:none;pointer-events:none;-webkit-user-drag:none}
.apagado{opacity:.45;pointer-events:none}
.enc-ctl{display:flex;flex-direction:column;gap:9px;min-width:0;flex:1}
.rango{display:flex;align-items:center;gap:10px;margin:0;font:600 13px Manrope,sans-serif;color:#24304F}.rango input{flex:1;min-width:0;accent-color:#2F6BFF;margin:0}
.sinlogo{display:flex;flex-direction:column;gap:8px;align-items:flex-start}
.b2{height:34px;padding:0 12px;border-radius:10px;border:1.5px solid #D6DDEB;background:#fff;font:600 13px Manrope,sans-serif;color:#24304F;cursor:pointer;display:inline-flex;align-items:center;gap:7px;margin:0;white-space:nowrap}
.b2:hover{border-color:#A9B5CF}.b2.rosa{color:#C0264B}.b2 input{display:none}.b2.grande{height:44px;padding:0 16px;font-size:14px}
.mal{margin:0;font:600 12.5px Manrope,sans-serif;color:#C0264B}
.pend{display:flex;align-items:center;gap:8px;font-weight:600;font-size:13.5px;color:#4B5878;min-width:0}
.pend i{width:8px;height:8px;border-radius:50%;background:#1F9D60;flex:none;transition:background .3s}
.pend i.pop{animation:pop .4s cubic-bezier(.3,1.8,.5,1)}
@keyframes pop{0%{transform:scale(0)}60%{transform:scale(1.8)}100%{transform:none}}
.pend>span.sube{animation:sube .22s cubic-bezier(.2,.8,.2,1)}
@keyframes sube{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:none}}.pend.sucio i{background:#FFB547}
.b1{height:44px;min-width:120px;padding:0 18px;border:0;border-radius:12px;background:linear-gradient(120deg,#0A1A4F 0%,#2F6BFF 60%);color:#fff;font:700 14px Manrope,sans-serif;cursor:pointer;box-shadow:0 8px 20px rgba(47,107,255,.28);transition:transform .08s,opacity .15s,background .3s;display:grid;place-items:center;white-space:nowrap}
.b1>span{grid-area:1/1;display:flex;align-items:center;gap:6px;transition:opacity .15s,transform .15s}
.b1 .corto{display:none}
.b1 .g2,.b1 .g3{opacity:0}
.b1.guardando{pointer-events:none}.b1.guardando .g1{opacity:0}.b1.guardando .g2{opacity:1}
.b1.guardado{background:#1F9D60}.b1.guardado .g1{opacity:0}.b1.guardado .g3{opacity:1;animation:chk .35s cubic-bezier(.3,1.6,.5,1)}
.onda{width:40px;height:15px;display:block}.onda path{fill:none;stroke:#fff;stroke-width:3;stroke-linecap:round;stroke-dasharray:60;animation:onda 1.1s cubic-bezier(.6,0,.4,1) infinite}
@keyframes onda{0%{stroke-dashoffset:60}50%{stroke-dashoffset:0}100%{stroke-dashoffset:-60}}
.b1:active{transform:scale(.97)}
@media (max-width:1360px){.carta,.dorso{zoom:1.1}.con-js:not([data-zona=""]) .escena{transform:translateX(-170px)}.con-js:not([data-zona=""]) .esc-barra{margin-right:372px}.insp{width:340px}}
@media (max-width:1100px){
  .ed{padding:16px 14px 24px;gap:12px;min-height:calc(100dvh - 56px)}
  .ed-cab{position:sticky;top:56px;z-index:15;margin:-16px -14px 0;padding:12px 14px;background:rgba(243,246,252,.94);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);align-items:center}
  .ed-tit h1{font-size:22px}.ed-tit p{font-size:12.5px;margin-top:2px}
  .carta{scroll-margin-top:136px}
  .con-js:not([data-zona=""]).ed{padding-bottom:52dvh}
  .b1{height:40px;min-width:96px}.b1 .largo{display:none}.b1 .corto{display:inline}
  .pend{font-size:12.5px}
  .esc{min-height:0;border-radius:20px}
  .esc-top{padding:12px 12px 0}
  .escena{padding:16px 12px 8px}
  .carta,.dorso{zoom:1;width:100%;max-width:358px}
  .rev{width:100%}
  .rotulos{display:none}
  .esc-barra{margin:6px 10px 12px;padding:10px 12px}
  .esc-barra .sep{display:none}
  .con-js:not([data-zona=""]) .escena{transform:none}.con-js:not([data-zona=""]) .esc-barra{margin-right:10px}
  .insp{position:fixed;left:0;right:0;bottom:0;top:auto;width:auto;max-height:46dvh;border-radius:22px 22px 0 0;box-shadow:0 -14px 40px rgba(11,21,51,.25);z-index:40}
  .con-js[data-zona=""] .insp{transform:translateY(105%)}
  .insp.cerrada{max-height:118px}.insp.cerrada .zp-c{display:none}
  .asa{display:block;align-self:center;width:40px;height:5px;border-radius:9px;background:#D6DDEB;margin:9px 0 0;flex:none;cursor:pointer}
  .cerrar{top:16px}
  .zp-cab{padding:8px 60px 10px 18px}.zp-cab h2{font-size:19px}.zp-cab p{display:none}
  .zp-c{padding:14px 18px calc(18px + env(safe-area-inset-bottom))}
}
@media (max-width:900px){
  /* En el celular el título ya va en la barra de arriba: queda solo lo de guardar, siempre a mano */
  .ed-tit{display:none}
  .ed-cab{justify-content:space-between;flex-wrap:nowrap;padding:8px 14px}
  .carta,.dorso{scroll-margin-top:118px}
}
@media (max-width:520px){
  .esc-der .b3 span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
  .esc-top{justify-content:center}.seg button,.seg.radios label>span{padding:0 10px}
  .muestras{gap:6px;flex-wrap:nowrap}.mues{width:28px;height:28px}
}
${CSS_TARJETA}
`;

const JS = `
(function(){
  var f = document.querySelector('form[data-editor]'); if (!f) return;
  var ed = f, carta = document.querySelector('[data-carta]'), dorso = document.querySelector('[data-dorso]'), insp = document.querySelector('.insp');
  var vista = 'juntando', canal = 'web', reloj = null, turno = 0, cara = 'frente', ultimo = '', girando = false, estampar = false;
  ed.classList.add('con-js');
  // Movimiento corto y con sentido; si la persona pidió menos movimiento, todo cambia sin animarse.
  var quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function anim(el, cuadros, op){ if (quieto || !el || !el.animate) { return { set onfinish(fn){ fn(); } }; } return el.animate(cuadros, op); }
  function reiniciar(el, clase){ if (!el || quieto) return; el.classList.remove(clase); void el.offsetWidth; el.classList.add(clase); }
  // ---- Zonas: se toca una parte de la tarjeta y el panel muestra lo suyo ----
  var ZONA_DE = { 'lgt-cab': 'arriba', 'lgt-franja': 'sellos', 'lgt-campos': 'datos', 'lgt-cod': 'codigo', 'lgt-dicta': 'codigo' };
  var PARTE = { arriba: '.lgt-cab', sellos: '.lgt-franja', datos: '.lgt-campos', codigo: '.lgt-cod, .lgt-dicta' };
  function elegir(z, abrir){
    ed.setAttribute('data-zona', z);
    if (canal !== 'web' && z !== 'reverso') elegirCanal('web');
    // La zona tocada late una vez; el panel aparece con su animación de entrada.
    if (PARTE[z]) reiniciar(carta.querySelector(PARTE[z]), 'late');
    document.querySelectorAll('[data-rot]').forEach(function(r){ r.classList.toggle('si', r.getAttribute('data-rot') === z); });
    if (z === 'reverso' && cara !== 'reverso') voltear(true);
    if (z !== 'reverso' && cara === 'reverso') voltear(false);
    f.querySelector('.insp-c').scrollTop = 0;
    if (abrir !== false) insp.classList.remove('cerrada');
    if (matchMedia('(max-width: 1100px)').matches) requestAnimationFrame(function(){ (cara === 'reverso' ? dorso : carta).scrollIntoView({ behavior: quieto ? 'auto' : 'smooth', block: 'start' }); });
    setTimeout(ubicarRotulos, 450);
  }
  // Cerrar el panel: la tarjeta vuelve al centro.
  function cerrar(){
    if (cara === 'reverso') { voltear(false); return; }
    ed.setAttribute('data-zona', '');
    document.querySelectorAll('[data-rot]').forEach(function(r){ r.classList.remove('si'); });
    setTimeout(ubicarRotulos, 450);
  }
  document.querySelector('[data-cerrar]').addEventListener('click', cerrar);
  addEventListener('keydown', function(ev){ if (ev.key === 'Escape' && ed.getAttribute('data-zona')) cerrar(); });
  carta.addEventListener('click', function(ev){
    var parte = ev.target.closest && ev.target.closest('.lgt > div'); if (!parte) return;
    for (var c in ZONA_DE) if (parte.classList.contains(c)) { elegir(ZONA_DE[c]); return; }
  });
  document.querySelectorAll('[data-rot]').forEach(function(r){ r.addEventListener('click', function(){ elegir(r.getAttribute('data-rot')); }); });
  document.querySelectorAll('[data-ir]').forEach(function(b){ b.addEventListener('click', function(){ elegir(b.getAttribute('data-ir')); }); });
  function ubicarRotulos(){
    var lgt = carta.querySelector('.lgt'), caja = document.querySelector('.rotulos'); if (!lgt || !caja || cara === 'reverso') return;
    var base = caja.getBoundingClientRect(), izq = lgt.getBoundingClientRect().left - base.left - 14;
    var partes = { arriba: '.lgt-cab', sellos: '.lgt-franja', datos: '.lgt-campos', codigo: '.lgt-cod, .lgt-dicta' };
    document.querySelectorAll('[data-rot]').forEach(function(r){
      var el = lgt.querySelector(partes[r.getAttribute('data-rot')]); if (!el) return;
      var b = el.getBoundingClientRect();
      r.style.top = (b.top - base.top + b.height / 2) + 'px'; r.style.right = 'auto'; r.style.left = Math.max(0, izq - r.offsetWidth) + 'px';
    });
  }
  addEventListener('resize', ubicarRotulos);
  // ---- Dar vuelta ----
  var vuelta = document.querySelector('[data-vuelta]'), pista = document.querySelector('[data-pista]');
  // La tarjeta gira sobre sí misma: media vuelta hasta quedar de canto, se cambia la cara y termina de girar.
  function voltear(atras){
    if (girando || (cara === 'reverso') === atras) return;
    cara = atras ? 'reverso' : 'frente';
    var sale = atras ? carta : dorso, entra = atras ? dorso : carta;
    document.querySelector('.rotulos').hidden = atras;
    girando = true;
    anim(sale, [{ transform: 'perspective(1100px) rotateY(0deg)' }, { transform: 'perspective(1100px) rotateY(90deg)' }], { duration: 170, easing: 'cubic-bezier(.6,0,1,1)' }).onfinish = function(){
      sale.hidden = true; entra.hidden = false;
      anim(entra, [{ transform: 'perspective(1100px) rotateY(-90deg)' }, { transform: 'perspective(1100px) rotateY(0deg)' }], { duration: 210, easing: 'cubic-bezier(0,0,.3,1)' }).onfinish = function(){ girando = false; if (!atras) ubicarRotulos(); };
    };
    vuelta.querySelector('span').textContent = atras ? 'Ver el frente' : 'Dar vuelta';
    pista.textContent = atras ? 'Lo marcado en azul es lo tuyo; lo demás lo arma la tarjeta.' : 'Toca una parte de la tarjeta para cambiarla. El color se cambia abajo.';
    if (atras && ed.getAttribute('data-zona') !== 'reverso') elegir('reverso');
    if (!atras && ed.getAttribute('data-zona') === 'reverso') { ed.setAttribute('data-zona', ''); setTimeout(ubicarRotulos, 450); }
    if (!atras) ubicarRotulos();
  }
  vuelta.addEventListener('click', function(){ if (!girando) voltear(cara !== 'reverso'); });
  // ---- Vista previa: la arma el servidor, es el mismo dibujo que llega a la wallet ----
  function pedir(){
    var datos = new URLSearchParams(new FormData(f)); datos.set('vista', vista); datos.set('canal', canal);
    // Si cambió el ícono o el estilo, los sellos se vuelven a estampar en cascada.
    if (ultimo === 'icono' || ultimo === 'estilo') datos.set('animar', '1');
    ultimo = '';
    var mio = ++turno; carta.classList.add('cargando');
    fetch(f.getAttribute('data-vista-url'), { method: 'POST', body: datos, headers: { 'content-type': 'application/x-www-form-urlencoded' } })
      .then(function(r){ return r.ok ? r.json() : null; })
      .then(function(j){
        if (mio !== turno) return; carta.classList.remove('cargando'); if (!j) return;
        // Lo nuevo aparece bajo lo viejo, que se desvanece: el color cambia de a poco, sin parpadeo.
        var viejo = carta.firstElementChild ? carta.firstElementChild.cloneNode(true) : null;
        carta.innerHTML = j.carta; dorso.innerHTML = j.reverso; ed.setAttribute('style', j.paleta); pintarRelleno();
        if (viejo && !quieto) { viejo.classList.add('viejo'); carta.appendChild(viejo); anim(viejo, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'ease-out' }).onfinish = function(){ viejo.remove(); }; }
        // El premio se estampa: se anima el sello entero (envuelto, sin posición propia) y al terminar no queda nada
        // pegado; si quedara el punto de giro, el ícono se correría de su centro.
        if (estampar) { estampar = false; carta.querySelectorAll('.lgt-franja svg > g[data-sello], .au-sello-grande i').forEach(function(el){ el.style.transformBox = 'fill-box'; el.style.transformOrigin = 'center'; var a = anim(el, [{ transform: 'scale(1.8) rotate(-18deg)', opacity: 0 }, { transform: 'scale(.92) rotate(4deg)', opacity: 1, offset: .6 }, { transform: 'none', opacity: 1 }], { duration: 480, easing: 'cubic-bezier(.3,1.4,.5,1)' }); a.onfinish = function(){ el.style.transformBox = ''; el.style.transformOrigin = ''; }; }); }
        var zona = PARTE[ed.getAttribute('data-zona')]; if (zona) { var z = carta.querySelector(zona); if (z) z.classList.remove('late'); }
        ubicarRotulos();
      })
      .catch(function(){ carta.classList.remove('cargando'); });
  }
  function luego(){ clearTimeout(reloj); reloj = setTimeout(pedir, 120); }
  document.querySelectorAll('[data-vista]').forEach(function(b){ b.addEventListener('click', function(){
    estampar = b.getAttribute('data-vista') === 'premio' && vista !== 'premio';
    vista = b.getAttribute('data-vista');
    document.querySelectorAll('[data-vista]').forEach(function(o){ o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
    moverPastillas();
    if (cara === 'reverso') voltear(false);
    pedir();
  }); });
  // Web, Apple o Google: en la wallet la aurora va quieta y el código lo dibuja la wallet.
  var notaCanal = document.querySelector('[data-canal-nota]');
  function elegirCanal(c){
    canal = c;
    document.querySelectorAll('[data-canal]').forEach(function(o){ o.setAttribute('aria-pressed', o.getAttribute('data-canal') === c ? 'true' : 'false'); });
    notaCanal.hidden = c === 'web';
    moverPastillas();
  }
  document.querySelectorAll('[data-canal]').forEach(function(b){ b.addEventListener('click', function(){
    if (cara === 'reverso') voltear(false);
    if (b.getAttribute('data-canal') !== 'web' && ed.getAttribute('data-zona')) cerrar();
    elegirCanal(b.getAttribute('data-canal')); pedir();
  }); });
  // La pastilla blanca de cada grupo se desliza a lo elegido.
  function moverPastillas(){
    document.querySelectorAll('.seg .pas').forEach(function(pas){
      var b = pas.parentNode.querySelector('button[aria-pressed=true]'); if (!b) return;
      pas.style.width = b.offsetWidth + 'px'; pas.style.transform = 'translateX(' + (b.offsetLeft - 3) + 'px)';
    });
  }
  document.querySelectorAll('.seg .pas').forEach(function(p){ p.style.transition = 'none'; });
  moverPastillas(); void document.body.offsetWidth;
  document.querySelectorAll('.seg .pas').forEach(function(p){ p.style.transition = ''; });
  addEventListener('resize', moverPastillas);
  if (document.fonts) document.fonts.ready.then(moverPastillas);
  // ---- Cambios sin guardar: se cuentan comparando con lo que había al abrir ----
  var pend = document.querySelector('[data-pend]'), descartar = document.querySelector('[data-descartar]');
  function foto(){ var o = {}; new FormData(f).forEach(function(v, k){ if (typeof v === 'string') o[k] = v; }); return o; }
  var inicial = foto();
  function cambios(){
    var ahora = foto(), n = 0, claves = {};
    Object.keys(inicial).concat(Object.keys(ahora)).forEach(function(k){ claves[k] = 1; });
    var encuadre = false;
    Object.keys(claves).forEach(function(k){
      if ((inicial[k] || '') === (ahora[k] || '')) return;
      if (k === 'logo_x' || k === 'logo_y' || k === 'logo_zoom') { if (!encuadre) { encuadre = true; n++; } return; }
      n++;
    });
    return n;
  }
  var antes = -1;
  function marcarCambios(){
    var n = cambios();
    pend.classList.toggle('sucio', n > 0);
    // Al primer cambio el punto salta; cada cambio nuevo hace subir el texto.
    if (antes === 0 && n > 0) reiniciar(pend.querySelector('i'), 'pop');
    if (antes >= 0 && antes !== n) reiniciar(pend.querySelector('span'), 'sube');
    antes = n;
    pend.querySelector('span').textContent = n === 0 ? 'Todo guardado' : n === 1 ? '1 cambio sin guardar' : n + ' cambios sin guardar';
    descartar.hidden = n === 0;
  }
  function cambio(){ marcarCambios(); luego(); }
  f.addEventListener('input', function(ev){ ultimo = ev.target.name || ''; cambio(); });
  f.addEventListener('change', function(ev){ ultimo = ev.target.name || ultimo; cambio(); });
  var enviando = false, guardar = document.querySelector('[data-guardar]');
  // Guardar: la línea de growth va y viene mientras se guarda; al volver la página, un check y "Guardado".
  f.addEventListener('submit', function(ev){ enviando = true; if (!ev.submitter || ev.submitter === guardar) guardar.classList.add('guardando'); });
  if (ed.hasAttribute('data-guardado')) { guardar.classList.add('guardado'); setTimeout(function(){ guardar.classList.remove('guardado'); }, 1800); }
  // Descartar: la tarjeta da un tirón hacia atrás y vuelve a lo guardado.
  descartar.addEventListener('click', function(){
    enviando = true;
    anim(carta, [{ transform: 'none' }, { transform: 'translateX(-12px) rotate(-1.5deg)', offset: .35 }, { transform: 'translateX(6px)', offset: .7 }, { transform: 'none' }], { duration: 300, easing: 'ease-out' }).onfinish = function(){
      location.href = location.pathname + '?descartado=1';
    };
  });
  addEventListener('beforeunload', function(ev){ if (!enviando && cambios() > 0) { ev.preventDefault(); ev.returnValue = ''; } });
  // ---- Color ----
  var color = f.querySelector('input[name=color]'), muestras = f.querySelectorAll('[data-color]');
  var otro = document.querySelector('.mues.otro');
  function marcar(){
    var alguno = false;
    muestras.forEach(function(m){ var si = m.getAttribute('data-color').toLowerCase() === color.value.toLowerCase(); if (si) alguno = true; m.setAttribute('aria-pressed', si ? 'true' : 'false'); });
    otro.classList.toggle('propio', !alguno);
  }
  muestras.forEach(function(m){ m.addEventListener('click', function(){ color.value = m.getAttribute('data-color'); marcar(); pintarRelleno(); cambio(); }); });
  color.addEventListener('input', marcar); marcar();
  f.addEventListener('change', function(ev){ if (ev.target.name === 'fondo') ed.classList.toggle('solido', ev.target.value === 'liso'); });
  // ---- Reverso: cuenta de letras ----
  var datos = f.querySelector('textarea[name=datos]'), cuenta = f.querySelector('[data-cuenta]');
  function contar(){ cuenta.textContent = datos.value.length + ' de 150'; } datos.addEventListener('input', contar); contar();
  // ---- Código: la ayuda sigue a lo elegido ----
  f.addEventListener('change', function(){
    var c = (f.querySelector('input[name=codigo]:checked') || {}).value;
    document.querySelectorAll('[data-ayuda-cod]').forEach(function(p){ p.hidden = p.getAttribute('data-ayuda-cod') !== c; });
  });
  // ---- Encuadre del logo: el mismo cálculo que el servidor ----
  var marco = document.querySelector('[data-marco]'), mimg = document.querySelector('[data-marco-img]'), zoomR = document.querySelector('[data-zoom]');
  var iz = f.querySelector('input[name=logo_zoom]'), ix = f.querySelector('input[name=logo_x]'), iy = f.querySelector('input[name=logo_y]');
  var cajaLogo = document.querySelector('[data-encuadre]'), sinLogo = document.querySelector('[data-sinlogo]');
  function enc(){
    var S = marco.clientWidth, w = mimg.naturalWidth, h = mimg.naturalHeight; if (!w || !S) return null;
    var min = Math.min(w, h) / Math.max(w, h), z = Math.min(4, Math.max(min, parseFloat(iz.value) || min));
    var esc = S / Math.min(w, h) * z, W = w * esc, H = h * esc;
    function c(v, L){ return L <= S ? 0.5 : Math.min(1 - S / 2 / L, Math.max(S / 2 / L, v)); }
    return { S: S, W: W, H: H, cx: c(parseFloat(ix.value), W), cy: c(parseFloat(iy.value), H), min: min, z: z };
  }
  function dibujar(){
    var r = enc(); if (!r) return;
    mimg.style.width = r.W + 'px'; mimg.style.height = r.H + 'px';
    mimg.style.left = (r.S / 2 - r.cx * r.W) + 'px'; mimg.style.top = (r.S / 2 - r.cy * r.H) + 'px';
    zoomR.min = r.min.toFixed(3); zoomR.value = r.z;
    if (iz.value !== '') { ix.value = r.cx.toFixed(4); iy.value = r.cy.toFixed(4); }
  }
  mimg.addEventListener('load', function(){ dibujar(); inicial = foto(); marcarCambios(); });
  if (mimg.complete) dibujar();
  zoomR.addEventListener('input', function(ev){ ev.stopPropagation(); iz.value = zoomR.value; dibujar(); cambio(); });
  var toma = null;
  marco.addEventListener('pointerdown', function(ev){ var r = enc(); if (!r) return; marco.setPointerCapture(ev.pointerId); toma = { x: ev.clientX, y: ev.clientY, cx: r.cx, cy: r.cy, W: r.W, H: r.H }; if (iz.value === '') iz.value = r.z; });
  marco.addEventListener('pointermove', function(ev){ if (!toma) return; ix.value = toma.cx - (ev.clientX - toma.x) / toma.W; iy.value = toma.cy - (ev.clientY - toma.y) / toma.H; dibujar(); });
  function soltar(){ if (toma) { toma = null; cambio(); } }
  marco.addEventListener('pointerup', soltar); marco.addEventListener('pointercancel', soltar);
  marco.addEventListener('keydown', function(ev){
    var paso = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key]; if (!paso) return;
    ev.preventDefault(); if (iz.value === '') iz.value = zoomR.value;
    ix.value = parseFloat(ix.value) + paso[0] * 0.02; iy.value = parseFloat(iy.value) + paso[1] * 0.02; dibujar(); cambio();
  });
  document.querySelector('[data-entero]').addEventListener('click', function(){ iz.value = ''; ix.value = 0.5; iy.value = 0.5; dibujar(); cambio(); });
  function segunCabecera(){
    var c = (f.querySelector('input[name=cabecera]:checked') || {}).value, cuadro = c === 'logo_nombre';
    document.querySelectorAll('[data-ayuda-cab]').forEach(function(p){ p.hidden = p.getAttribute('data-ayuda-cab') !== c; });
    marco.classList.toggle('apagado', !cuadro); document.querySelector('[data-zoom-caja]').classList.toggle('apagado', !cuadro);
    document.querySelector('[data-ayuda-marco]').innerHTML = cuadro ? 'Arrastra el logo para elegir qué parte se ve.' : 'El encuadre se usa en <b>Logo y nombre</b>. Con las otras opciones el logo va entero.';
    if (cuadro) dibujar();
  }
  f.addEventListener('change', segunCabecera);
  // El relleno "color de la tarjeta" es el tono central de la aurora.
  function pintarRelleno(){ var t = f.querySelector('input[name=logo_relleno]:checked'); marco.style.background = t && t.value === 'tarjeta' ? (getComputedStyle(ed).getPropertyValue('--mf').trim() || color.value) : '#fff'; }
  f.addEventListener('change', pintarRelleno);
  // ---- Subir el logo: se achica aquí, se guarda al tiro y parte entero a la vista ----
  var malLogo = document.querySelector('[data-logo-mal]');
  function error(t){ malLogo.textContent = t; malLogo.hidden = !t; }
  document.querySelectorAll('input[data-logo]').forEach(function(archivo){ archivo.addEventListener('change', function(ev){
    ev.stopPropagation();
    var a = archivo.files && archivo.files[0]; archivo.value = ''; error('');
    if (!a) return;
    if (a.type !== 'image/png' && a.type !== 'image/jpeg') { error('Sube una imagen PNG o JPG.'); return; }
    var img = new Image(), url = URL.createObjectURL(a);
    img.onload = function(){
      var lado = Math.min(1024, Math.max(img.width, img.height)), k = lado / Math.max(img.width, img.height);
      var c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      marco.classList.add('subiendo'); cajaLogo.hidden = false; sinLogo.hidden = true;
      c.toBlob(function(b){
        fetch(f.getAttribute('data-subir-url'), { method: 'POST', body: b, headers: { 'content-type': a.type } })
          .then(function(r){ return r.ok ? null : r.text(); })
          .then(function(t){
            if (t) { error(t); marco.classList.remove('subiendo'); if (!mimg.getAttribute('src')) { cajaLogo.hidden = true; sinLogo.hidden = false; } return; }
            // Cuando llega, el logo cae en su lugar con un pequeño rebote.
            mimg.addEventListener('load', function una(){ mimg.removeEventListener('load', una); marco.classList.remove('subiendo'); reiniciar(mimg, 'cae'); });
            iz.value = ''; ix.value = 0.5; iy.value = 0.5; inicial.logo_zoom = ''; inicial.logo_x = '0.5'; inicial.logo_y = '0.5';
            cajaLogo.hidden = false; sinLogo.hidden = true;
            mimg.src = f.getAttribute('data-logo-url') + '?v=' + Date.now(); pedir();
          });
      }, a.type, 0.92);
    };
    img.onerror = function(){ error('No pudimos abrir esa imagen.'); };
    img.src = url;
  }); });
  var quitar = document.querySelector('[data-quitar]');
  quitar.addEventListener('click', function(ev){
    ev.preventDefault();
    fetch(quitar.getAttribute('formaction'), { method: 'POST' }).then(function(){ cajaLogo.hidden = true; sinLogo.hidden = false; mimg.removeAttribute('src'); pedir(); });
  });
  // ---- Celular: el panel es una hoja que sube al tocar una zona; el asa la achica y la cruz la cierra ----
  document.querySelector('.asa').addEventListener('click', function(){ insp.classList.toggle('cerrada'); });
  // El aviso de guardado se va solo.
  var aviso = document.querySelector('[data-aviso]'); if (aviso) setTimeout(function(){ aviso.style.transition = 'opacity .4s'; aviso.style.opacity = '0'; setTimeout(function(){ aviso.remove(); ubicarRotulos(); }, 400); }, 4000);
  if (document.fonts) document.fonts.ready.then(ubicarRotulos);
  ubicarRotulos(); marcarCambios();
})();
`;
