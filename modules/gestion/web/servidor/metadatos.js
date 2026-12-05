/**
 * LA CABEZA DE CADA PÁGINA PÚBLICA: lo que se lee en Google y en la tarjeta
 * que arma WhatsApp al pegar el enlace.
 *
 * Una sola tabla, en JS plano y sin dependencias, porque la leen tres lados:
 * el servidor (que la pone en el HTML antes de que corra nada), la página en
 * el navegador (que pone el mismo título al montarse, para que Google vea lo
 * mismo antes y después de ejecutar el JavaScript) y el prerenderizado
 * (`scripts/prerender.mjs`).
 *
 * NO va en index.html: ese archivo es también el cascarón del mostrador y de
 * los subdominios de cada negocio. Un canonical a la portada ahí le diría a
 * Google que cualquier pantalla es la portada, y el título de venta quedaría
 * en la pestaña del cajero.
 *
 * Los textos se escriben para quien busca: el título lleva lo que se busca
 * ("boleta electrónica", "SII") y la descripción lo que hace distinto al
 * producto. Sin guiones largos, sin voseo y con los largos que Google muestra
 * (ver `metadatos.test.js`).
 */

/** Dirección de las páginas que se indexan. Ver `HOST_CANONICO` en indexacion.js. */
export const ORIGEN_CANONICO = 'https://higestio.com'

/**
 * El título del cascarón (index.html): el de toda pantalla que no es pública.
 * El servidor lo busca para cambiarlo, y las páginas públicas lo devuelven al
 * desmontarse.
 */
export const TITULO_DEL_CASCARON = 'HiGestio'

/** La imagen para compartir: el logo real centrado sobre blanco, 1200x630. */
export const IMAGEN_PARA_COMPARTIR = `${ORIGEN_CANONICO}/marca/og-1200x630.png`

/**
 * LAS PÁGINAS QUE SE INDEXAN, cada una con su búsqueda (24-11-2026).
 *
 * HiGestio se presenta como un software de gestión integral para pymes: la
 * portada lleva esa búsqueda, y de ella cuelgan los rubros, las funciones y
 * las guías, que son las que traen las visitas que compran. Cada página
 * persigue UNA búsqueda; dos páginas nuestras peleando la misma se reparten
 * la fuerza, por eso /empresas ya no dice "software de gestión".
 *
 * Las que llevan `grupo` son páginas de contenido: su texto vive en
 * `src/lib/vitrina/<grupo>.ts` y las dibuja la misma pieza (rubros,
 * funciones, guías y herramientas). `nombre` es como se llaman en el menú,
 * en las migas y en los enlaces entre páginas.
 */
export const PAGINAS = Object.freeze({
  '/': Object.freeze({
    titulo: 'Software de gestión para pymes con boleta al SII | HiGestio',
    ogTitulo: 'Software de gestión integral para pymes, con boleta al SII',
    descripcion:
      'Ventas, boleta y factura al SII, stock, compras, fiado y caja en un solo sistema. Para almacenes, botillerías, panaderías y más. 30 días gratis.',
  }),
  '/terminos': Object.freeze({
    titulo: 'Términos y condiciones | HiGestio',
    ogTitulo: 'Términos y condiciones de HiGestio',
    descripcion:
      'Las condiciones del servicio HiGestio de GESTIO SpA: el plan y sus precios, prueba gratis de 30 días, pagos, cancelación y qué pasa con tus datos al terminar.',
  }),
  '/privacidad': Object.freeze({
    titulo: 'Política de privacidad | HiGestio',
    ogTitulo: 'Política de privacidad de HiGestio',
    descripcion:
      'Cómo GESTIO SpA cuida en HiGestio los datos de tu negocio y de tus clientes: qué guarda, para qué los usa y cuáles son tus derechos.',
  }),
  '/empresas': Object.freeze({
    titulo: 'Gestio SpA: software a medida e integración SII | HiGestio',
    ogTitulo: 'Gestio SpA: software con conexión directa al SII',
    descripcion:
      'Gestio SpA desarrolla emisión electrónica con conexión directa al SII y software a medida para organizaciones en Chile. Es el equipo detrás de HiGestio.',
  }),
  '/descargar': Object.freeze({
    titulo: 'Descarga la caja para Windows y Mac | HiGestio',
    ogTitulo: 'La caja de HiGestio, instalada en tu computador',
    descripcion:
      'Un programa solo para vender: escaneas, cobras y la boleta sale directo en la impresora. Sigue vendiendo sin internet. Para Windows y Mac.',
  }),
  '/boleta': Object.freeze({
    titulo: 'Consulta tu boleta electrónica | HiGestio',
    ogTitulo: 'Consulta tu boleta electrónica',
    descripcion:
      'Escanea el código de tu boleta o pega el enlace impreso para ver la boleta electrónica que te dio un negocio que vende con HiGestio.',
  }),

  // LOS ÍNDICES Y LAS DE LA EMPRESA
  '/rubros': Object.freeze({
    titulo: 'Un sistema para cada rubro: almacén, botillería y más | HiGestio',
    ogTitulo: 'Un sistema hecho para tu rubro',
    descripcion:
      'Almacén y minimarket, botillería y panadería, cada uno con lo suyo encendido y la boleta al SII. Y un sistema aparte para el restaurant y la cafetería.',
  }),
  '/producto': Object.freeze({
    titulo: 'Todo lo que trae: ventas, boleta, stock, fiado y caja | HiGestio',
    ogTitulo: 'Todo lo que trae HiGestio',
    descripcion:
      'Punto de venta, boleta y factura electrónica al SII, stock, compras, fiado, caja, gastos y varios locales, en un solo sistema para tu pyme.',
  }),
  '/precios': Object.freeze({
    titulo: 'Precios del sistema, con IVA incluido | HiGestio',
    ogTitulo: 'Los precios de HiGestio, con IVA incluido',
    descripcion:
      'Un solo plan, con todo, a $39.990 al mes o $399.900 al año con IVA incluido, y el restaurant a $49.990 por local. Sin permanencia, y 30 días gratis.',
  }),
  '/guias': Object.freeze({
    titulo: 'Guías del SII para el comercio: boleta, folios y más | HiGestio',
    ogTitulo: 'Guías del SII para el comercio',
    descripcion:
      'Respuestas con la norma en la mano: cómo dejar el e-Boleta del SII, anular una boleta, el voucher de la máquina y el monto mínimo. Revisadas y con fecha.',
  }),
  '/herramientas': Object.freeze({
    titulo: 'Planillas gratis en Excel: caja, inventario y fiado | HiGestio',
    ogTitulo: 'Planillas gratis para tu negocio',
    descripcion:
      'El cuadre de caja diario, el inventario y el cuaderno de fiados en Excel, gratis y sin registrarte. Para el almacén, la botillería y toda pyme.',
  }),
  '/convenios': Object.freeze({
    titulo: 'Convenios para incubadoras, universidades y gremios | HiGestio',
    ogTitulo: 'Convenios con HiGestio',
    descripcion:
      'Capacitamos a tu red y acompañamos a cada negocio en la puesta en marcha: catálogo, impresora y el trámite del SII. Para incubadoras, gremios y municipios.',
  }),
  '/quienes-somos': Object.freeze({
    titulo: 'Quiénes somos | HiGestio',
    ogTitulo: 'Quiénes hacemos HiGestio',
    descripcion:
      'Somos GESTIO SpA, de Tomé, en la Región del Biobío. Hacemos HiGestio, el sistema de gestión con boleta al SII para el comercio de barrio y las pymes.',
  }),

  // LOS RUBROS
  '/software-para-minimarket': Object.freeze({
    grupo: 'rubros',
    nombre: 'Almacén y minimarket',
    titulo: 'Software para minimarket y almacén con boleta al SII | HiGestio',
    ogTitulo: 'El sistema para tu minimarket o almacén',
    descripcion:
      'Pasas el lector y cobras, la boleta sale al SII, el fiado con tope y el stock al día. Para minimarket, almacén y verdulería. Prueba 30 días gratis.',
  }),
  '/sistema-para-botilleria': Object.freeze({
    grupo: 'rubros',
    nombre: 'Botillería',
    titulo: 'Sistema para botillería con boleta al SII | HiGestio',
    ogTitulo: 'El sistema para tu botillería',
    descripcion:
      'Vendes por unidad y por caja, cobras el casco del retornable y armas combos. La boleta sale al SII y el stock baja solo. Prueba 30 días gratis.',
  }),
  '/sistema-para-panaderia': Object.freeze({
    grupo: 'rubros',
    nombre: 'Panadería y pastelería',
    titulo: 'Sistema para panadería: venta por kilo y producción | HiGestio',
    ogTitulo: 'El sistema para tu panadería',
    descripcion:
      'Venta por kilo con la balanza, las horneadas del día, encargos con abono y el reparto a los almacenes, con la boleta al SII. Prueba 30 días gratis.',
  }),
  '/sistema-para-restaurantes': Object.freeze({
    titulo: 'Sistema para restaurantes: comandas, caja y cierre | HiGestio',
    ogTitulo: 'HiGestio para restaurantes',
    descripcion:
      'Toma pedidos en la tablet o el celular, la comanda sale impresa en cocina y barra, divide la cuenta y cierra la caja cuadrada. Sigue andando sin internet.',
  }),
  '/sistema-para-cafeteria': Object.freeze({
    grupo: 'rubros',
    nombre: 'Cafetería',
    titulo: 'Sistema para cafetería: pedidos, caja y cierre | HiGestio',
    ogTitulo: 'HiGestio para cafeterías',
    descripcion:
      'Tomas el pedido en la tablet o el celular, la comanda sale en la barra, cobras dividiendo la cuenta y cierras la caja cuadrada. $49.990 por local.',
  }),

  // LAS FUNCIONES
  '/punto-de-venta': Object.freeze({
    grupo: 'funciones',
    nombre: 'Punto de venta',
    titulo: 'Punto de venta con boleta electrónica directa al SII | HiGestio',
    ogTitulo: 'Punto de venta con boleta electrónica directa al SII',
    descripcion:
      'Pasas el lector, cobras en efectivo, tarjeta o transferencia y la boleta electrónica sale directo al SII. En el computador, la tablet o el celular.',
  }),
  '/boleta-y-factura-electronica': Object.freeze({
    grupo: 'funciones',
    nombre: 'Boleta y factura electrónica',
    titulo: 'Sistema de boleta y factura electrónica al SII | HiGestio',
    ogTitulo: 'Boleta y factura electrónica al SII',
    descripcion:
      'Boleta y factura al SII al cobrar, y notas de crédito y débito y guía de despacho cuando las necesitas. Si el SII rechaza una, la corriges y la reenvías.',
  }),
  '/control-de-stock': Object.freeze({
    grupo: 'funciones',
    nombre: 'Control de stock',
    titulo: 'Control de stock e inventario para tu negocio | HiGestio',
    ogTitulo: 'Control de stock e inventario',
    descripcion:
      'Cada venta descuenta del stock y te avisa lo que se acaba. Las compras lo suben, cuentas el inventario de a un estante y ves la diferencia en plata.',
  }),
  '/compras-y-proveedores': Object.freeze({
    grupo: 'funciones',
    nombre: 'Compras y proveedores',
    titulo: 'Compras y proveedores: la factura sube el stock | HiGestio',
    ogTitulo: 'Compras y proveedores',
    descripcion:
      'Anotas la factura del proveedor y el stock sube solo, con su costo y su IVA. Ves lo que le debes a cada proveedor, sin la carpeta de facturas al lado.',
  }),
  '/fiado': Object.freeze({
    grupo: 'funciones',
    nombre: 'Fiado',
    titulo: 'Fiado con tope: la libreta del negocio, ordenada | HiGestio',
    ogTitulo: 'El fiado, con tope y sin cuaderno',
    descripcion:
      'Cada cliente con su cuenta, su tope y sus días. Anotas el fiado al cobrar, recibes abonos y sabes quién te debe cuánto, sin el cuaderno al lado.',
  }),
  '/caja-y-gastos': Object.freeze({
    grupo: 'funciones',
    nombre: 'Caja y gastos',
    titulo: 'Caja del día, cuadre y gastos con IVA | HiGestio',
    ogTitulo: 'La caja del día, cuadrada',
    descripcion:
      'Abres la caja con el fondo, cierras el turno contando una vez y el sistema ya sabe cuánto debería haber. Los gastos, con su factura y su IVA.',
  }),
  '/varios-locales': Object.freeze({
    grupo: 'funciones',
    nombre: 'Varios locales',
    titulo: 'Varios locales en una cuenta: stock y caja por local | HiGestio',
    ogTitulo: 'Varios locales en una cuenta',
    descripcion:
      'Cada local con su stock y su caja, traspasos de mercadería entre locales y cada persona en los suyos. Cada sucursal se suma al plan, con dos personas.',
  }),
  '/produccion-y-recetas': Object.freeze({
    grupo: 'funciones',
    nombre: 'Producción y recetas',
    titulo: 'Producción, recetas y costo de cada producto | HiGestio',
    ogTitulo: 'Producción y recetas',
    descripcion:
      'Anotas cada horneada, el sistema descuenta los insumos de la receta y te dice cuánto te cuesta cada producto y cuánto te deja. Viene en el plan.',
  }),
  '/para-tu-contador': Object.freeze({
    grupo: 'funciones',
    nombre: 'Para tu contador',
    titulo: 'Los libros del mes listos para tu contador | HiGestio',
    ogTitulo: 'Los libros del mes, listos para tu contador',
    descripcion:
      'Los libros de ventas y compras del mes, listos para bajar, y los gastos a Excel. La contabilidad, el IVA y los sueldos los sigue llevando tu contador.',
  }),
  '/punto-de-venta-sin-internet': Object.freeze({
    grupo: 'funciones',
    nombre: 'Vende sin internet',
    titulo: 'Punto de venta que sigue vendiendo sin internet | HiGestio',
    ogTitulo: 'La caja que sigue vendiendo sin internet',
    descripcion:
      'La caja para Windows y Mac sigue vendiendo e imprimiendo si se corta internet, y sube las ventas cuando vuelve la conexión. Con la cuenta de tu negocio.',
  }),
  '/con-mercado-pago-point': Object.freeze({
    grupo: 'funciones',
    nombre: 'Con Mercado Pago Point',
    titulo: 'Punto de venta con Mercado Pago Point y boleta al SII | HiGestio',
    ogTitulo: 'Tu Mercado Pago Point, conectado a la caja',
    descripcion:
      'Cobras en el mostrador de HiGestio y el monto llega solo a tu Mercado Pago Point, sin teclearlo dos veces. La boleta sale al SII y la venta queda en el turno.',
  }),
  '/con-tuu': Object.freeze({
    grupo: 'funciones',
    nombre: 'Con TUU',
    titulo: 'Punto de venta con TUU: el monto llega solo | HiGestio',
    ogTitulo: 'Tu máquina TUU, conectada a la caja',
    descripcion:
      'Cobras en el mostrador de HiGestio y el monto llega solo a tu TUU. La venta queda en el cierre del turno, y llevas el stock y el fiado en el mismo sistema.',
  }),
  '/con-balanza': Object.freeze({
    grupo: 'funciones',
    nombre: 'Con balanza',
    titulo: 'Punto de venta con balanza: venta por kilo | HiGestio',
    ogTitulo: 'La etiqueta de tu balanza, leída en la caja',
    descripcion:
      'Pasas por el lector la etiqueta que imprime tu balanza y el peso y el precio entran solos. Sin etiqueta, la caja te pregunta el peso. La boleta va al SII.',
  }),

  // LAS GUÍAS
  '/guias/cambiarse-del-e-boleta-del-sii': Object.freeze({
    grupo: 'guias',
    nombre: 'Dejar el e-Boleta del SII',
    titulo: 'Cómo dejar el e-Boleta del SII y emitir con tu sistema | HiGestio',
    ogTitulo: 'Cómo dejar el e-Boleta del SII y emitir con tu propio sistema',
    descripcion:
      'Paso a paso para dejar el sistema gratuito de boletas del SII y emitir con tu propio sistema: el trámite, los folios y qué hacer si no funciona.',
  }),
  '/guias/voucher-o-boleta-electronica': Object.freeze({
    grupo: 'guias',
    nombre: 'El voucher y la boleta',
    titulo: '¿El voucher sirve como boleta? Efectivo y tarjeta | HiGestio',
    ogTitulo: '¿El voucher sirve como boleta?',
    descripcion:
      'Cuándo el voucher de Transbank, Getnet o Mercado Pago vale como boleta, qué hacer con las ventas en efectivo y cómo declarar tu modelo de emisión.',
  }),
  '/guias/anular-boleta-electronica': Object.freeze({
    grupo: 'guias',
    nombre: 'Anular una boleta',
    titulo: 'Anular una boleta electrónica: nota de crédito y plazo | HiGestio',
    ogTitulo: 'Cómo anular una boleta electrónica',
    descripcion:
      'Una boleta electrónica no se borra: se anula con una nota de crédito. Cuándo se puede, el plazo que da la ley y cómo hacerlo sin errores.',
  }),
  '/guias/monto-minimo-boleta': Object.freeze({
    grupo: 'guias',
    nombre: 'Monto mínimo de la boleta',
    titulo: '¿Desde qué monto se da boleta en Chile? | HiGestio',
    ogTitulo: '¿Desde qué monto se da boleta en Chile?',
    descripcion:
      'Desde cuánto hay que dar boleta en Chile, qué pasó con el mínimo de $180 y qué significa para el almacén y la panadería que venden de a poco.',
  }),

  // LAS HERRAMIENTAS (24-11-2026): planillas gratis para el que busca "en
  // Excel" y todavía no compra. Se bajan sin registrarse; la página termina
  // mostrando cómo se hace lo mismo en HiGestio, con la prueba.
  '/herramientas/cuadre-de-caja-diario': Object.freeze({
    grupo: 'herramientas',
    nombre: 'Cuadre de caja diario',
    titulo: 'Cuadre de caja diario en Excel: planilla gratis | HiGestio',
    ogTitulo: 'Planilla de cuadre de caja diario, gratis',
    descripcion:
      'Planilla gratis para el cuadre de caja diario: el fondo, las ventas, los billetes que contaste y si cuadró, faltó o sobró. Con la hoja del mes. Sin registrarte.',
  }),
  '/herramientas/inventario-en-excel': Object.freeze({
    grupo: 'herramientas',
    nombre: 'Inventario en Excel',
    titulo: 'Planilla de inventario en Excel gratis para tu negocio | HiGestio',
    ogTitulo: 'Planilla de inventario en Excel, gratis',
    descripcion:
      'Inventario del negocio en Excel, gratis: el stock con lo que entra y sale, lo que hay que reponer, la plata en el estante y la hoja para contar.',
  }),
  '/herramientas/cuaderno-de-fiados': Object.freeze({
    grupo: 'herramientas',
    nombre: 'Cuaderno de fiados',
    titulo: 'Cuaderno de fiados para imprimir, gratis en Excel | HiGestio',
    ogTitulo: 'Cuaderno de fiados para imprimir, gratis',
    descripcion:
      'La libreta de fiado para imprimir, una hoja por cliente con lo fiado, lo abonado y lo que debe. O en Excel, con el tope de cada uno y el total por cobrar.',
  }),
})

/** Las rutas de un grupo de páginas de contenido, en el orden de la tabla. */
export function rutasDelGrupo(grupo) {
  return Object.keys(PAGINAS).filter((ruta) => PAGINAS[ruta].grupo === grupo)
}

/** Para meter texto en un atributo o en un elemento sin romper el HTML. */
export function escaparHtml(texto) {
  return String(texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Las etiquetas que reemplazan a `<title>HiGestio</title>` en una página
 * pública: título, descripción, canonical, Open Graph y la tarjeta grande de
 * X (Twitter). Todo con la dirección absoluta, que es lo que piden los
 * buscadores y las aplicaciones de mensajes.
 */
export function cabezaHtml(ruta) {
  const pagina = Object.hasOwn(PAGINAS, ruta) ? PAGINAS[ruta] : undefined
  if (pagina === undefined) throw new Error(`No hay cabeza para ${ruta}`)
  const e = escaparHtml
  const direccion = `${ORIGEN_CANONICO}${ruta}`
  return [
    `<title>${e(pagina.titulo)}</title>`,
    `<meta name="description" content="${e(pagina.descripcion)}">`,
    `<link rel="canonical" href="${e(direccion)}">`,
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="HiGestio">',
    '<meta property="og:locale" content="es_CL">',
    `<meta property="og:url" content="${e(direccion)}">`,
    `<meta property="og:title" content="${e(pagina.ogTitulo)}">`,
    `<meta property="og:description" content="${e(pagina.descripcion)}">`,
    `<meta property="og:image" content="${e(IMAGEN_PARA_COMPARTIR)}">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta property="og:image:alt" content="Logo de HiGestio">',
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${e(pagina.ogTitulo)}">`,
    `<meta name="twitter:description" content="${e(pagina.descripcion)}">`,
    `<meta name="twitter:image" content="${e(IMAGEN_PARA_COMPARTIR)}">`,
  ].join('\n    ')
}

/** La etiqueta del cascarón que se reemplaza, tal como la deja Vite. */
export const TITULO_DEL_CASCARON_HTML = `<title>${TITULO_DEL_CASCARON}</title>`

/**
 * El cascarón con la cabeza de una página. Si no encuentra el título que
 * reemplaza (alguien cambió index.html), devuelve `null`: mejor servir el
 * cascarón de siempre que uno con dos títulos.
 */
export function cascaronConCabeza(html, ruta) {
  if (!html.includes(TITULO_DEL_CASCARON_HTML)) return null
  return html.replace(TITULO_DEL_CASCARON_HTML, () => cabezaHtml(ruta))
}

/**
 * LAS PÁGINAS QUE SE PRERENDERIZAN y el archivo donde queda cada una, en
 * `prerender/`, fuera de dist para que nadie las pida directo. `/boleta` no:
 * su único contenido es un formulario, y con la cabeza le basta.
 */
export const PAGINAS_PRERENDERIZADAS = Object.freeze(
  Object.fromEntries(
    Object.keys(PAGINAS)
      .filter((ruta) => ruta !== '/boleta')
      // La portada es inicio.html; las demás, su ruta sin la primera barra y
      // con las de adentro cambiadas por guiones (/guias/x queda guias-x.html).
      .map((ruta) => [ruta, ruta === '/' ? 'inicio.html' : `${ruta.slice(1).replaceAll('/', '-')}.html`]),
  ),
)

/**
 * LOS DATOS ESTRUCTURADOS DE LA PORTADA (schema.org), para que Google sepa
 * quién está detrás del sitio, cómo se llama y cuánto cuesta.
 *
 * Todo sale de los datos que la vitrina y los términos ya muestran (los planes,
 * el proveedor y el correo, leídos del build): si cambia un precio, cambia acá
 * sin que nadie se acuerde. Nada escrito a mano.
 *
 * PROHIBIDO agregar `aggregateRating`, `review`, `FAQPage` o `HowTo`: no hay
 * reseñas, inventarlas es motivo de sanción manual, y las preguntas
 * frecuentes ya no salen en los resultados de Google.
 * https://developers.google.com/search/docs/appearance/structured-data/software-app
 *
 * Por lo mismo, la Prueba de resultados enriquecidos de Google marca la
 * aplicación con error ("falta aggregateRating o review") y no le da la ficha
 * con estrellas: es lo esperado, y NO se arregla inventando una nota. Lo que
 * se revisa es que validator.schema.org lea el grafo sin errores.
 *
 * La dirección es la del domicilio de los términos (Tomé), y tiene que
 * coincidir con el perfil de Google del negocio.
 */
export function jsonLdDeLaPortada({ planes, proveedor, correo }) {
  const sitio = `${ORIGEN_CANONICO}/`
  const organizacion = `${ORIGEN_CANONICO}/#organizacion`
  const [localidad, region] = String(proveedor.domicilio)
    .split(',')
    .map((parte) => parte.trim())
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': organizacion,
        name: 'HiGestio',
        legalName: proveedor.razonSocial,
        taxID: proveedor.rut,
        url: sitio,
        logo: `${ORIGEN_CANONICO}/marca/logo-cuadrado-azul.png`,
        email: correo,
        address: {
          '@type': 'PostalAddress',
          addressLocality: localidad,
          addressRegion: region,
          addressCountry: 'CL',
        },
        // Solo las direcciones confirmadas. Instagram y YouTube entran cuando
        // Danilo confirme las suyas.
        sameAs: ['https://www.linkedin.com/company/higestio'],
      },
      {
        '@type': 'WebSite',
        '@id': `${ORIGEN_CANONICO}/#sitio`,
        name: 'HiGestio',
        alternateName: 'Hi Gestio',
        url: sitio,
        inLanguage: 'es-CL',
        publisher: { '@id': organizacion },
      },
      {
        '@type': 'SoftwareApplication',
        name: 'HiGestio',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        url: sitio,
        inLanguage: 'es-CL',
        publisher: { '@id': organizacion },
        // Cada plan por mes y, desde el 11-10-2026, también por año (diez
        // meses por doce): los dos precios que muestra la vitrina.
        offers: planes.flatMap((plan) => [
          oferta(`Plan ${plan.nombre}`, plan.precio, 'MON'),
          ...(typeof plan.precioAnual === 'number' ? [oferta(`Plan ${plan.nombre} anual`, plan.precioAnual, 'ANN')] : []),
        ]),
      },
    ],
  }
}

/** Una oferta de schema.org: el precio en pesos con IVA, por mes (`MON`) o por año (`ANN`). */
function oferta(nombre, precio, unidad) {
  return {
    '@type': 'Offer',
    name: nombre,
    price: precio,
    priceCurrency: 'CLP',
    url: `${ORIGEN_CANONICO}/#precios`,
    priceSpecification: {
      '@type': 'UnitPriceSpecification',
      price: precio,
      priceCurrency: 'CLP',
      valueAddedTaxIncluded: true,
      referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: unidad },
    },
  }
}

/**
 * El bloque `<script type="application/ld+json">`. Un `<` dentro del JSON se
 * escribe `\u003c`: así ningún texto puede cerrar la etiqueta antes de tiempo.
 *
 * La política de contenido no lo bloquea: un script de datos no se ejecuta, y
 * el navegador lo descarta antes de mirar la política.
 */
export function scriptJsonLd(datos) {
  const json = JSON.stringify(datos).replace(/</g, '\\u003c')
  return `<script type="application/ld+json">${json}</script>`
}
