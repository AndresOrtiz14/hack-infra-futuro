import { DIAS_DE_PRUEBA, enlaceAlRegistro } from '../landing'
import { ENLACE_DEL_RESTAURANT } from '../restaurantes'
import type { PaginaDeContenido } from './tipos'

/**
 * LOS RUBROS: una página por cada rubro que se vende (24-11-2026).
 *
 * Partieron de los borradores del 11-10-2026 (`higestio-seo/contenido/rubros`),
 * pero cada promesa se volvió a mirar contra el sistema de hoy. Lo que salió y
 * por qué:
 *
 * - El horario del alcohol y el carnet: salieron del sistema el 24-10-2026.
 * - El fiado y las compras "del plan Pyme": desde el 24-10-2026 venían en
 *   todos los planes, y desde que hay un solo plan viene todo.
 * - "Funciona solo con internet": la caja para Windows y Mac sigue vendiendo
 *   si se corta.
 * - "Buscas la cerveza y eliges por caja": ahora la lata, el six-pack y la
 *   caja son presentaciones de un mismo producto, cada una con su código.
 * - La harina "por saco" solo con un módulo de bodega: comprar por bulto es
 *   para todos desde el 24-10-2026.
 * - El precio del día como módulo aparte: es "Cambiar precios", dentro de
 *   Stock, para todos.
 *
 * UN SOLO PLAN, CON TODO (25-11-2026). Lo que antes se marcaba como del plan
 * Pyme (promociones, envases, vencimientos, recargas, producción, recetas,
 * encargos, pedidos y reparto, reportes y la bitácora) viene incluido, y lo
 * que suma locales o personas es un adicional. Ninguna página escribe
 * precios: los pone la caja del precio, según `plan`.
 *
 * La cafetería es del sistema de restaurant: no promete la boleta ni el SII
 * (allá sigue simulada), no nombra máquinas de tarjetas y de delivery nombra
 * solo Uber Eats, como `lib/restaurantes.ts`.
 */
export const PAGINAS_DE_RUBRO: PaginaDeContenido[] = [
  {
    ruta: '/software-para-minimarket',
    h1: 'El software para tu minimarket, con la boleta al SII.',
    bajada:
      'Pasas el lector, cobras y la boleta sale al SII. El stock baja solo, el fiado tiene tope y la caja cuadra al cierre. Para el minimarket, el almacén de barrio y la verdulería.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro({ rubro: 'almacen' }) },
    visual: { tipo: 'pantalla', codigo: 'mostrador' },
    secciones: [
      {
        titulo: 'Un día en el almacén, sin el cuaderno.',
        parrafos: [
          'A las ocho abres la caja con el fondo del día. Si lo que cuentas no es lo que quedó anotado anoche, lo ves al tiro, antes de la primera venta.',
          'Llega la gente del pan. La marraqueta y la leche están a un toque, entre lo más vendido, y lo que trae código lo pasas por el lector. A mediodía llega el proveedor: anotas su factura y la mercadería sube al stock.',
          'En la tarde la vecina lleva fiado y queda en su cuenta. En la noche cuentas el cajón una vez, y el sistema ya sabe cuánto debería haber.',
        ],
        visual: { tipo: 'video', codigo: 'vender-con-boleta' },
      },
      {
        titulo: 'Lo que trae el sistema para el almacén y la verdulería.',
        parrafos: [
          'En el minimarket se vende de todo, y cada cosa a su manera: abarrotes con código, pan y fruta por kilo, bebidas y lo suelto. Al registrarte te preguntamos qué haces, y se enciende lo que usas. Lo demás lo prendes o lo apagas en Configuración, dentro de lo que trae tu plan.',
        ],
        lista: [
          'El lector de códigos: pasas el producto y entra a la cuenta',
          'Lo que se pesa, por kilo: con la etiqueta de la balanza, o escribiendo el peso o la plata',
          'Te piden tres paltas y la palta se vende por kilo: el stock baja lo que pesan',
          'La misma bebida con dos códigos de barras, en un solo producto',
          'Lo que se echó a perder, anotado como merma y valorizado al costo',
          'Promociones como "llevando 3, $1.000", vencimientos, y recargas de celular, Bip! y cuentas',
        ],
        visual: { tipo: 'pantalla', codigo: 'mostrador-cuenta' },
      },
      {
        titulo: 'Cobras y la boleta sale al SII.',
        parrafos: [
          'Cada venta sale con su boleta electrónica, firmada con tu certificado digital y enviada al SII desde HiGestio en el momento de cobrar. Sale en tu impresora térmica de 80 mm, y en Mis ventas ves cada una con su estado.',
          'Si el SII no acepta una, la corriges y la reenvías desde Mis ventas. Para el que le vende a otro negocio también hay factura, notas de crédito y débito, y guía de despacho, sin cobro por documento.',
          'Si te pagan en efectivo, el vuelto se redondea a $10 como pide la ley, y la boleta declara el total exacto.',
          'Para empezar necesitas tu certificado digital y tus folios: adentro te decimos dónde sacarlos. Si hoy das boletas en el portal gratuito del SII, el sistema te lleva paso a paso para cambiarte, y el trámite lo hacemos contigo.',
        ],
        visual: { tipo: 'boleta' },
      },
      {
        titulo: 'El stock al día, sin contar a ojo.',
        parrafos: [
          'Cada venta descuenta del stock. Cuando algo queda bajo su mínimo, te avisa antes de que se acabe, y sabes qué pedirle al proveedor.',
          'La factura del proveedor sube el stock con su costo y su IVA, y queda anotado lo que le debes. Si te llega por caja o por saco, lo anotas así y el sistema hace la cuenta en unidades o en kilos.',
          'Cuando sube todo, cambias el precio de un estante entero con un porcentaje y ves cuánto te deja cada producto antes de guardar. Y el inventario lo cuentas de a un estante, con la diferencia dicha en plata.',
        ],
        visual: { tipo: 'video', codigo: 'stock-y-compras' },
      },
      {
        titulo: 'El cuaderno del fiado, ahora con tope.',
        parrafos: [
          'Cada vecino tiene su cuenta y un tope que pones tú. Si una venta fiada lo pasa, el mostrador la frena y te dice cuánto debe. Si igual le quieres fiar, le subes el tope en su ficha.',
          'Lo que te debían del cuaderno lo anotas una vez, como deuda de antes. Después recibes abonos, ves quién lleva más días sin pagar y le imprimes su estado de cuenta para mostrárselo.',
          'Fiar es prestar tu plata, así que lo decides tú: solo fía el que tiene el permiso de Fiado, y antes de fiar ve cuánto debe el cliente.',
        ],
        visual: { tipo: 'video', codigo: 'fiado' },
      },
      {
        titulo: 'La caja cuadra al cierre.',
        parrafos: [
          'Abres con el fondo, anotas lo que sacas o pones durante el día y cierras contando la plata una vez. El cajero cuenta sin ver cuánto debería haber: la diferencia la ves tú.',
          'Si cobras con Mercado Pago Point o TUU, el monto llega solo a la máquina y la venta queda en el cierre del turno. Cada cierre queda con quién lo hizo, y reabrirlo pide la clave de un administrador.',
        ],
        visual: { tipo: 'video', codigo: 'cierre-de-caja' },
      },
      {
        titulo: 'Funciona con lo que ya tienes en el mostrador.',
        parrafos: [
          'Entras desde el navegador del computador, la tablet o el celular, sin instalar nada. Y si prefieres, instalas la caja en el computador del mostrador.',
        ],
        lista: [
          'Lector de códigos de barras: lo enchufas y pasas el producto',
          'Impresora térmica de 80 mm, la que tiene casi cualquier almacén',
          'Balanza que imprime etiqueta con código de barras',
          'Máquina de tarjetas Mercado Pago Point o TUU',
          'La caja para Windows y Mac, que sigue vendiendo e imprimiendo si se corta internet',
        ],
        visual: { tipo: 'pantalla', codigo: 'caja-instalada' },
      },
    ],
    preguntas: [
      {
        pregunta: '¿Qué software gratuito puedo usar para mi punto de venta?',
        respuesta: `El SII tiene un sistema gratuito para dar boletas, en su sitio y en su app. Sirve para emitir, pero no lleva tu stock, no cuadra la caja ni anota el fiado, y cada boleta se hace aparte de la venta. HiGestio se paga, y a cambio la boleta sale sola al cobrar y todo lo demás queda en el mismo lugar. Lo pruebas ${DIAS_DE_PRUEBA} días gratis antes de decidir.`,
      },
      {
        pregunta: '¿Qué necesito para que la boleta salga al SII?',
        respuesta:
          'Tu certificado digital y tus folios del SII. Adentro te decimos dónde comprar el certificado y cómo pedir los folios. Si tu negocio nunca ha emitido con un sistema propio, el SII pide un trámite antes de empezar, y lo hacemos contigo.',
      },
      {
        pregunta: '¿Me sirve si ya cobro con una máquina de tarjetas?',
        respuesta:
          'Sí. Con Mercado Pago Point o TUU, cobras en la caja y el monto llega solo a la máquina, sin teclearlo dos veces. Con otra máquina sigues cobrando como siempre: marcas que te pagaron con tarjeta y al cerrar anotas el total del cierre de la máquina.',
      },
      {
        pregunta: '¿Funciona sin internet?',
        respuesta:
          'En el navegador necesita internet. La caja para Windows y Mac sigue vendiendo e imprimiendo si se corta, y sube las ventas sola cuando vuelve la conexión.',
      },
      {
        pregunta: '¿Cuánto cuesta un sistema de ventas para minimarket?',
        respuesta:
          'El precio está más arriba, con el IVA incluido y sin permanencia. No se cobra por boleta ni por instalación. Es un solo plan, con todo incluido: el fiado, las compras, el stock y la caja, y también las promociones, los vencimientos, las recargas y los reportes.',
      },
      {
        pregunta: '¿Cuál es el código SII de un minimarket?',
        respuesta:
          'El 472101: venta al por menor de alimentos en comercios especializados (almacenes pequeños y minimarket). Si vendes además otras cosas, tu contador te dice qué otro código te corresponde.',
      },
      {
        pregunta: '¿Tengo que cargar mis productos uno por uno?',
        respuesta:
          'No. Si tienes tu lista en una planilla o vienes de otro sistema, nos mandas el Excel y lo subimos por ti. Después, lo nuevo que llega lo creas al pasarlo por el lector.',
      },
    ],
    relacionadas: ['/punto-de-venta', '/fiado', '/control-de-stock', '/con-balanza', '/guias/cambiarse-del-e-boleta-del-sii', '/guias/monto-minimo-boleta'],
    plan: 'higestio',
  },

  {
    ruta: '/sistema-para-botilleria',
    h1: 'El sistema para tu botillería, con la boleta al SII.',
    bajada:
      'La lata, el six-pack y la caja en un solo producto. El casco en su propia línea, los combos que se aplican solos y el turno de noche cuadrado. Cobras y la boleta sale al SII.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro({ rubro: 'botilleria' }) },
    visual: { tipo: 'video', codigo: 'vender-con-boleta' },
    secciones: [
      {
        titulo: 'Un turno en la botillería.',
        parrafos: [
          'Abres con el fondo del día. Entra uno por una cerveza y una bolsa de hielo: pasas el lector y ya está en la cuenta. Llega otro por una caja para el asado: pasas el código de la caja y entra la caja, con su precio.',
          'El viernes en la tarde se arma la fila. El combo del pizarrón se rebaja solo cuando el carrito junta lo que lleva, y el que no trae casco paga el envase en su propia línea.',
          'En la noche cambia el turno. El que se va cuenta la plata y cierra, y el que llega abre con su usuario. Cada cierre queda a nombre de quien lo hizo.',
        ],
        visual: { tipo: 'pantalla', codigo: 'mostrador' },
      },
      {
        titulo: 'La lata, el six-pack y la caja, en un solo producto.',
        parrafos: [
          'La cerveza se carga una vez, con sus presentaciones: la lata suelta, el six-pack y la caja de 24, cada una con su precio y su código de barras. Pasas el código del six-pack y entra el six-pack.',
          'El stock se lleva en latas. Vendes una caja y bajan 24; vendes una lata y baja una. Se acabaron las dos fichas de la misma cerveza que nunca cuadran, y si ya las tenías separadas, las juntas y el stock pasa a la lata.',
          'Para el que lleva harto, el precio por cantidad: desde tantas unidades, otro precio, y el renglón baja solo cuando llega al escalón.',
        ],
        visual: { tipo: 'pantalla', codigo: 'mostrador-cuenta' },
      },
      {
        titulo: 'El casco y los combos, cobrados solos.',
        parrafos: [
          'Con Envases encendido, la ficha de cada retornable lleva el valor del casco. Al venderla, el casco sale en su propia línea, uno por botella: una caja de 24 son 24 cascos. Si el cliente trae los vacíos, quitas esa línea y la bebida queda igual.',
          'Los combos se arman en Promociones: seis cervezas y el hielo por un precio, o cualquier lata del estante, tres por un precio. Los defines una vez, les pones desde y hasta cuándo valen, y el mostrador los aplica cuando el carrito los junta.',
          'El casco y las promociones vienen incluidos en el plan.',
        ],
      },
      {
        titulo: 'Cobras y la boleta sale al SII.',
        parrafos: [
          'Cada venta sale con su boleta electrónica, enviada al SII desde HiGestio en el momento de cobrar e impresa en tu térmica de 80 mm. En Mis ventas ves cada una con su estado, y si el SII no acepta una, la corriges y la reenvías.',
          'Si le vendes a otro negocio, también das factura, y tienes las notas de crédito y débito para corregir una venta ya emitida. No se cobra por documento.',
          'Necesitas tu certificado digital y tus folios, y adentro te decimos dónde sacarlos. Si hoy emites en el portal gratuito del SII, el sistema te guía para cambiarte y el trámite lo hacemos contigo.',
        ],
        visual: { tipo: 'boleta' },
      },
      {
        titulo: 'El stock y lo que le pagas al distribuidor.',
        parrafos: [
          'Cuando llega el camión, anotas la factura y la mercadería sube al stock con su costo. Si viene en cajas, eliges la presentación y entran las latas que corresponden. Con el archivo de la factura electrónica, el sistema la lee y te propone cada producto.',
          'El impuesto a las bebidas que te cobra el distribuidor se anota en la compra y se suma al costo de cada botella. Así el margen que ves es el de verdad.',
          'Te avisa lo que quedó bajo su mínimo antes del fin de semana, y los reportes te dicen qué se vende y cuánto te deja cada producto.',
        ],
        visual: { tipo: 'video', codigo: 'stock-y-compras' },
      },
      {
        titulo: 'El turno de noche, cuadrado.',
        parrafos: [
          'Cada cajero entra con su usuario. Al cerrar cuenta el efectivo y anota el cierre de la máquina de tarjetas sin ver cuánto debería haber: así cuenta la plata y no el número de la pantalla. Si falta o sobra, lo ves tú.',
          'Cada cierre queda con quién lo hizo y su diferencia. Reabrirlo pide la clave de un administrador y un motivo, y la bitácora te dice quién hizo qué y cuándo.',
          'Fiar también lo decides tú: solo fía el que tiene el permiso, y cada cliente tiene su tope.',
        ],
        visual: { tipo: 'video', codigo: 'cierre-de-caja' },
      },
      {
        titulo: 'Con qué equipos funciona.',
        parrafos: [
          'Este sistema de ventas para botillería funciona con lo que ya tienes en el mesón. Entras desde el navegador del computador, la tablet o el celular, o instalas la caja para Windows y Mac, que sigue vendiendo e imprimiendo si se corta internet y sube las ventas cuando vuelve.',
        ],
        lista: [
          'Lector de códigos de barras',
          'Impresora térmica de 80 mm',
          'Máquina de tarjetas Mercado Pago Point o TUU: el monto llega solo',
          'Computador, tablet o celular',
        ],
        visual: { tipo: 'pantalla', codigo: 'caja-instalada' },
      },
    ],
    preguntas: [
      {
        pregunta: '¿Hay un sistema gratis para dar boletas en la botillería?',
        respuesta:
          'Sí, el del SII, en su sitio y en su app. Emite la boleta, pero no lleva tu stock, no cuadra la caja del turno ni cobra el casco: cada boleta se hace aparte de la venta. Con HiGestio la boleta sale sola al cobrar, y el cambio desde el sistema gratuito lo hacemos contigo.',
      },
      {
        pregunta: '¿Puedo vender la caja y la unidad del mismo producto?',
        respuesta:
          'Sí. En la ficha de la cerveza agregas sus presentaciones: el six-pack de 6 y la caja de 24, con su precio y su código. En el mostrador pasas el código o la buscas por nombre, y el stock baja en latas, en un solo producto.',
      },
      {
        pregunta: '¿Cómo sé si me falta plata en el turno de noche?',
        respuesta:
          'Cada cajero cierra su turno contando la plata, sin ver cuánto debería haber. La diferencia la ves tú como administrador, en el cierre que queda a su nombre. Y nadie reabre un cierre sin la clave de un administrador.',
      },
      {
        pregunta: '¿Cuál es el código SII de una botillería?',
        respuesta: 'El 472200: venta al por menor de bebidas alcohólicas y no alcohólicas en comercios especializados (botillerías).',
      },
      {
        pregunta: '¿Me sirve si también vendo abarrotes?',
        respuesta:
          'Sí. Por el mismo mostrador pasa todo lo que tengas cargado: los abarrotes, las bebidas, el hielo y lo del kiosco, cada uno con su stock.',
      },
      {
        pregunta: '¿Funciona sin internet?',
        respuesta:
          'En el navegador necesita internet. La caja para Windows y Mac sigue vendiendo e imprimiendo si se corta, y sube las ventas sola cuando vuelve la conexión.',
      },
    ],
    relacionadas: ['/punto-de-venta', '/control-de-stock', '/compras-y-proveedores', '/caja-y-gastos', '/guias/cambiarse-del-e-boleta-del-sii', '/guias/voucher-o-boleta-electronica'],
    plan: 'higestio',
  },

  {
    ruta: '/sistema-para-panaderia',
    h1: 'El sistema para tu panadería: el pan por kilo y las horneadas.',
    bajada:
      'Pesas el pan y la etiqueta de la balanza entra sola a la cuenta. Anotas cada horneada, la receta descuenta la harina y la torta del sábado queda con su abono. La boleta sale al SII.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro({ rubro: 'panaderia' }) },
    visual: { tipo: 'pantalla', codigo: 'mostrador' },
    secciones: [
      {
        titulo: 'De la primera horneada al cierre.',
        parrafos: [
          'Sale la primera horneada y anotas cuánto salió de cada pan, todo de una. A media mañana sale otra y la anotas igual: el día va sumando. Si el pan tiene su receta, la harina, la manteca y la levadura bajan solas del stock.',
          'En el mesón pesas la hallulla, la balanza imprime su etiqueta y la pasas por el lector: entra con su peso y su precio, sin tipear nada. Las empanadas y el queque están a un toque, entre lo más vendido.',
          'En la tarde pasan a dejar el abono de la torta del sábado. En la noche ves cuánto hiciste, cuánto vendiste y cuánto se perdió, y cierras la caja.',
        ],
        visual: { tipo: 'video', codigo: 'vender-con-boleta' },
      },
      {
        titulo: 'El pan por kilo, con la etiqueta de tu balanza.',
        parrafos: [
          'La balanza que imprime etiqueta con código de barras ya trae el peso o el precio adentro. Le dices al sistema una vez cómo viene tu etiqueta, probando con una de verdad, y desde ahí cada pesada entra sola a la cuenta.',
          'Así nadie tipea el peso con la coma corrida, que es el error más caro del mesón. Dos pesadas del mismo pan quedan en dos líneas, como las marcó la balanza.',
          'Sin balanza de etiqueta también vendes por kilo: eliges el pan y escribes el peso o la plata que pidió el cliente. Y si te piden cuatro hallullas, las vendes de a una y el stock baja lo que pesan.',
        ],
        visual: { tipo: 'pantalla', codigo: 'mostrador-cuenta' },
      },
      {
        titulo: 'Las horneadas, la receta y lo que te deja cada pan.',
        parrafos: [
          'En Producción del día anotas cada horneada cuando sale. Al cierre ves, pan por pan, cuánto hiciste, cuánto vendiste, cuánto se perdió y cuánto queda. Si todos los días te sobra la misma bandeja, ahí está la señal para amasar menos.',
          'En Recetas dices qué insumos lleva cada producto, por kilo o por unidad. Al producir se descuentan solos, y el sistema te dice cuánto te cuesta hacerlo y cuánto te deja con el precio que tiene. Para eso, cada insumo tiene que tener su costo cargado.',
          'La producción y las recetas vienen incluidas en el plan.',
        ],
        visual: { tipo: 'pantalla', codigo: 'reportes' },
      },
      {
        titulo: 'La torta del sábado y el reparto a los almacenes.',
        parrafos: [
          'Tomas el encargo con el nombre y el teléfono de quien lo retira, el día, lo que va escrito en la torta y el abono, que entra a la caja ese mismo día. La pantalla te muestra qué se retira mañana y cuánto falta por cobrar.',
          'Al retirar, la boleta sale por el total y a la caja entra solo el saldo. Si el encargo se anula, el sistema te pregunta si devolviste el abono, para que la caja no descuadre.',
          'Si le repartes pan a los almacenes del barrio, anotas el pedido de cada uno, armas la hoja de ruta y en la puerta anotas lo que no se quedó: se le cobra solo lo que dejaste. Los encargos y el reparto también vienen incluidos.',
        ],
      },
      {
        titulo: 'La boleta sale al SII, también por dos hallullas.',
        parrafos: [
          'Desde 2023 la boleta va desde $1, así que también se da por dos hallullas. Por eso tiene que salir en el mismo gesto de cobrar: cobras, HiGestio la envía al SII y la térmica de 80 mm la imprime.',
          'En Mis ventas ves cada boleta con su estado, y si el SII no acepta una, la corriges y la reenvías. Para el almacén al que le repartes también tienes factura y guía de despacho.',
          'Necesitas tu certificado digital y tus folios, y adentro te decimos dónde sacarlos. Si hoy das boletas en el portal gratuito del SII, el sistema te guía para cambiarte y el trámite lo hacemos contigo.',
        ],
        visual: { tipo: 'boleta' },
      },
      {
        titulo: 'La harina, el stock y la merma.',
        parrafos: [
          'La harina te llega por saco: lo dices una vez en su ficha, y al anotar la factura pones los sacos y el stock entra en kilos. El sistema te avisa cuando un insumo queda bajo su mínimo.',
          'El pan que sobró se anota como merma con un botón y queda valorizado al costo. Así ves cuánta plata se perdió en los últimos 30 días.',
          'Cuando sube la harina, cambias los precios de una, todos o solo lo que se vende por kilo, y ves cuánto te deja cada pan con el precio nuevo antes de guardar.',
        ],
        visual: { tipo: 'video', codigo: 'stock-y-compras' },
      },
      {
        titulo: 'La caja cuadrada, con los equipos que ya tienes.',
        parrafos: [
          'Abres con el fondo, cobras en efectivo, tarjeta o transferencia, y al cierre cuentas la plata una vez. El que cierra no ve cuánto debería haber: la diferencia la ves tú.',
          'Funciona en el navegador del computador o la tablet que ya tienes, con tu lector, tu impresora térmica de 80 mm y tu balanza de etiqueta. Con Mercado Pago Point o TUU el monto llega solo a la máquina. Y la caja para Windows y Mac sigue vendiendo si se corta internet.',
        ],
        visual: { tipo: 'video', codigo: 'cierre-de-caja' },
      },
    ],
    preguntas: [
      {
        pregunta: '¿Me sirve la balanza que ya tengo?',
        respuesta:
          'Si imprime etiquetas con código de barras de 13 números que empiezan con 2, sí. En Configuración pasas una etiqueta de verdad y eliges cómo se lee, con el peso o con el precio. Cada pan lleva en su ficha el mismo código de producto que tiene en la balanza. Si tu balanza no imprime etiqueta, escribes el peso en la caja.',
      },
      {
        pregunta: '¿Cuánto me cuesta hacer cada pan?',
        respuesta:
          'Depende de tu receta y de lo que pagas por cada insumo. Si cargas la receta y cada insumo tiene su costo, el sistema te dice cuánto te cuesta cada producto y cuánto te deja con su precio. Viene incluido en el plan.',
      },
      {
        pregunta: '¿Qué porcentaje de merma es normal en una panadería?',
        respuesta:
          'No hay un número que sirva para todas: depende de cuánto horneas, a qué hora y de tu barrio. Lo que sirve es medir la tuya. El cierre de producción te dice cada día qué parte de lo que hiciste se perdió, pan por pan.',
      },
      {
        pregunta: '¿Cómo cobro el abono de una torta y el saldo al retirarla?',
        respuesta:
          'Anotas el encargo con el día de retiro y el abono, que entra a la caja ese día. Si dejan otro abono, lo sumas. Al retirar, la boleta sale por el total y cobras solo el saldo.',
      },
      {
        pregunta: '¿Cuál es el código SII de una panadería?',
        respuesta:
          'El 107100 si elaboras (elaboración de productos de panadería y pastelería) y el 472105 si solo vendes (venta al por menor en comercios especializados de productos de panadería y pastelería). Tu contador te dice cuál o cuáles te corresponden.',
      },
      {
        pregunta: '¿Sirve para pastelería y amasandería?',
        respuesta:
          'Sí, es el mismo software para panadería, pastelería y amasandería. La pastelería usa más los encargos con abono; la amasandería, el pan por kilo, las horneadas y la merma.',
      },
    ],
    relacionadas: ['/produccion-y-recetas', '/con-balanza', '/punto-de-venta', '/control-de-stock', '/guias/monto-minimo-boleta', '/guias/cambiarse-del-e-boleta-del-sii'],
    plan: 'higestio',
  },

  {
    ruta: '/sistema-para-cafeteria',
    h1: 'El sistema para tu cafetería: pedidos, barra y caja.',
    bajada:
      'Tomas el pedido en la tablet o el celular, la comanda sale impresa en la barra o en la cocina, cobras dividiendo la cuenta como la pidan y cierras la caja cuadrada. Si se cae internet, sigue andando.',
    accion: { texto: 'Crear mi cafetería', a: ENLACE_DEL_RESTAURANT },
    visual: { tipo: 'pantalla', codigo: 'restaurant-pedido' },
    secciones: [
      {
        titulo: 'Una mañana en la cafetería.',
        parrafos: [
          'Abres la caja con el fondo del día. Sin la caja abierta no se abre ninguna mesa, así nada queda fuera del turno.',
          'Llega el primero por un café para llevar y lo cobras en el mesón. Se sienta una pareja en la mesa de la ventana y el garzón les toma el pedido en el celular: el café sale en la barra y el sándwich en la cocina, cada uno en su impresora.',
          'A mediodía piden la cuenta separada. En la noche cierras con el arqueo por forma de pago y la propina de cada garzón.',
        ],
        visual: { tipo: 'pantalla', codigo: 'restaurant-caja' },
      },
      {
        titulo: 'Un sistema de comandas para cafetería.',
        parrafos: [
          'La carta con lo más pedido arriba, un buscador y las opciones de cada producto en botones grandes. El pedido se toma en la tablet, en el celular del garzón o en el computador de la caja.',
          'La comanda sale en la térmica de la barra o de la cocina según el producto: sin precios, con el número grande y solo lo nuevo. Si la mesa pide otro cortado, sale solo el cortado.',
          'Anular algo pide un motivo y la clave del supervisor.',
        ],
      },
      {
        titulo: 'Las mesas, el mesón y el para llevar, en la misma pantalla.',
        parrafos: [
          'El plano de tu local, con sus sectores. Cada mesa dice quién la atiende, cuánto lleva y hace cuánto llegó. Mueves la cuenta de una mesa a otra, o juntas dos cuando llega un grupo.',
          'El para llevar y la barra van en la misma pantalla que las mesas. Y los pedidos de Uber Eats entran a la misma caja, con su precio de app; lo que la app te debe queda en Por recibir.',
        ],
        visual: { tipo: 'pantalla', codigo: 'restaurant-salon' },
      },
      {
        titulo: 'Cobras como te pidan la cuenta.',
        parrafos: [
          'La precuenta sale con la propina sugerida, y la propina se agrega con un toque. Cobras todo junto, en partes iguales, por monto o por plato, con varios medios de pago y el vuelto.',
          'Las cortesías y lo que consume tu personal también se anotan, con su motivo. Así el café que regalaste no aparece como plata que falta.',
        ],
        visual: { tipo: 'pantalla', codigo: 'restaurant-cobro-celular' },
      },
      {
        titulo: 'Cierras el día cuadrado.',
        parrafos: [
          'El arqueo por forma de pago contra lo que contaste, la propina de cada garzón y cada anulación con su motivo. El resumen del dueño se baja a Excel, con gráficos.',
          'Si se cae internet, sigues atendiendo: mesas, pedidos, comandas y cobros. Al volver, todo se sube solo y en orden, sin imprimir dos veces.',
        ],
        visual: { tipo: 'pantalla', codigo: 'restaurant-cierre' },
      },
      {
        titulo: 'La receta del capuchino y lo que te deja.',
        parrafos: [
          'Cargas la receta de cada producto con sus insumos, y ves cuánto te cuesta y cuánto margen te deja. El stock baja cuando sale el papel de la comanda, y las compras entran con costo promedio.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿Qué sistema pos sirve para una cafetería chica?',
        respuesta:
          'Uno que tome el pedido rápido en el mesón y en la mesa, y que mande cada cosa a donde se prepara. Este sistema pos para cafetería hace las dos: el para llevar y las mesas van en la misma pantalla, y la comanda sale en la barra o en la cocina según lo que pidan.',
      },
      {
        pregunta: '¿Tengo que comprar equipos?',
        respuesta:
          'Usas el computador, la tablet y los celulares que ya tienes. Para la comanda en papel, una impresora térmica en la barra o en la cocina, conectada al computador del local.',
      },
      {
        pregunta: '¿Qué pasa si se cae internet?',
        respuesta: 'Sigues atendiendo: mesas, pedidos, comandas y cobros. Al volver, todo se sube solo y en orden, sin imprimir dos veces.',
      },
      {
        pregunta: '¿Sirve con Uber Eats?',
        respuesta: 'Sí. Los pedidos de Uber Eats entran en la misma caja, con su precio de app, y lo que te debe queda en Por recibir.',
      },
      {
        pregunta: '¿Cuánto cuesta?',
        respuesta:
          'Un precio fijo al mes por local, con el IVA incluido y todo adentro: lo ves más arriba. Sin comisión sobre lo que vendes ni cobro por mesa o por garzón.',
      },
      {
        pregunta: '¿Cuánto me demoro en partir?',
        respuesta: 'Lo armas en una tarde: el plano del local, la carta y quién atiende. Al otro día ya tomas pedidos.',
      },
      {
        pregunta: '¿Cómo aprende mi equipo?',
        respuesta:
          'Cada pantalla tiene Aprende a usarlo: te muestra el paso a paso con videos cortos, en la tablet, el celular y el computador. Y tus ventas las bajas a Excel cuando quieras, sin pedirle permiso a nadie.',
      },
    ],
    relacionadas: ['/sistema-para-restaurantes', '/precios'],
    plan: 'restaurant',
  },
]
