import { CorreoASalir } from '@shared/application/correo.port';

/**
 * LOS CORREOS QUE MANDAMOS.
 *
 * Reglas de escritura, y todas salen de lo mismo: el que abre esto está
 * haciendo otra cosa y no quiere leernos.
 *
 * - El asunto dice qué hay que hacer, no saluda.
 * - El enlace va arriba, entero y visible. Un botón lindo que en algunos
 *   clientes de correo no se ve deja a la persona sin nada donde apretar, así
 *   que el enlace también va escrito como texto.
 * - Se dice cuánto dura y qué hacer si no fue él. Un correo de recuperación que
 *   no explica eso asusta a quien no lo pidió.
 * - Sin imágenes ni tipografías traídas de afuera: pesan, se bloquean solas en
 *   media bandeja de entrada, y suben la chance de caer en spam.
 */

/** Estilo mínimo, en línea: los correos no leen hojas de estilo aparte. */
const CUERPO = 'font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1a2231;max-width:520px;margin:0 auto;padding:24px';
const BOTON = 'display:inline-block;background:#0070f3;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600';
const APAGADO = 'color:#6a7281;font-size:13px;line-height:1.6';

function envolver(contenido: string): string {
  return `<div style="${CUERPO}"><div style="font-size:20px;font-weight:800;letter-spacing:-.02em;margin-bottom:20px">hi<span style="color:#0070f3">gestio</span></div>${contenido}</div>`;
}

/**
 * EL CORREO DE BIENVENIDA: cómo entrar, y el botón para confirmar el correo.
 *
 * Es el primer correo que recibe el dueño y el que va a buscar la semana
 * siguiente, cuando no se acuerde de la dirección ni del usuario. Por eso dice
 * las dos cosas escritas, y recuerda que también puede entrar con el correo.
 *
 * `enlaceParaConfirmar` en `null` es el que se registró con Google: Google ya
 * confirmó la casilla, así que va el mismo correo sin el botón.
 */
export function correoDeBienvenida(args: {
  para: string;
  nombreNegocio: string;
  usuario: string;
  /** `https://{subdominio}.higestio.com`, completa. */
  direccion: string;
  enlaceParaConfirmar: string | null;
}): CorreoASalir {
  const conGoogle = args.enlaceParaConfirmar === null;
  const tambienConElCorreo = conGoogle
    ? 'También puedes entrar con tu cuenta de Google, o escribiendo este correo y tu clave, sin acordarte del usuario.'
    : 'También puedes entrar escribiendo este correo y tu clave, sin acordarte del usuario.';
  const confirmarHtml = conGoogle
    ? ''
    : `<p style="margin-top:28px">Confirma que este correo es tuyo:</p>
       <p style="margin:16px 0 24px"><a href="${escapar(args.enlaceParaConfirmar as string)}" style="${BOTON}">Confirmar mi correo</a></p>
       <p style="${APAGADO}">O copia esta dirección en tu navegador:<br><span style="word-break:break-all">${escapar(args.enlaceParaConfirmar as string)}</span></p>
       <p style="${APAGADO}">Con esto podemos devolverte el acceso si algún día olvidas tu clave. El enlace vale por dos días.</p>`;
  const siNoFuisteTu = conGoogle
    ? 'Si no fuiste tú, responde este correo y lo revisamos contigo.'
    : 'Si no fuiste tú, no hagas nada: sin confirmar, nadie puede usar este correo para recuperar una clave.';

  return {
    para: args.para,
    asunto: `Así entras a ${args.nombreNegocio} en HiGestio`,
    html: envolver(
      `<p><strong>${escapar(args.nombreNegocio)}</strong> ya está en HiGestio. Guarda este correo: aquí está cómo entrar.</p>
       <p style="margin:20px 0">Dirección: <a href="${escapar(args.direccion)}">${escapar(args.direccion)}</a><br>Usuario: <strong>${escapar(args.usuario)}</strong></p>
       <p>${tambienConElCorreo}</p>
       ${confirmarHtml}
       <p style="${APAGADO}">${siNoFuisteTu}</p>`,
    ),
    texto: [
      `${args.nombreNegocio} ya está en HiGestio. Guarda este correo: aquí está cómo entrar.`,
      '',
      `Dirección: ${args.direccion}`,
      `Usuario: ${args.usuario}`,
      '',
      tambienConElCorreo,
      ...(conGoogle
        ? []
        : [
            '',
            'Confirma que este correo es tuyo entrando aquí:',
            args.enlaceParaConfirmar as string,
            '',
            'Con esto podemos devolverte el acceso si algún día olvidas tu clave.',
            'El enlace vale por dos días.',
          ]),
      '',
      siNoFuisteTu,
    ].join('\n'),
  };
}

/**
 * EL ENLACE PARA CONFIRMAR EL CORREO, pedido de nuevo desde adentro.
 *
 * No dice "diste de alta el negocio": lo puede pedir cualquier usuario con
 * correo, también un empleado. Dice de qué usuario y de qué negocio es, que es
 * lo que hace falta para reconocerlo.
 */
export function correoDeVerificacion(args: {
  para: string;
  nombreNegocio: string;
  usuario: string;
  enlace: string;
}): CorreoASalir {
  return {
    para: args.para,
    asunto: 'Confirma tu correo de HiGestio',
    html: envolver(
      `<p>Pediste confirmar el correo del usuario <strong>${escapar(args.usuario)}</strong> de <strong>${escapar(args.nombreNegocio)}</strong>. Confirma que este correo es tuyo:</p>
       <p style="margin:24px 0"><a href="${escapar(args.enlace)}" style="${BOTON}">Confirmar mi correo</a></p>
       <p style="${APAGADO}">O copia esta dirección en tu navegador:<br><span style="word-break:break-all">${escapar(args.enlace)}</span></p>
       <p style="${APAGADO}">Con esto podemos devolverte el acceso si algún día olvidas tu clave. El enlace vale por dos días, y los que te mandamos antes ya no sirven.</p>
       <p style="${APAGADO}">Si no fuiste tú, no hagas nada: sin confirmar, nadie puede usar este correo para recuperar una clave.</p>`,
    ),
    texto: [
      `Pediste confirmar el correo del usuario ${args.usuario} de ${args.nombreNegocio}.`,
      '',
      'Confirma que este correo es tuyo entrando aquí:',
      args.enlace,
      '',
      'Con esto podemos devolverte el acceso si algún día olvidas tu clave.',
      'El enlace vale por dos días, y los que te mandamos antes ya no sirven.',
      '',
      'Si no fuiste tú, no hagas nada.',
    ].join('\n'),
  };
}

/**
 * EL AVISO NUESTRO: se registró un negocio.
 *
 * Lo leemos nosotros, no el comerciante. Va con lo que sirve para decidir si
 * escribirle: qué es, qué plan eligió y cómo contactarlo.
 */
export function correoDeNegocioNuevo(args: {
  para: string;
  nombre: string;
  subdominio: string;
  rubro: string;
  plan: string;
  correoDelDueno: string | null;
  conGoogle: boolean;
}): CorreoASalir {
  const direccion = `https://${args.subdominio}.higestio.com`;
  const filas: Array<[string, string]> = [
    ['Nombre', args.nombre],
    ['Dirección', direccion],
    ['Rubro', args.rubro],
    ['Plan elegido', args.plan],
    ['Correo del dueño', args.correoDelDueno ?? 'no dejó correo'],
    ['Entró con Google', args.conGoogle ? 'sí' : 'no'],
  ];
  return {
    para: args.para,
    asunto: `Negocio nuevo: ${args.nombre} (${args.subdominio})`,
    html: envolver(
      `<p>Se registró un negocio nuevo.</p>
       <table style="border-collapse:collapse">${filas
         .map(
           ([campo, valor]) =>
             `<tr><td style="${APAGADO};padding:4px 16px 4px 0">${escapar(campo)}</td><td style="padding:4px 0">${escapar(valor)}</td></tr>`,
         )
         .join('')}</table>`,
    ),
    texto: ['Se registró un negocio nuevo.', '', ...filas.map(([campo, valor]) => `${campo}: ${valor}`)].join('\n'),
  };
}

export function correoDeRecuperacion(args: {
  para: string;
  nombreNegocio: string;
  usuario: string;
  enlace: string;
}): CorreoASalir {
  return {
    para: args.para,
    asunto: 'Recupera tu clave de HiGestio',
    html: envolver(
      `<p>Alguien pidió una clave nueva para el usuario <strong>${escapar(args.usuario)}</strong> de <strong>${escapar(args.nombreNegocio)}</strong>.</p>
       <p style="margin:24px 0"><a href="${escapar(args.enlace)}" style="${BOTON}">Poner una clave nueva</a></p>
       <p style="${APAGADO}">O copia esta dirección en tu navegador:<br><span style="word-break:break-all">${escapar(args.enlace)}</span></p>
       <p style="${APAGADO}">El enlace vale por dos horas y se puede usar una sola vez.</p>
       <p style="${APAGADO}">Si no fuiste tú, ignora este correo: tu clave de ahora sigue funcionando y nadie entró a tu cuenta.</p>`,
    ),
    texto: [
      `Alguien pidió una clave nueva para el usuario ${args.usuario} de ${args.nombreNegocio}.`,
      '',
      'Ponla acá:',
      args.enlace,
      '',
      'El enlace vale por dos horas y se puede usar una sola vez.',
      '',
      'Si no fuiste tú, ignora este correo: tu clave de ahora sigue funcionando.',
    ].join('\n'),
  };
}

/**
 * TODO lo que se mete en el HTML va escapado: el nombre del negocio y el
 * usuario los escribe el cliente, y los enlaces llevan direcciones que también
 * salen de datos suyos.
 *
 * Sin esto, un negocio llamado `<script>` convertiría cada correo nuestro en
 * algo que podría hacer cualquier cosa en el cliente de correo de quien lo abra,
 * y una comilla en un enlace lo sacaba del `href` para meter atributos propios.
 * Por eso se escapan las dos comillas: el mismo texto va tanto dentro de un
 * atributo como entre etiquetas.
 */
export function escapar(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
