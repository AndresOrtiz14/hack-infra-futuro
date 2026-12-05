import { enlaceAlRegistro } from '../landing'
import type { PaginaDeContenido } from './tipos'

/**
 * LAS FUNCIONES: una página por cada cosa que hace el sistema (24-11-2026).
 *
 * La portada dice "software de gestión integral para pymes"; estas páginas son
 * las que lo hacen creíble, una por función, cada una con la búsqueda que
 * persigue en su h1. Cada promesa se miró contra el código de hoy:
 *
 * - Sin internet vende SOLO la caja para Windows y Mac (`caja-instalada/`): la
 *   boleta sale con un folio apartado antes (`folios-propios.ts`) o con el
 *   comprobante provisorio (`papel-provisorio.ts`), y llega al SII cuando la
 *   venta sube (`cola.ts`). Fiar, facturar, el descuento con clave y mover la
 *   caja esperan la conexión (`sin-internet.ts`).
 * - Las máquinas conectadas son Mercado Pago Point y TUU, y cobran desde Vender
 *   en el navegador: la caja instalada anota débito o crédito a mano. La boleta
 *   la emite HiGestio; el aviso del modelo de emisión es `avisoTributario`.
 * - La balanza no se enchufa: se lee la etiqueta que imprime (`lib/balanza.ts`).
 * - Para el contador baja el libro de ventas, el de compras y el de guías
 *   (`ParaElContador.tsx`). No hay contabilidad, declaraciones ni sueldos.
 * - UN SOLO PLAN, CON TODO (25-11-2026): varios locales, producción y
 *   recetas, que eran del plan Pyme, vienen incluidos. Lo que suma locales o
 *   personas es un adicional, y su precio lo pone la caja del precio.
 *
 * Ninguna escribe precios: los pone la caja del precio, según `plan`.
 */
export const PAGINAS_DE_FUNCION: PaginaDeContenido[] = [
  {
    ruta: '/punto-de-venta',
    h1: 'Sistema de punto de venta en Chile, con la boleta al SII.',
    bajada:
      'Pasas el lector, cobras con el medio que pague el cliente y la boleta electrónica sale al SII. En el computador, la tablet o el celular que ya tienes, sin instalar nada.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    visual: { tipo: 'pantalla', codigo: 'mostrador' },
    secciones: [
      {
        titulo: 'Pasas el producto y entra a la cuenta.',
        parrafos: [
          'El lector de códigos de barras se enchufa y funciona: pasas el producto y entra a la cuenta. Si la misma mercadería tiene dos códigos, porque cambió de envase, la encuentra igual, sin una ficha repetida.',
          'Lo que no tiene código lo buscas por nombre o lo tocas en la grilla, donde están lo más vendido y cada estante de tu negocio. Para llevar varios, escribes la cantidad antes del nombre, como "6 bebida", y entran las seis de una.',
          'Si te piden algo que no está cargado, lo cobras igual, con su precio, en un renglón aparte. El cliente no espera a que crees la ficha.',
        ],
        lista: [
          'F2 cobra, F3 te dice un precio sin tocar la cuenta y F4 cambia entre boleta y factura',
          'Lo que se vende por kilo pregunta cuánto lleva, en peso o en plata',
          'Cada cliente puede tener sus precios especiales, y el mostrador los cobra solo',
        ],
        visual: { tipo: 'video', codigo: 'vender-con-boleta' },
      },
      {
        titulo: 'Cobras con el medio que pague el cliente.',
        parrafos: [
          'Efectivo, débito, crédito, transferencia o fiado, a un toque. En efectivo escribes con cuánto paga y el vuelto sale grande en la pantalla, redondeado a $10 como pide la ley, sin hacer la cuenta de cabeza.',
          'Si paga una parte en efectivo y el resto con tarjeta, lo cobras así. Cada parte entra a la caja de su medio, y el cierre cuadra.',
          'Con una máquina Mercado Pago Point o TUU conectada, tocas Tarjeta y el monto llega solo a la máquina. Ella dice si fue débito o crédito, y nadie tipea el total dos veces.',
        ],
        visual: { tipo: 'pantalla', codigo: 'mostrador-cuenta' },
      },
      {
        titulo: 'La boleta sale al SII cuando cobras.',
        parrafos: [
          'Al cobrar, la boleta electrónica se firma con tu certificado digital, se manda al SII y sale en la impresora térmica de 80 mm, con un código para que el cliente la consulte desde su celular. Si te piden factura, eliges al cliente y sale la factura.',
          'Cada venta queda en Mis ventas con su estado ante el SII. Si alguna no fue aceptada, ahí mismo la corriges y la reenvías.',
          'Si todavía no emites, vendes con comprobante interno mientras haces el trámite. Cuando ya emites, el mostrador parte en boleta.',
        ],
        visual: { tipo: 'boleta' },
      },
      {
        titulo: 'Cada uno con su usuario, y tú ves lo que pasa.',
        parrafos: [
          'Cada persona entra con su usuario y su clave. Tú decides quién puede fiar y hasta qué porcentaje de descuento se hace sin pedir permiso; si alguien se pasa, lo autoriza un administrador con su clave.',
          'Si la caja quedó cerrada, se puede vender igual para no frenar la fila, pero el mostrador te avisa que lo que entre no va al cuadre hasta que la abras.',
          'Y cada venta descuenta del stock en el momento: al final del día sabes lo que vendiste y lo que te queda en el estante.',
        ],
        visual: { tipo: 'pantalla', codigo: 'ventas' },
      },
    ],
    preguntas: [
      {
        pregunta: '¿Necesito comprar un equipo especial?',
        respuesta:
          'No. Anda en el navegador del computador, el notebook, la tablet o el celular que ya tienes. El lector de códigos se enchufa y la boleta está hecha para la impresora térmica de 80 mm. Si prefieres un programa solo para vender, está la caja para Windows y Mac.',
      },
      {
        pregunta: '¿Pueden vender dos personas a la vez?',
        respuesta:
          'Sí. Cada una entra con su usuario desde su equipo, y las ventas caen en la caja del mismo local. El plan trae dos personas, y si atienden más, las sumas como adicionales.',
      },
      {
        pregunta: '¿Qué pasa si se corta internet?',
        respuesta:
          'En el navegador necesita internet. La caja para Windows y Mac sigue vendiendo e imprimiendo si se corta, y sube las ventas sola cuando vuelve la conexión.',
      },
      {
        pregunta: '¿Puedo dar factura desde el mismo mostrador?',
        respuesta:
          'Sí. Eliges al cliente, con su RUT, razón social, giro, dirección y comuna en la ficha, y cobras. Si le falta un dato, el mostrador te dice cuál antes de cobrar, no después.',
      },
      {
        pregunta: '¿Me ayudan a cargar mis productos?',
        respuesta:
          'Sí. Si tienes tu lista de productos en Excel, la subimos nosotros. Los que lleguen después los creas desde Productos, con su código, su precio y su costo.',
      },
    ],
    relacionadas: ['/boleta-y-factura-electronica', '/control-de-stock', '/punto-de-venta-sin-internet', '/software-para-minimarket'],
    plan: 'higestio',
  },

  {
    ruta: '/boleta-y-factura-electronica',
    h1: 'Sistema de boleta electrónica al SII, con factura y notas de crédito.',
    bajada:
      'Boleta, factura, notas de crédito y débito y guía de despacho, desde la misma caja donde cobras. Si el SII rechaza una, la corriges y la reenvías sin llamar a nadie.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    visual: { tipo: 'pantalla', codigo: 'ventas' },
    secciones: [
      {
        titulo: 'Cobras y la boleta sale al SII.',
        parrafos: [
          'No hay un sistema para vender y otro para emitir. Al cobrar, la boleta se firma con tu certificado digital, se manda al SII y sale en la impresora térmica de 80 mm con lo que el SII pide en el papel.',
          'Debajo va un código que el cliente escanea con su celular para ver su boleta en higestio.com/boleta, aunque pierda el papel.',
          'Boletas y facturas sin límite de documentos: la conexión con el SII es nuestra y no se cobra por documento.',
        ],
        visual: { tipo: 'boleta' },
      },
      {
        titulo: 'La factura, con los datos del cliente.',
        parrafos: [
          'Para facturar eliges al cliente en el mostrador. Su ficha guarda el RUT, la razón social, el giro, la dirección y la comuna, y si falta alguno, el mostrador te dice cuál antes de cobrar.',
          'Cuando el SII acepta la factura, el sistema le manda el XML al correo de intercambio del cliente, como pide la ley. Si te dice que no le llegó, se la vuelves a mandar.',
          'Si despachas antes de facturar, haces la guía de despacho electrónica con tus folios de guía. Después facturas desde la misma guía, y el stock no baja dos veces.',
        ],
        visual: { tipo: 'pantalla', codigo: 'mostrador' },
      },
      {
        titulo: 'Si el SII no la acepta, la corriges ahí mismo.',
        parrafos: [
          'La venta ya pasó: se cobró y la mercadería salió. Lo que falló es el documento. En Mis ventas cada boleta tiene su estado, y la que el SII no aceptó dice por qué.',
          'Desde ahí tienes dos caminos: corregir los datos y volver a mandarla, o anular la venta devolviendo la plata. Sin llamar a soporte y sin rehacer la venta en el mostrador.',
        ],
        visual: { tipo: 'video', codigo: 'vender-con-boleta' },
      },
      {
        titulo: 'Notas de crédito y débito, para corregir lo emitido.',
        parrafos: [
          'Una boleta emitida no se borra: se anula con una nota de crédito. Eliges la venta, marcas lo que se devuelve, entero o solo una parte, y la mercadería vuelve al stock. La nota dice cómo le devolviste la plata al cliente.',
          'La nota de débito es al revés: cobra algo encima de una venta ya emitida, como un flete que no se cargó, un interés por pagar tarde o un precio que salió más barato de lo que era.',
          'Las dos quedan en el libro de ventas del mes, la de crédito restando y la de débito sumando, listas para tu contador.',
        ],
      },
      {
        titulo: 'Tus folios y tu certificado, sin perderte en el sitio del SII.',
        parrafos: [
          'Para emitir necesitas tu certificado digital y tus folios. Adentro te decimos dónde comprar el certificado, y los folios se los pides al SII desde la misma pantalla, sin entrar a su sitio.',
          'Si quieres, el sistema los pide solo cuando se están acabando. Y si tu negocio nunca ha emitido con otro sistema, el SII pide un trámite antes de empezar: lo hacemos contigo.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿Qué necesito para empezar a emitir?',
        respuesta:
          'Tu certificado digital y tus folios del SII. Adentro te decimos dónde comprar el certificado y cómo pedir los folios, con el enlace a la página exacta. Si tu negocio nunca ha emitido con otro sistema, el trámite lo hacemos contigo.',
      },
      {
        pregunta: 'Hoy emito en el sistema gratuito del SII. ¿Puedo cambiarme?',
        respuesta:
          'Sí. El cambio tiene sus pasos ante el SII, con el certificado y los folios, y los contamos en la guía para dejar el e-Boleta del SII. Desde ese día la boleta sale sola al cobrar, sin hacerla aparte.',
      },
      {
        pregunta: '¿Cómo anulo una boleta?',
        respuesta:
          'Con una nota de crédito, desde la venta en Mis ventas: Anular con nota de crédito. Puedes devolver todo o solo una parte, y lo devuelto vuelve al stock.',
      },
      {
        pregunta: '¿Hay un límite de boletas al mes?',
        respuesta: 'No. Boletas y facturas, sin límite de documentos, en el plan.',
      },
      {
        pregunta: '¿Y si todavía no quiero emitir?',
        respuesta:
          'Puedes vender con comprobante interno, que no es un documento tributario. Cuando cargues tus folios, el mostrador pasa a la boleta.',
      },
    ],
    relacionadas: ['/punto-de-venta', '/para-tu-contador', '/guias/cambiarse-del-e-boleta-del-sii', '/guias/anular-boleta-electronica'],
    plan: 'higestio',
  },

  {
    ruta: '/control-de-stock',
    h1: 'Control de stock y ventas en un solo sistema.',
    bajada:
      'Cada venta descuenta del stock y te avisa lo que se está acabando. Las compras lo suben, cuentas el inventario de a un estante y la diferencia te la dice en plata.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    visual: { tipo: 'pantalla', codigo: 'stock' },
    secciones: [
      {
        titulo: 'Vendes y el stock baja solo.',
        parrafos: [
          'No hay que anotar nada aparte: cada venta del mostrador descuenta del stock en el momento, y cada nota de crédito devuelve al estante lo que volvió.',
          'Lo que se vende por kilo baja en kilos. Si te piden tres paltas y la palta se vende por kilo, el stock baja lo que pesan, no tres kilos.',
          'En Stock ves cuánto hay de cada producto y cuánta plata tienes en el estante, valorizada a lo que te costó. Cada producto tiene su historial: cada venta, compra, merma o recuento que lo movió, con su fecha.',
        ],
        visual: { tipo: 'video', codigo: 'stock-y-compras' },
      },
      {
        titulo: 'Te avisa antes de que se acabe.',
        parrafos: [
          'Cada producto lleva su mínimo. Cuando queda bajo él aparece en Para reponer, y el Resumen te lo pone entre lo que hay que atender hoy, junto con lo que ya se acabó.',
          'Así haces el pedido al proveedor mirando la lista, no recorriendo los estantes. Y si algo quedó en negativo, sale primero: el papel y el estante no coinciden, y hay que recontarlo.',
        ],
      },
      {
        titulo: 'Las compras suben el stock.',
        parrafos: [
          'Cuando llega el proveedor anotas su factura y la mercadería entra sola al stock, con su costo. La factura puede llegar sola a tu casilla de correo, la subes en XML o le sacas una foto con el celular.',
          'Lo que se echó a perder o se rompió se anota como merma, valorizada al costo. En la pestaña Mermas ves cuánto se perdió en los últimos 30 días, en plata.',
        ],
        visual: { tipo: 'pantalla', codigo: 'compras' },
      },
      {
        titulo: 'Cuentas de a un estante, y la diferencia en plata.',
        parrafos: [
          'Contar todo el local en un día no lo hace nadie. Por eso el inventario se cuenta de a un estante: eliges uno, pasas cada producto por el lector y cada pasada suma uno. Terminas ese estante, lo ajustas y sigues otro día.',
          'Lo que se vende mientras cuentas no se pierde: cada número recuerda a qué hora se escribió, y la diferencia se aplica contra lo que había a esa hora.',
          'Al final te dice cuánto falta o sobra en plata, no solo en unidades. Si prefieres contar en papel, bajas la planilla, la llenas y la subes.',
        ],
      },
      {
        titulo: 'Cambias los precios de una.',
        parrafos: [
          'El que vuelve de la feria con precios nuevos los rehace de corrido en Cambiar precios, viendo el precio anterior y cuánto le deja cada producto contra su costo. Solo se guarda lo que cambias.',
          'Para subir o bajar todo un estante le pones un porcentaje, y listo.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿Tengo que cargar todos mis productos a mano?',
        respuesta:
          'No. Si tienes tu lista en Excel, la subimos nosotros. Los que lleguen después los creas desde Productos, con su código de barras, su precio y su costo.',
      },
      {
        pregunta: '¿Me sirve el lector de códigos que ya tengo?',
        respuesta:
          'Sí. Se enchufa y funciona, en la venta y al contar el inventario. Lee los códigos de 12 y de 13 dígitos, que la pistola manda de una u otra forma.',
      },
      {
        pregunta: '¿Puedo llevar el stock separado por local?',
        respuesta:
          'Sí. Cada local lleva su stock y te mandas mercadería entre ellos con traspasos. El plan trae un local, y cada sucursal se suma como adicional.',
      },
      {
        pregunta: '¿Qué pasa si vendo algo que el sistema dice que no hay?',
        respuesta:
          'Se vende igual, para no frenar la fila, y el producto queda en negativo arriba de la lista de Stock, para que lo recuentes.',
      },
      {
        pregunta: '¿Puedo bajar el stock a Excel?',
        respuesta: 'Sí, la lista entera, con Bajar a Excel, desde la misma pantalla de Stock.',
      },
    ],
    relacionadas: ['/compras-y-proveedores', '/punto-de-venta', '/software-para-minimarket', '/sistema-para-botilleria'],
    plan: 'higestio',
  },

  {
    ruta: '/compras-y-proveedores',
    h1: 'Compras y proveedores: anotas la factura y el stock sube solo.',
    bajada:
      'La factura del proveedor entra al stock con su costo y su IVA, y ves lo que le debes a cada uno y cuándo vence, sin la carpeta de facturas al lado.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    visual: { tipo: 'pantalla', codigo: 'compras' },
    secciones: [
      {
        titulo: 'Llega el proveedor y la mercadería entra.',
        parrafos: [
          'Anotar la compra suma la mercadería al stock del local y deja anotado lo que le debes al proveedor. El costo de cada producto se recalcula con lo que pagaste, así lo que te deja cada uno se calcula con números de verdad.',
          'El neto, el IVA y el total quedan separados, y en las bebidas y los licores también el impuesto adicional, por código. Es lo que después va al libro de compras.',
        ],
        visual: { tipo: 'video', codigo: 'stock-y-compras' },
      },
      {
        titulo: 'Cuatro formas de traer la factura.',
        parrafos: [
          'Elige la que te acomode en cada caso. En las tres primeras no tipeas los renglones: el sistema lee la factura, cuadra los montos y propone un producto tuyo para cada renglón.',
        ],
        lista: [
          'Llega sola: el proveedor la manda al correo de tu casilla de facturas y aparece en Compras',
          'Subes el XML que te llegó al correo',
          'Le sacas una foto con el celular, escaneando el QR que pegas junto a la caja, sin entrar con usuario',
          'La anotas a mano, renglón por renglón',
        ],
      },
      {
        titulo: 'Tú revisas y confirmas.',
        parrafos: [
          'Antes de que entre al stock miras cada renglón: confirmas el producto propuesto o lo cambias, dices si venía en cajas y marcas lo que no es mercadería. Recién al confirmar sube el stock.',
          'La foto la saca cualquiera del equipo cuando llega el camión, y la factura cae en el computador para que alguien la revise con calma.',
          'Lo que llega a la casilla trae la revisión del timbre: si no se pudo verificar, se marca en rojo, porque la casilla es una dirección pública y alguien podría mandarte una factura falsa.',
        ],
      },
      {
        titulo: 'Lo que le debes a cada proveedor, a la vista.',
        parrafos: [
          'Arriba ves cuánto falta por pagar. Eliges un proveedor y ves sus facturas, cuáles están pagadas y cuáles no.',
          'Cada factura puede llevar la fecha en que vence, y el sistema te dice cuánto falta o si ya se pasó. Pagas entera o abonas una parte, como cuando el distribuidor cobra de a poco, y el pago sale de la caja o del banco, según elijas.',
        ],
      },
      {
        titulo: 'Tus proveedores, en un solo lugar.',
        parrafos: [
          'Cada proveedor con su RUT y sus datos. Lo creas una vez y después cada compra se anota contra él.',
          'Lo que compras en la feria con boleta, o sin papel, también se anota: cuenta para el costo y para lo que te deja cada producto, pero no entra al libro de compras, porque no da crédito fiscal.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿Tengo que tipear cada factura?',
        respuesta:
          'No. La que llega a tu casilla de facturas, la que subes en XML y la que fotografías con el celular se leen solas: tú revisas los renglones y confirmas. A mano solo si no tienes ninguna de las tres.',
      },
      {
        pregunta: '¿Cómo conecto la casilla de facturas?',
        respuesta:
          'Una vez. En Compras te decimos cuál es la dirección de tu casilla y cómo conectarla. Desde ahí, lo que tus proveedores manden a ese correo aparece solo.',
      },
      {
        pregunta: '¿Qué pasa si anoto mal una compra?',
        respuesta:
          'La anulas, y el stock y el costo que esa compra había movido vuelven atrás. Después la anotas de nuevo, bien.',
      },
      {
        pregunta: '¿Las compras llegan al libro para el contador?',
        respuesta:
          'Las facturas sí. El libro de compras del mes las trae con su neto, su IVA y los otros impuestos, y las notas de crédito del proveedor restando.',
      },
      {
        pregunta: '¿Y los gastos que no son mercadería?',
        respuesta:
          'La luz, el arriendo o el gas van en Gastos, con su factura y su IVA si la tienen, y salen de la caja o del banco, según cómo los pagaste.',
      },
    ],
    relacionadas: ['/control-de-stock', '/para-tu-contador', '/caja-y-gastos', '/sistema-para-botilleria'],
    plan: 'higestio',
  },

  {
    ruta: '/fiado',
    h1: 'Fiado con tope: el cuaderno de fiados, ahora en tu caja.',
    bajada:
      'Cada vecino con su cuenta, su tope y los días que lleva sin pagar. Anotas el fiado al cobrar, recibes abonos y sabes quién te debe cuánto, desde el computador o el celular.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    visual: { tipo: 'pantalla', codigo: 'fiado' },
    secciones: [
      {
        titulo: 'Fías desde el mismo mostrador.',
        parrafos: [
          'Al cobrar eliges Fiado y el cliente. La venta sale con su boleta, como cualquier otra, y lo que se llevó queda cargado en su cuenta. No hay que anotarlo en otro lado.',
          'Antes de cobrar ves cuánto debe y de qué tope. Si con esa compra se pasa del tope que le pusiste, el mostrador frena la venta. Si igual le quieres fiar, le subes el tope en su ficha.',
          'Fiar es prestar tu plata, así que es un permiso: tú decides quién del equipo puede hacerlo, y el que no lo tiene no ve el botón.',
        ],
        visual: { tipo: 'video', codigo: 'fiado' },
      },
      {
        titulo: 'Quién te debe, cuánto y desde cuándo.',
        parrafos: [
          'En Fiado está el total por cobrar y cada cliente con lo que debe y cuánto le queda de su tope. Lo ordenas por lo que deben o por los días que llevan sin pagar, que es la lista para salir a cobrar.',
          'Cada cuenta dice desde cuándo debe y cuándo fue su último pago. Así el que debe hace tres meses no se ve igual que el que fió ayer. Y en Clientes ves, de cada uno, lo que debe y lo que te ha comprado.',
          'Y si el fiado de alguien pasa su tope, el Resumen te lo avisa entre lo que hay que atender hoy.',
          'Si devuelve algo que se llevó fiado, la nota de crédito le baja la deuda, y en su cuenta queda como devolución, con lo que devolvió.',
        ],
      },
      {
        titulo: 'Abonos, y la cuenta para mostrarle al vecino.',
        parrafos: [
          'Cuando el vecino abona, anotas cuánto y con qué pagó. La plata entra a la caja con ese medio, así el cierre del día la considera, y la deuda baja en el momento.',
          'Si te pregunta qué debe, abres su cuenta: qué se llevó y qué pagó, en orden, con la venta detrás de cada renglón. La imprimes o se la mandas por mensaje desde ahí mismo.',
          'Bajar una deuda sin que entre plata, que es perdonarla, pide la clave de un administrador. Así nadie borra un fiado por su cuenta.',
        ],
        visual: { tipo: 'pantalla', codigo: 'caja' },
      },
      {
        titulo: 'Lo que ya debían en el cuaderno, también.',
        parrafos: [
          'Al empezar, lo que el barrio ya te debía no se pierde: lo cargas como deuda de antes en la cuenta de cada cliente, sin inventar ventas que nunca pasaron por el mostrador.',
          'Desde ese día, cada fiado nuevo se anota solo al cobrar, y el cuaderno puede quedarse en el cajón.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿Funciona en el celular?',
        respuesta:
          'Sí. Entras desde el navegador del celular con tu usuario y ves el fiado de cada cliente, sin bajar ninguna aplicación.',
      },
      {
        pregunta: '¿Puedo ponerle un tope distinto a cada cliente?',
        respuesta:
          'Sí, en la ficha de cada cliente. El que no lleva tope no se frena, así que ponlo a los que te preocupan.',
      },
      {
        pregunta: '¿El fiado lleva boleta?',
        respuesta:
          'Sí. La venta se emite al momento, con su boleta, y la deuda queda en la cuenta del cliente. Cuando paga, el abono entra a la caja con el medio que usó.',
      },
      {
        pregunta: '¿Quién puede fiar en mi negocio?',
        respuesta:
          'Solo quien tiene el permiso de Fiado. Se lo das o se lo quitas en Usuarios, persona por persona, y el que no lo tiene no ve el botón en el mostrador.',
      },
      {
        pregunta: '¿Se puede fiar sin internet?',
        respuesta:
          'No. El tope y lo que ya debe el cliente están en el sistema, y fiar sin mirarlos es prestar plata a ciegas. La caja para Windows y Mac te pide cobrar con otro medio o esperar la conexión.',
      },
    ],
    relacionadas: ['/punto-de-venta', '/caja-y-gastos', '/software-para-minimarket'],
    plan: 'higestio',
  },

  {
    ruta: '/caja-y-gastos',
    h1: 'Sistema de caja para tu negocio, con el cuadre de cada turno.',
    bajada:
      'Abres con el fondo, anotas lo que sacas o pones y al cerrar cuentas una vez: el sistema ya sabe cuánto debería haber. Los gastos, con su factura y su IVA.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    visual: { tipo: 'pantalla', codigo: 'caja' },
    secciones: [
      {
        titulo: 'Abres con el fondo de siempre.',
        parrafos: [
          'Al abrir, la caja te propone con cuánto partes: lo que dejaste al cerrar la vez anterior. Si lo que cuentas no calza, te muestra la diferencia antes de partir, no al final del día.',
          'La plata de cada venta al contado entra sola. Si sacas plata para pagarle al de las bebidas o pones sencillo, lo anotas con su motivo y el cuadre lo considera.',
          'Si se te olvidó abrirla, puedes vender igual: el mostrador te avisa que lo que entre no va al cuadre hasta que la abras.',
        ],
      },
      {
        titulo: 'Cierras contando una sola vez.',
        parrafos: [
          'Al terminar el turno cuentas la plata del cajón y anotas el total del cierre de la máquina de tarjetas. El sistema compara con lo que debería haber y te dice si cuadró, faltó o sobró, en el cajón y en la máquina.',
          'El cajero cuenta sin ver la cifra. Lo que debería haber lo ve un administrador, y al cajero le llega el resultado después de cerrar: así cuenta la plata, no hacia el número.',
          'Al cerrar te pregunta cuánto dejas en el cajón para mañana, y lo demás queda anotado como retiro. El sencillo de siempre no aparece al otro día como un faltante.',
        ],
        visual: { tipo: 'video', codigo: 'cierre-de-caja' },
      },
      {
        titulo: 'Cada cierre, guardado.',
        parrafos: [
          'Cada cierre queda con quién lo hizo, lo contado y la diferencia. Lo abres cuando quieras y lo imprimes en la térmica.',
          'Un cierre ya hecho se reabre solo con la clave de un administrador. Y si la caja quedó abierta de otro día, el Resumen te lo pone entre lo urgente.',
        ],
      },
      {
        titulo: 'Los gastos, con su factura y su IVA.',
        parrafos: [
          'La luz, el arriendo, el gas o lo que le pagaste al maestro: lo anotas en Gastos con su categoría, y sale solo de la cuenta que elijas. Si salió del cajón, el cierre ya lo sabe y cuadra.',
          'Si el gasto trae factura, anotas su IVA aparte. Las categorías las armas tú, y los gastos del mes se bajan a Excel.',
          'Anular un gasto de hoy que anotaste tú es un toque. Uno de otro día, o que anotó otra persona, pide la clave de un administrador.',
        ],
      },
      {
        titulo: 'Si necesitas más, la caja con banco y tarjetas.',
        parrafos: [
          'Todo negocio parte con la caja simple: abrir, sacar plata y cerrar. Si necesitas varias cuentas, pasar plata al banco o conciliar lo que la máquina de tarjetas te abonó, la cambias al pie de la misma caja, sin perder nada de lo anotado.',
          'Con la caja con banco, el cierre va paso a paso: el efectivo contado billete por billete o en total, la tarjeta con el voucher de cierre y las transferencias una por una, para compararlas con los comprobantes.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿Mis cajeros pueden cerrar sin ver cuánto debería haber?',
        respuesta:
          'Sí, y es así desde el primer día. El que no es administrador cuenta y cierra sin ver la cifra esperada, y el resultado le llega después. Tú ves lo esperado, lo contado y la diferencia.',
      },
      {
        pregunta: '¿Cómo cuadro la máquina de tarjetas?',
        respuesta:
          'Al cerrar anotas el total del voucher de cierre de tu máquina. Si cobras con Mercado Pago Point o TUU conectada, cada venta con tarjeta ya está en el turno, y el cierre compara contra ese total.',
      },
      {
        pregunta: '¿El redondeo del efectivo me descuadra la caja?',
        respuesta:
          'No. El vuelto se redondea a $10 y la diferencia de monedas queda anotada aparte, así el cierre no se descuadra por monedas.',
      },
      {
        pregunta: '¿Los gastos llegan al libro del contador?',
        respuesta:
          'Al libro de compras entran las facturas de proveedor que anotas en Compras. Los gastos los bajas a Excel desde Gastos, para mandárselos junto con los libros.',
      },
    ],
    relacionadas: ['/fiado', '/con-mercado-pago-point', '/para-tu-contador', '/software-para-minimarket'],
    plan: 'higestio',
  },

  {
    ruta: '/varios-locales',
    h1: 'Sistema para varios locales: cada uno con su stock y su caja.',
    bajada:
      'Una sola cuenta para todos tus locales. Cada uno vende con su stock y cuadra su caja, te mandas mercadería entre ellos y cada persona trabaja en los suyos. El plan trae un local, y cada sucursal se suma con dos personas más.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    visual: { tipo: 'pantalla', codigo: 'caja' },
    secciones: [
      {
        titulo: 'Cada local, con lo suyo.',
        parrafos: [
          'Cada local tiene su stock, su caja y sus turnos. Lo que se vende en un local baja de su estante, y su cierre cuadra con la plata de su cajón.',
          'Un producto se puede apagar en un local: ahí no aparece en el mostrador ni en el conteo, y su stock se conserva. El inventario también se cuenta local por local.',
          'Las compras son del negocio, porque la factura es a tu RUT, pero la mercadería entra al stock del local donde la recibes. Y una devolución se hace en un local: ahí vuelve la mercadería y de su caja sale la plata.',
        ],
        visual: { tipo: 'pantalla', codigo: 'stock' },
      },
      {
        titulo: 'Todos los locales juntos, cuando quieres verlos.',
        parrafos: [
          'El administrador puede mirar Todos los locales: la caja, el stock y los gastos del negocio entero, cada cosa con el local al que pertenece. Para vender o mover plata, elige un local.',
          'Los gastos pueden ser de un local o generales del negocio, como el contador o el sistema, y los ves separados.',
        ],
      },
      {
        titulo: 'Te mandas mercadería entre locales.',
        parrafos: [
          'Un traspaso sale del stock de un local y queda en camino hasta que alguien del otro local lo recibe. Lo que no llega se anota como merma del que recibe, para que nadie lo pierda de vista.',
          'Si emites guías de despacho, el traspaso sale con su guía electrónica al SII, como traslado interno.',
          'Y con la caja con banco y tarjetas, también llevas plata de la caja de un local a la de otro, en una sola transferencia.',
        ],
      },
      {
        titulo: 'Cada persona, en sus locales.',
        parrafos: [
          'Cada persona tiene el local donde trabaja, y si cubre otro, se marca que también trabaja ahí. La vista de Todos los locales es solo para el administrador.',
          'El plan trae dos personas para todo el negocio. Cada sucursal que sumas trae dos más, y si te faltan, sumas una persona suelta o un pack de tres.',
          'Con la bitácora sabes quién hizo qué y cuándo, en cualquier local.',
        ],
        tabla: {
          encabezados: ['', 'Viene en el plan', 'Si creces, sumas'],
          filas: [
            ['Locales', '1', 'Una sucursal, con 2 personas'],
            ['Personas', '2', 'Una persona, o un pack de 3'],
            ['Stock y caja por local', 'Sí', 'Cada sucursal, con los suyos'],
            ['Traspasos entre locales', 'Sí', 'Sin pagar aparte'],
          ],
        },
      },
      {
        titulo: 'Cerrar un local no deja cabos sueltos.',
        parrafos: [
          'Si cierras un local, antes el sistema te dice cuánta mercadería y cuánta plata le quedan, para que no queden fuera del cuadre. Desde ese día nadie vende ahí, y el local deja de aparecer en la caja y en el Resumen.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿Cuántos locales puedo tener?',
        respuesta: 'El plan trae uno, y sumas una sucursal por cada local que abras, cada una con dos personas. El precio de cada sucursal está más arriba.',
      },
      {
        pregunta: '¿Tengo que cargar los productos en cada local?',
        respuesta:
          'No. La ficha del producto es una sola para todo el negocio, y cada local lleva su propio stock de ese producto. Si uno no lo vende, lo apagas ahí.',
      },
      {
        pregunta: '¿Cada local abre y cierra su propia caja?',
        respuesta:
          'Sí. Cada local tiene sus turnos y su cierre, y el que atiende ahí cuadra solo su cajón. El administrador ve todas las cajas juntas desde Todos los locales.',
      },
      {
        pregunta: '¿Un cajero puede vender en dos locales?',
        respuesta: 'Sí. Tiene su local principal y se marca en cuáles más trabaja.',
      },
      {
        pregunta: '¿Cómo queda el libro para el contador?',
        respuesta:
          'El de compras es uno solo, del negocio, porque las facturas son a tu RUT. El de ventas lo bajas parado en Todos los locales, con las ventas de todos, o en un local, con las suyas.',
      },
      {
        pregunta: '¿Puedo sumar un local después?',
        respuesta: 'Sí, desde Configuración, en Plan y locales, con todo lo que ya cargaste.',
      },
    ],
    relacionadas: ['/control-de-stock', '/caja-y-gastos', '/sistema-para-panaderia', '/software-para-minimarket'],
    plan: 'higestio',
  },

  {
    ruta: '/produccion-y-recetas',
    h1: 'Costo de recetas y producción del día, para saber cuánto te deja.',
    bajada:
      'Anotas cada horneada, el sistema descuenta los insumos de la receta y te dice cuánto te cuesta cada producto y cuánto te deja.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    visual: { tipo: 'pantalla', codigo: 'reportes' },
    secciones: [
      {
        titulo: 'La receta dice cuánto te cuesta.',
        parrafos: [
          'En cada producto que preparas escribes sus insumos y cuánto lleva de cada uno: la harina en kilos, la levadura en gramos, los huevos por unidad. El sistema hace la conversión de unidades y, con el costo de cada insumo, te dice cuánto te cuesta armarlo.',
          'En Recetas ves todos los productos que llevan receta, juntos, y de cada uno pasas a su ficha y vuelves. Los que tienen un insumo sin costo cargado quedan marcados, porque sin ese costo la cuenta sale corta.',
          'El costo de los insumos sale de tus compras: cuando anotas la factura de la harina, su costo se recalcula con lo que pagaste.',
        ],
      },
      {
        titulo: 'Cuánto te deja cada producto.',
        parrafos: [
          'Qué deja cada producto pone todo lo que tiene receta en orden, del que menos te deja al que más. Es la lista para decidir qué empujar y qué dejar de hacer: el que más se vende a veces es el que menos deja.',
          'Solo entran los que tienen receta. Sin receta no hay costo, y mostrarlos en cero los haría parecer los más rentables.',
        ],
      },
      {
        titulo: 'Anotas la horneada y bajan los insumos.',
        parrafos: [
          'En Producción del día cargas todo lo que hiciste de una, como se trabaja: las marraquetas, las hallullas y las tortas de esa horneada. Cada producto entra al stock y sus insumos bajan según la receta.',
          'Un doble toque, o el reintento cuando vuelve el wifi, no anota la horneada dos veces. Y si algo no se pudo anotar, te dice cuál y por qué, y lo demás queda anotado.',
          'Lo que se arma en el momento, como un sándwich, no se guarda: al venderlo bajan sus insumos. Lo que haces en tandas baja él al venderlo, porque sus insumos ya bajaron al producirlo. Si un producto tiene receta y stock propio, el sistema te pregunta cuál de los dos es en vez de elegir por ti.',
        ],
        visual: { tipo: 'video', codigo: 'stock-y-compras' },
      },
      {
        titulo: 'Produjiste, vendiste, se perdió.',
        parrafos: [
          'Debajo de la carga está el cierre del día: lo que produjiste, lo que vendiste y lo que se perdió, producto por producto. Los kilos se suman con kilos y las unidades con unidades.',
          'Producir de más y botar lo que sobra dos semanas seguidas es la señal de que hay que hacer menos. Sin verlo junto, nadie lo nota.',
        ],
      },
      {
        titulo: 'Encargos con abono, como la torta del sábado.',
        parrafos: [
          'El encargo se anota con su fecha y su abono, que entra a la caja ese mismo día. Cuando lo retiran, se cobra solo el saldo.',
          'En Encargos ves lo que tienes que tener listo y lo que se retira mañana, para planificar la horneada.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿Esto viene incluido en el plan?',
        respuesta:
          'Sí. Hay un solo plan, y la producción del día, las recetas y los encargos vienen incluidos, igual que los reportes con el margen de cada producto.',
      },
      {
        pregunta: '¿Sirve si no tengo panadería?',
        respuesta:
          'Sí, para todo lo que se prepara con insumos: la pastelería, las empanadas, lo que armas para vender. Si lleva receta, el sistema saca su costo.',
      },
      {
        pregunta: '¿Qué pasa si un insumo no tiene costo?',
        respuesta:
          'La receta queda marcada, y su costo sale corto hasta que le cargues el costo a ese insumo, en su ficha o con la próxima compra.',
      },
      {
        pregunta: '¿La horneada baja el stock de la harina?',
        respuesta:
          'Sí. Al anotar la producción, cada insumo baja lo que dice la receta por lo que hiciste. Así el stock de la harina dice lo que de verdad queda en el saco.',
      },
    ],
    relacionadas: ['/sistema-para-panaderia', '/control-de-stock', '/compras-y-proveedores'],
    plan: 'higestio',
  },

  {
    ruta: '/para-tu-contador',
    h1: 'Los libros de compra y venta del mes, listos para tu contador.',
    bajada:
      'Bajas el libro de ventas y el de compras de cualquier mes, en un archivo que se abre en Excel, y se los mandas a tu contador. La contabilidad y los sueldos los sigue llevando él.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    visual: { tipo: 'pantalla', codigo: 'compras' },
    secciones: [
      {
        titulo: 'Lo que le mandas cada mes, en dos botones.',
        parrafos: [
          'En Para el contador eliges el mes y bajas dos archivos: el libro de ventas y el de compras. Se abren en Excel, que es donde los abre tu contador. Parte en el mes pasado, que es el que se cierra, y puedes elegir cualquier otro.',
          'Los dos incluyen los documentos anulados, marcados como anulados: el SII pide que el folio anulado aparezca, y un salto en la numeración sin explicación es un problema.',
        ],
        tabla: {
          encabezados: ['Libro', 'Qué trae'],
          filas: [
            ['Ventas', 'Cada boleta, factura y nota, con su fecha, su folio, el RUT y la razón social del cliente, el neto, lo exento, el IVA y el total'],
            ['Compras', 'Cada factura de proveedor y sus notas de crédito, con su RUT, el neto, el IVA, los otros impuestos y el total'],
          ],
        },
      },
      {
        titulo: 'Con los números que pide el contador.',
        parrafos: [
          'En el libro de ventas el folio es el que dice la boleta del cliente, y el número interno va en su propia columna. Las notas de crédito restan y las de débito suman, como las suma él.',
          'En el de compras, las notas de crédito del proveedor van en negativo y el impuesto adicional de las bebidas y los licores va separado por código, con su monto. Es lo que tu contador necesita para el F29.',
          'Lo que compraste con boleta o sin papel no entra al libro de compras, porque no da crédito fiscal, pero sí cuenta para tu costo.',
        ],
        visual: { tipo: 'pantalla', codigo: 'ventas' },
      },
      {
        titulo: 'Lo que hace tu contador, y no HiGestio.',
        parrafos: [
          'HiGestio no lleva tu contabilidad. No arma el balance, no declara el IVA por ti y no hace la renta. Eso lo sigue haciendo tu contador, con los libros que le mandas.',
          'Tampoco hace sueldos: no calcula liquidaciones, imposiciones ni contratos. Lo que pagas de sueldo lo puedes anotar como gasto, para que la caja cuadre, y nada más.',
          'Lo que sí hace es dejarle el trabajo ordenado: las ventas y las compras del mes con sus documentos, sin que nadie tenga que pasar boletas a mano a una planilla.',
        ],
      },
      {
        titulo: 'El libro de guías, para cuando el SII lo pida.',
        parrafos: [
          'Si emites guías de despacho, el administrador baja también el libro de guías del mes, firmado con tu certificado. No hay que mandarlo todos los meses: se guarda y se entrega si el SII lo pide, con el número de la notificación.',
          'Los libros de compra y venta, en cambio, no se le mandan al SII: el SII los arma solo con tus boletas y facturas en el Registro de Compras y Ventas. Los que bajas de HiGestio son para tu contador y para ti.',
        ],
      },
      {
        titulo: 'Y lo demás, también a Excel.',
        parrafos: [
          'Los gastos del mes, la lista de clientes, el stock y tus ventas se bajan a Excel desde sus propias pantallas. Si tu contador te pide algo más, lo sacas de ahí, sin pedírselo a nadie.',
          'Bajar los libros es un permiso aparte: se lo puedes dar a quien te ayuda con los papeles sin darle el resto del sistema.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿HiGestio reemplaza a mi contador?',
        respuesta:
          'No. HiGestio vende, emite y ordena; la contabilidad, las declaraciones y los sueldos los sigue llevando tu contador. Lo que cambia es que le llega todo listo cada mes.',
      },
      {
        pregunta: '¿Mi contador puede entrar al sistema?',
        respuesta:
          'Sí, con su propio usuario y solo el permiso de bajar los libros, si así lo quieres. Cuenta como una de las personas de tu plan.',
      },
      {
        pregunta: '¿En qué formato salen los libros?',
        respuesta: 'En un archivo CSV, que se abre directo en Excel o en la planilla que use tu contador.',
      },
      {
        pregunta: '¿Tengo que mandarle los libros al SII?',
        respuesta:
          'Los de compra y venta, no: el SII arma el Registro de Compras y Ventas con los documentos que recibe. El libro de guías de despacho sí te lo puede pedir, y ese lo bajas firmado.',
      },
      {
        pregunta: '¿Viene incluido en el plan?',
        respuesta: 'Sí. Hay un solo plan, y trae los libros para el contador.',
      },
    ],
    relacionadas: ['/boleta-y-factura-electronica', '/compras-y-proveedores', '/caja-y-gastos'],
    plan: 'higestio',
  },

  {
    ruta: '/punto-de-venta-sin-internet',
    h1: 'Punto de venta sin internet: la caja sigue vendiendo si se corta.',
    bajada:
      'La caja para Windows y Mac sigue vendiendo e imprimiendo cuando se corta internet, y sube cada venta sola cuando vuelve la conexión. Con la misma cuenta de tu negocio.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    visual: { tipo: 'pantalla', codigo: 'caja-instalada' },
    secciones: [
      {
        titulo: 'Se corta internet y la fila sigue.',
        parrafos: [
          'La caja para Windows y Mac es un programa solo para vender. Cada vez que tiene internet, guarda en el computador lo que necesita: tus productos con sus precios, las promociones, los clientes y el estado de la caja.',
          'Si se corta, sigue con eso. Pasas el lector, cobras en efectivo, débito o crédito, imprimes y atiendes al siguiente. Cada venta queda guardada en el computador, aunque el programa se cierre o el computador se apague.',
          'Si el programa se reinicia sin internet, abre igual: la pantalla de la caja también queda guardada.',
        ],
      },
      {
        titulo: 'Qué pasa con la boleta.',
        parrafos: [
          'Con internet, la caja aparta un bloque de folios de boleta que nadie más puede usar. Si se corta, cada boleta toma el siguiente folio de ese bloque y sale impresa con él. Cuando vuelve la conexión, la venta sube y la boleta llega al SII con ese mismo folio.',
          'Si no quedan folios apartados, el cliente se lleva un comprobante provisorio que dice claro que no vale como boleta. Al volver la conexión la venta sube y el sistema emite la boleta con su folio.',
          'Mientras no hay internet, ninguna boleta llega al SII: llegan cuando suben las ventas. Por eso la caja te muestra cuántas ventas esperan.',
        ],
        visual: { tipo: 'boleta' },
      },
      {
        titulo: 'Cuando vuelve, sube sola.',
        parrafos: [
          'Al volver la conexión, las ventas se suben solas, en el orden en que se hicieron y con la hora en que se hicieron, aunque suban tres horas después. Si un intento se corta a medias, no se duplica la venta ni la boleta.',
          'Si el sistema rechaza alguna, por ejemplo porque el producto ya no existe, queda marcada con su motivo en el Historial de la caja para que alguien la revise. Las demás siguen subiendo.',
          'El stock y la caja del local se ponen al día a medida que suben las ventas.',
        ],
      },
      {
        titulo: 'Lo que espera a la conexión.',
        parrafos: [
          'Hay cosas que solo el sistema puede decidir, y sin internet la caja no las hace a ciegas. Te lo dice en el momento, con lo que puedes hacer mientras: cobrar con otro medio, hacer boleta o esperar la conexión.',
        ],
        lista: [
          'Fiar: el tope del cliente y lo que ya debe están en el sistema',
          'Facturar: los datos del cliente los revisa el sistema, y mientras puedes hacer boleta',
          'El descuento que pide la clave de un administrador',
          'Abrir, sacar y poner plata, y cerrar la caja: cerrar con ventas sin subir dejaría la cuenta corta',
        ],
      },
      {
        titulo: 'Es la caja para el computador.',
        parrafos: [
          'Vender sin internet es de la caja para Windows y Mac. HiGestio en el navegador, en el computador, la tablet o el celular, necesita conexión.',
          'La bajas desde higestio.com/descargar y entras con el mismo negocio, usuario y clave del sistema. Para vender sin internet tiene que haber abierto al menos una vez con conexión, para guardar tus productos.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿La boleta electrónica se emite sin internet?',
        respuesta:
          'La boleta llega al SII cuando vuelve la conexión. Mientras, la caja imprime la boleta con un folio que apartó antes, o un comprobante provisorio si no le quedan, y sube la venta sola al volver.',
      },
      {
        pregunta: '¿Cuánto tiempo puedo vender sin internet?',
        respuesta:
          'Las ventas se guardan en el computador el tiempo que haga falta. Lo que se acaba son los folios apartados: cuando no quedan, sale el comprobante provisorio hasta que vuelva la conexión.',
      },
      {
        pregunta: '¿Funciona sin internet en la tablet o el celular?',
        respuesta: 'No. Vender sin internet es de la caja para Windows y Mac. En el navegador, HiGestio necesita conexión.',
      },
      {
        pregunta: '¿Puedo cobrar con tarjeta sin internet?',
        respuesta:
          'En la caja anotas la venta como débito o crédito y cobras en tu máquina como siempre. El cobro con la máquina conectada, donde el monto llega solo, necesita internet y se hace desde Vender, en el navegador.',
      },
      {
        pregunta: '¿Qué pasa si se apaga el computador con ventas sin subir?',
        respuesta: 'Quedan guardadas en el computador. Al prenderlo, cuando vuelve la conexión, suben solas.',
      },
    ],
    relacionadas: ['/descargar', '/punto-de-venta', '/boleta-y-factura-electronica', '/software-para-minimarket'],
    plan: 'higestio',
  },

  {
    ruta: '/con-mercado-pago-point',
    h1: 'Mercado Pago Point con boleta electrónica, conectada a tu caja.',
    bajada:
      'Cobras en HiGestio, el monto llega solo a tu Mercado Pago Point y, cuando el cliente paga, sale la boleta electrónica al SII. La venta queda en el cierre del turno con su débito o crédito.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    visual: { tipo: 'pantalla', codigo: 'mostrador' },
    secciones: [
      {
        titulo: 'Tocas Tarjeta y el monto llega a la máquina.',
        parrafos: [
          'Con la Point conectada, el mostrador de Vender junta débito y crédito en un solo botón: Tarjeta. Lo tocas y el monto viaja solo a la máquina. Nadie lo tipea dos veces, y no hay un total en la máquina y otro en la boleta.',
          'El cliente paga en la Point. Cuando se aprueba, HiGestio emite la boleta y la imprime con lo que informó la máquina: débito o crédito, la marca de la tarjeta, sus últimos cuatro números y la autorización.',
          'Si es factura, eliges primero al cliente y cobras con el botón de siempre, para que no salga a nombre de otro.',
        ],
        visual: { tipo: 'video', codigo: 'vender-con-boleta' },
      },
      {
        titulo: 'La boleta la emite HiGestio.',
        parrafos: [
          'La boleta sale de HiGestio, firmada con tu certificado digital y con tus folios, igual que cuando cobras en efectivo. La Point solo cobra.',
          'La máquina también puede dar un comprobante que vale como boleta. Para que la venta no quede registrada dos veces, tu negocio tiene que estar declarado ante el SII como que siempre emite boleta, aunque reciba un pago electrónico. Al conectar la máquina te decimos dónde se hace, con el enlace.',
        ],
        visual: { tipo: 'boleta' },
      },
      {
        titulo: 'La venta queda en el cierre.',
        parrafos: [
          'Cada cobro aprobado entra a la caja del turno como débito o crédito, según lo que dijo la máquina. Al cerrar, anotas el total del cierre de la Point y el sistema lo compara con lo que se cobró.',
          'La Point siempre le ofrece al cliente pagar en efectivo. Si lo elige, el sistema se da cuenta y te dice que recibas la plata y la guardes en el cajón, para que no aparezca como tarjeta en el cierre.',
          'Si no se sabe si el cliente pagó, la pantalla no te deja cobrar de nuevo a ciegas: primero hay que mirar la máquina. Así nadie paga dos veces.',
        ],
        visual: { tipo: 'pantalla', codigo: 'caja' },
      },
      {
        titulo: 'Se conecta una vez, con tu cuenta de Mercado Pago.',
        parrafos: [
          'Lo hace el dueño una vez, con el celular al lado. Si tienes más de una Point, cada computador o tablet cobra con la suya.',
        ],
        pasos: [
          'En Configuración, en Máquinas, eliges Mercado Pago Point.',
          'Conectas tu cuenta de Mercado Pago con el botón que te lleva a su página, o pegando la llave de producción de tu cuenta.',
          'Eliges tu Point de la lista, le pones nombre y le dices de qué local es. Si está en modo normal, la pasas a modo integrado.',
          'La pruebas, y marcas en cada equipo que cobra con ella.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿La Point emite la boleta?',
        respuesta:
          'Con HiGestio la boleta la emite el sistema, con tu certificado y tus folios, y la Point cobra. Por eso hay que declarar ante el SII que siempre emites boleta.',
      },
      {
        pregunta: '¿Qué pasa si la tarjeta sale rechazada?',
        respuesta:
          'La pantalla te lo dice con el motivo que mandó la máquina, y eliges: intentar de nuevo, cobrar de otra forma o cobrar en la máquina a mano.',
      },
      {
        pregunta: '¿Funciona en la caja para Windows y Mac?',
        respuesta:
          'Hoy el cobro con la Point conectada se hace desde Vender, en el navegador del computador o la tablet. En la caja para Windows y Mac anotas débito o crédito y cobras en la máquina a mano.',
      },
      {
        pregunta: '¿Puedo usar la Point sin conectarla?',
        respuesta:
          'Sí. Eliges Débito o Crédito en el mostrador y tecleas el monto en la máquina, como siempre. Conectada, el monto llega solo y la boleta lleva los datos de la tarjeta.',
      },
    ],
    relacionadas: ['/con-tuu', '/caja-y-gastos', '/guias/voucher-o-boleta-electronica', '/punto-de-venta'],
    plan: 'higestio',
  },

  {
    ruta: '/con-tuu',
    h1: 'Máquina TUU conectada a la caja, con la boleta electrónica de HiGestio.',
    bajada:
      'Cobras en el mostrador, el monto llega solo a tu TUU y la boleta sale de HiGestio con tu folio. La venta queda en el cierre del turno, y el stock y el fiado siguen en el mismo sistema.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    visual: { tipo: 'pantalla', codigo: 'mostrador' },
    secciones: [
      {
        titulo: 'Cobras en HiGestio, pagan en la TUU.',
        parrafos: [
          'Con la TUU conectada, tocas Tarjeta en Vender y el monto aparece en la máquina. El cliente paga, la TUU le dice al sistema si fue débito o crédito, y sale la boleta.',
          'Nadie tipea el total dos veces. Si la máquina se quedó con un cobro anterior sin terminar, la pantalla te dice que lo canceles en la máquina antes de seguir.',
          'Si no se sabe si el cliente pagó, no se ofrece cobrar de nuevo: primero se mira la máquina, para que nadie pague dos veces.',
        ],
        visual: { tipo: 'video', codigo: 'vender-con-boleta' },
      },
      {
        titulo: 'Una sola boleta por venta.',
        parrafos: [
          'La TUU puede emitir boletas por su cuenta. Conectada a HiGestio, la boleta la emite HiGestio, firmada con tu certificado digital, y la máquina solo cobra.',
          'Para que no salgan dos documentos por la misma venta, haces dos avisos, una sola vez. En el SII declaras que siempre emites boleta, aunque recibas un pago electrónico. Y en tu Espacio de trabajo de Haulmer, en Documentos electrónicos, Configuración, declaras tu modelo de emisión: si Haulmer no lo sabe, la máquina emite igual.',
          'Al conectar la máquina te mostramos los dos pasos, con el enlace a cada lugar.',
        ],
        visual: { tipo: 'boleta' },
      },
      {
        titulo: 'En el cierre, la TUU cuadra con el sistema.',
        parrafos: [
          'Cada cobro aprobado entra al turno como débito o crédito. Al cerrar la caja anotas el total del cierre de la TUU, y el sistema te dice si calza con lo que se cobró.',
          'Y como es el mismo sistema, lo que vendes con tarjeta descuenta del stock igual que el resto. El fiado, las compras y la caja siguen en el mismo lugar, sin pasar datos de un lado a otro.',
        ],
        visual: { tipo: 'pantalla', codigo: 'caja' },
      },
      {
        titulo: 'Se conecta en cuatro pasos.',
        parrafos: [
          'Lo hace el dueño una vez. Si tienes más de una TUU, cada computador o tablet cobra con la suya.',
        ],
        pasos: [
          'En tu Espacio de trabajo de Haulmer activas el Modo Integración y copias la clave de la API.',
          'En HiGestio, en Configuración, Máquinas, eliges TUU y pegas esa clave.',
          'En la máquina, en la app Pago, entras al menú y activas el Modo Integración. Escribes la serie de la TUU, le pones nombre y le dices de qué local es.',
          'La pruebas: el sistema manda un cobro de prueba a la máquina, lo rechazas y queda lista. Después marcas en cada equipo que cobra con ella.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿La TUU sigue emitiendo boleta?',
        respuesta:
          'No debería: con HiGestio la boleta sale del sistema. Para eso declaras tu modelo de emisión en el SII y en el Espacio de trabajo de Haulmer. Si falta el de Haulmer, la máquina emite igual y la venta queda registrada dos veces.',
      },
      {
        pregunta: '¿Qué pasa si la tarjeta sale rechazada?',
        respuesta:
          'La pantalla te lo dice con el motivo que mandó la máquina, y eliges: intentar de nuevo, cobrar de otra forma o cobrar en la máquina a mano.',
      },
      {
        pregunta: '¿Tengo que cambiar de máquina?',
        respuesta: 'No. Usas la TUU que ya tienes, con el Modo Integración activo en la máquina y en tu Espacio de trabajo.',
      },
      {
        pregunta: '¿Funciona en la caja para Windows y Mac?',
        respuesta:
          'Hoy el cobro con la TUU conectada se hace desde Vender, en el navegador del computador o la tablet. En la caja para Windows y Mac anotas débito o crédito y cobras en la máquina a mano.',
      },
      {
        pregunta: '¿Puedo cobrar con la TUU sin conectarla?',
        respuesta:
          'Sí. Eliges Débito o Crédito en el mostrador y tecleas el monto en la máquina. Conectada, el monto llega solo y la boleta lleva los datos de la tarjeta.',
      },
    ],
    relacionadas: ['/con-mercado-pago-point', '/caja-y-gastos', '/guias/voucher-o-boleta-electronica', '/punto-de-venta'],
    plan: 'higestio',
  },

  {
    ruta: '/con-balanza',
    h1: 'Punto de venta con balanza: vendes por kilo sin tipear el peso.',
    bajada:
      'Pasas por el lector la etiqueta que imprime tu balanza y el producto entra a la cuenta con su peso y su precio. La boleta va al SII y el stock baja en kilos.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    visual: { tipo: 'pantalla', codigo: 'mostrador' },
    secciones: [
      {
        titulo: 'La etiqueta de la balanza, por el lector.',
        parrafos: [
          'Las balanzas que imprimen etiqueta suelen ponerle un código de barras que empieza con 2. Adentro trae el código del producto y el peso, o el precio ya calculado.',
          'En HiGestio pasas esa etiqueta por el lector, como cualquier producto, y entra a la cuenta con lo que marcó la balanza. Nadie mira la pantalla de la balanza ni tipea el número, que es donde se corre la coma y se cobra diez veces de más o de menos.',
          'Funciona con el lector que ya tienes: no hay que conectar la balanza al computador.',
        ],
        visual: { tipo: 'pantalla', codigo: 'mostrador-cuenta' },
      },
      {
        titulo: 'Con el peso o con el precio, como imprima la tuya.',
        parrafos: [
          'Cuál de las dos imprime tu balanza no se puede adivinar mirando el número: el mismo 01234 puede ser 1,234 kilos o $1.234. Por eso se configura una vez, en Configuración, pasando una etiqueta de verdad. El sistema te muestra cómo se lee de cada manera y eliges la que dice lo mismo que el papel.',
          'El producto lleva en HiGestio el mismo código que tiene en tu balanza. Si una etiqueta llega arrugada o con un número cambiado, el dígito verificador no cuadra y no se cobra un peso que nadie pesó.',
        ],
        tabla: {
          encabezados: ['La etiqueta trae', 'Lo que hace la caja'],
          filas: [
            ['El peso', 'Arma el renglón con esos kilos y el precio por kilo del producto'],
            ['El precio', 'Cobra ese total exacto, el que el cliente tiene en la mano, y descuenta del stock los kilos que salieron'],
          ],
        },
      },
      {
        titulo: 'Sin etiqueta, la caja pregunta cuánto lleva.',
        parrafos: [
          'Si tu balanza no imprime, igual vendes por kilo. Al tocar un producto que se vende por peso, la caja pregunta cuánto lleva: el peso, o la plata, como cuando te piden dos mil de queso.',
          'También puedes escribirlo antes del nombre, como "0,5 queso", con coma, como se escribe en Chile. Y si te piden tres paltas y la palta se vende por kilo, el stock baja lo que pesan.',
          'Lo que se pesa no se junta en un solo renglón: dos pesadas de queso son dos renglones, para que se vea lo que marcó cada una.',
        ],
        visual: { tipo: 'video', codigo: 'vender-con-boleta' },
      },
      {
        titulo: 'La boleta y el stock, en kilos.',
        parrafos: [
          'La boleta sale al SII con lo que se pesó, como cualquier otra venta. El stock del producto baja lo que salió de la vitrina, no un kilo por bolsa.',
          'La etiqueta de la balanza se lee igual en Vender, en el navegador, y en la caja para Windows y Mac.',
        ],
        visual: { tipo: 'boleta' },
      },
    ],
    preguntas: [
      {
        pregunta: '¿Tengo que conectar la balanza al computador?',
        respuesta:
          'No. HiGestio lee con el lector de códigos de barras la etiqueta que imprime la balanza. Si tu balanza no imprime etiquetas, la caja te pregunta el peso al vender.',
      },
      {
        pregunta: '¿Sirve cualquier balanza?',
        respuesta:
          'Sirve la que imprime una etiqueta con un código de barras de 13 dígitos que empieza con 2, con el peso o con el precio adentro, y con uno o dos dígitos fijos al comienzo. Al configurarla pasas una etiqueta y ves cómo se lee.',
      },
      {
        pregunta: '¿Qué pasa si paso la etiqueta de un producto que no está cargado?',
        respuesta:
          'La caja te dice que no hay ningún producto con ese código, en vez de cobrar algo al azar. Lo cargas con el mismo código que tiene en la balanza y la próxima etiqueta entra sola.',
      },
      {
        pregunta: '¿Y si no configuro la balanza?',
        respuesta:
          'Las etiquetas que empiezan con 2 se leen como cualquier otro código de barras, y no pasa nada raro. Lo que se vende por kilo lo cobras diciendo el peso o la plata.',
      },
    ],
    relacionadas: ['/punto-de-venta', '/control-de-stock', '/sistema-para-panaderia', '/software-para-minimarket'],
    plan: 'higestio',
  },
]
