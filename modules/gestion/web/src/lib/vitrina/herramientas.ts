import { DIAS_DE_PRUEBA, enlaceAlRegistro } from '../landing'
import { LINEAS_PARA_IMPRIMIR, RENGLONES_DE_MOVIMIENTOS, RENGLONES_DE_PRODUCTOS } from './planillas'
import type { PaginaDeContenido } from './tipos'

/**
 * LAS HERRAMIENTAS (24-11-2026): planillas gratis en Excel para el que busca
 * "cuadre de caja diario en excel gratis", "inventario negocio excel" o
 * "cuaderno de fiados". Ese no compra hoy: se lleva la planilla, y la página
 * termina mostrándole cómo se hace lo mismo en HiGestio, con la prueba.
 *
 * La planilla tiene que servir sola, sin registrarse y sin HiGestio. Lo que
 * la página dice de ella se comprobó abriéndola en Numbers con datos de
 * ejemplo; lo que dice de HiGestio es lo mismo que prometen las páginas de
 * cada función (`funciones.ts`), y nada más.
 */

const PRUEBA = { texto: `Probar HiGestio ${DIAS_DE_PRUEBA} días gratis`, a: enlaceAlRegistro() }
const miles = (n: number) => n.toLocaleString('es-CL')

export const HERRAMIENTAS: PaginaDeContenido[] = [
  {
    ruta: '/herramientas/cuadre-de-caja-diario',
    h1: 'Cuadre de caja diario en Excel, gratis.',
    bajada:
      'Una planilla para cerrar el día sabiendo si la caja cuadró. Anotas con cuánto abriste y lo que entró y salió, cuentas los billetes y te dice si faltó o sobró. Para bajar, sin registrarte.',
    accion: PRUEBA,
    planilla: {
      codigo: 'cuadre-de-caja',
      vista: {
        hoja: 'Cuadre del día',
        encabezados: [],
        filas: [
          ['Fondo con que abriste', '$20.000'],
          ['Ventas en efectivo', '$135.500'],
          ['Otras entradas de efectivo', '$5.000'],
          ['Salidas de efectivo', '$18.000'],
          ['Efectivo esperado', '$142.500'],
          ['Efectivo contado', '$142.400'],
          ['Resultado', 'Faltó'],
        ],
        filasCalculadas: [4, 5, 6],
      },
    },
    secciones: [
      {
        titulo: 'Qué trae la planilla.',
        parrafos: [
          'Dos hojas. Cuadre del día es una página para imprimir o llenar en el computador: lo que debería haber en el cajón, lo que contaste billete por billete, el cuadre, las tarjetas y las transferencias, y lo que dejas para mañana.',
          'El mes junta el cuadre de cada día en un renglón. Ahí ves qué días faltó plata, cuánto vendiste en total y quién cerró la caja.',
          'Escribes solo en las celdas amarillas. Lo demás se calcula solo, y si un renglón no te pasó, lo dejas vacío.',
        ],
      },
      {
        titulo: 'Cómo se hace el cuadre de caja.',
        parrafos: [
          'El cuadre compara dos números: el efectivo que debería haber en el cajón y el que hay de verdad. Si son iguales, la caja cuadró.',
          'Lo que debería haber se calcula así, y es lo que hace la planilla por ti:',
        ],
        tabla: {
          encabezados: ['', 'Qué es', 'Ejemplo'],
          filas: [
            ['Fondo', 'El sencillo con que abriste la caja', '$20.000'],
            ['Más ventas en efectivo', 'Lo que vendiste al contado', '$135.500'],
            ['Más otras entradas', 'Abonos de fiado en efectivo, sencillo que pusiste', '$5.000'],
            ['Menos salidas', 'Lo que pagaste o sacaste del cajón', '$18.000'],
            ['Efectivo esperado', 'Lo que debería haber al cerrar', '$142.500'],
          ],
        },
      },
      {
        titulo: 'Cómo se usa, paso a paso.',
        parrafos: ['Toma cinco minutos al cerrar, y menos cuando le tomas la mano.'],
        pasos: [
          'Baja la planilla y ábrela en Excel, Google Sheets o Numbers. También la puedes imprimir y llenar a mano.',
          'Al abrir, anota el fondo: el sencillo con que partes.',
          'Durante el día, anota lo que sacas del cajón para pagar algo, con la boleta o el papel al lado.',
          'Al cerrar, escribe las ventas en efectivo y cuenta cuántos billetes y monedas hay de cada uno.',
          'Mira el resultado: cuadró, faltó o sobró, y por cuánto.',
          'Anota cuánto dejas para mañana. El resto es lo que retiras, y los números del día van a la hoja El mes.',
        ],
      },
      {
        titulo: 'Si faltó o sobró plata.',
        parrafos: [
          'Una diferencia chica pasa: un vuelto mal dado o una moneda que se cayó. Lo que importa es que no se repita, y en la hoja El mes ves si los faltantes caen siempre el mismo día o con la misma persona.',
          'Antes de pensar mal, revisa lo de siempre: un pago al proveedor que no anotaste, una venta con tarjeta que se anotó como efectivo o un abono de fiado que entró sin anotarse.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿La planilla es gratis de verdad?',
        respuesta: 'Sí. La bajas sin registrarte y sin dejar tu correo, y es tuya: la puedes cambiar, copiar y compartir.',
      },
      {
        pregunta: '¿Funciona en Google Sheets o en el celular?',
        respuesta:
          'Sí. Se abre en Excel, en Google Sheets (la subes a tu Drive) y en Numbers, también en el celular. Las fórmulas son de las comunes y andan en todos.',
      },
      {
        pregunta: '¿Qué billetes y monedas trae?',
        respuesta:
          'Los que circulan hoy en Chile: billetes de 20 mil, 10 mil, 5 mil, 2 mil y mil, y monedas de 500, 100, 50 y 10. Las de 1 y 5 pesos ya no se hacen, y el vuelto en efectivo se redondea a 10 pesos.',
      },
      {
        pregunta: '¿Cuadro también las tarjetas?',
        respuesta:
          'Sí. Anotas lo que vendiste con tarjeta y el total del comprobante de cierre de tu máquina, y la planilla te dice la diferencia. Lo mismo con las transferencias, contra lo que llegó al banco.',
      },
      {
        pregunta: '¿Y si tengo más de una caja?',
        respuesta: 'Usa una copia de la planilla por caja. Cada una cuadra su propio cajón, con su fondo y su conteo.',
      },
    ],
    conHigestio: {
      titulo: 'En HiGestio, la caja sabe sola cuánto debería haber.',
      texto:
        'Cada venta al contado entra sola a la caja, y lo que sacas lo anotas con su motivo. Al cerrar cuentas una vez, y el sistema te dice si cuadró, faltó o sobró, en el cajón y en la máquina de tarjetas.',
      lista: [
        'El cajero cuenta sin ver la cifra que debería haber.',
        'Cada cierre queda guardado, con quién lo hizo y la diferencia.',
        'Los gastos, con su factura y su IVA, salen de la caja que elijas.',
      ],
      pagina: '/caja-y-gastos',
    },
    relacionadas: ['/caja-y-gastos', '/herramientas/inventario-en-excel', '/herramientas/cuaderno-de-fiados'],
  },

  {
    ruta: '/herramientas/inventario-en-excel',
    h1: 'Planilla de inventario en Excel para tu negocio, gratis.',
    bajada:
      'Tus productos con su costo, su precio y su stock. Anotas lo que entra y lo que sale, y la planilla te dice cuánto queda, qué hay que reponer y cuánta plata tienes en el estante. Para bajar, sin registrarte.',
    accion: PRUEBA,
    planilla: {
      codigo: 'inventario',
      vista: {
        hoja: 'Productos',
        encabezados: ['Producto', 'Stock actual', 'Stock mínimo', 'Reponer'],
        filas: [
          ['Bebida cola 1,5 L', '16', '12', ''],
          ['Arroz grado 2, 1 kg', '30', '10', ''],
          ['Pan amasado', '8,5', '5', ''],
          ['Azúcar 1 kg', '3', '6', 'Reponer'],
        ],
        columnasCalculadas: [1, 3],
      },
    },
    secciones: [
      {
        titulo: 'Qué trae la planilla.',
        parrafos: [
          'Tres hojas. En Productos va cada producto con su código, su costo, su precio de venta, el stock con que partes y el mínimo bajo el que no quieres quedar. De ahí salen solos el margen, el stock actual, lo que hay que reponer y la plata que tienes en el estante, a lo que te costó.',
          'En Movimientos anotas lo que entra y lo que sale, con su motivo: compra, venta, merma o ajuste. Y Conteo es la hoja para recorrer el local contando: te dice la diferencia con la planilla, en unidades y en plata.',
          `Viene lista para ${miles(RENGLONES_DE_PRODUCTOS)} productos y ${miles(RENGLONES_DE_MOVIMIENTOS)} movimientos, con cuatro productos de ejemplo para que veas cómo se llena.`,
        ],
      },
      {
        titulo: 'Cómo se usa, paso a paso.',
        parrafos: ['Lo que más cuesta es el primer día, cuando cuentas todo. Después es anotar lo que llega.'],
        pasos: [
          'Baja la planilla y borra los productos de ejemplo.',
          'Anota tus productos, uno por renglón. Si uno no tiene código de barras, invéntale uno corto, como P001: el código es lo que une las hojas.',
          'Cuenta lo que tienes hoy y escríbelo en Stock inicial.',
          'Cuando llega mercadería, anótala en Movimientos como entrada. Lo vendido, lo que se echó a perder y lo que regalaste, como salida.',
          'Antes de hacer el pedido al proveedor, mira la columna Reponer.',
          'Una vez al mes, cuenta con la hoja Conteo y anota cada diferencia en Movimientos como Ajuste.',
        ],
      },
      {
        titulo: 'Qué columnas debe tener un inventario.',
        parrafos: ['Las que trae la planilla, y para qué sirve cada una:'],
        tabla: {
          encabezados: ['Columna', 'Para qué sirve'],
          filas: [
            ['Código', 'Une el producto con sus entradas y salidas. El de barras, o uno que inventes.'],
            ['Costo y precio de venta', 'Te dicen cuánto te deja cada producto y cuánta plata tienes en el estante.'],
            ['Stock inicial', 'Lo que contaste el día que empezaste.'],
            ['Entradas y salidas', 'Lo que llegó y lo que salió desde entonces.'],
            ['Stock actual', 'Lo que debería haber hoy: el inicial, más lo que entró, menos lo que salió.'],
            ['Stock mínimo', 'Bajo eso, la planilla te marca el producto para reponer.'],
          ],
        },
      },
      {
        titulo: 'Lo que una planilla no hace sola.',
        parrafos: [
          'La planilla no sabe lo que vendiste: eso lo anotas tú. Por eso casi todos anotan bien las compras, se cansan de anotar las ventas, y el stock de la planilla se va alejando del estante.',
          'Si te pasa, no la botes. Cuenta seguido, de a un estante, y anota la diferencia como Ajuste: así la planilla sigue diciendo lo que hay, aunque no anotes cada venta.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿La planilla es gratis de verdad?',
        respuesta: 'Sí. La bajas sin registrarte y sin dejar tu correo, y es tuya: le agregas columnas, la copias y la compartes.',
      },
      {
        pregunta: '¿Puedo escanear los códigos con la pistola?',
        respuesta:
          'Sí. El lector de códigos escribe como un teclado: pones el cursor en la columna Código y pasas el producto. La columna está como texto, así que el código sale entero y no como 7,8E+12.',
      },
      {
        pregunta: '¿El costo va con IVA o sin IVA?',
        respuesta: 'Como prefieras, pero igual en el costo y en el precio: los dos con IVA o los dos sin IVA. Si los mezclas, el margen sale mal.',
      },
      {
        pregunta: '¿Y si tengo más productos?',
        respuesta: 'Copia el último renglón hacia abajo, en Productos y en Conteo, y las fórmulas lo siguen.',
      },
      {
        pregunta: '¿Puedo pasar esta lista a un sistema después?',
        respuesta: 'A HiGestio, sí: si te cambias, tu lista de productos en Excel la subimos nosotros.',
      },
    ],
    conHigestio: {
      titulo: 'En HiGestio, cada venta descuenta del stock sola.',
      texto:
        'No hay que anotar las ventas: el mostrador descuenta del stock al cobrar y te avisa lo que se está acabando. Las compras lo suben cuando anotas la factura del proveedor.',
      lista: [
        'Cuentas el inventario de a un estante, con el lector, y la diferencia te la dice en plata.',
        'Las mermas, a lo que te costaron, en su propia pestaña.',
        'Cambias los precios de un estante entero con un porcentaje.',
      ],
      pagina: '/control-de-stock',
    },
    relacionadas: ['/control-de-stock', '/compras-y-proveedores', '/herramientas/cuadre-de-caja-diario'],
  },

  {
    ruta: '/herramientas/cuaderno-de-fiados',
    h1: 'Cuaderno de fiados para imprimir, o en Excel.',
    bajada:
      'Una hoja por cliente para imprimir y anotar a mano lo fiado, lo abonado y lo que debe. Y si prefieres el computador, el mismo cuaderno en Excel, con el tope de cada uno y el total por cobrar. Gratis y sin registrarte.',
    accion: PRUEBA,
    planilla: {
      codigo: 'fiado',
      vista: {
        hoja: 'Para imprimir',
        encabezados: ['Fecha', 'Qué se llevó', 'Fiado', 'Abonó', 'Debe'],
        filas: [
          ['01-12', 'Pan, leche y té', '$4.350', '', '$4.350'],
          ['03-12', 'Aceite y arroz', '$3.200', '', '$7.550'],
          ['05-12', 'Abono', '', '$3.000', '$4.550'],
        ],
        columnasCalculadas: [4],
      },
    },
    secciones: [
      {
        titulo: 'Qué trae la planilla.',
        parrafos: [
          `Para imprimir es la hoja del cuaderno: arriba el cliente, su teléfono, su tope y qué días paga, y abajo ${LINEAS_PARA_IMPRIMIR} líneas con la fecha, lo que se llevó, lo fiado, lo abonado, lo que debe y su firma. Imprimes una por cliente y las guardas en una carpeta.`,
          'Si lo llevas en el computador o en el celular, Clientes y Movimientos son el mismo cuaderno sin papel. Anotas cada fiado y cada abono, y la planilla suma lo que debe cada uno, cuánto le queda de su tope y el total que tienes por cobrar.',
        ],
      },
      {
        titulo: 'Cómo llevar el cuaderno de fiados.',
        parrafos: ['Lo que hace que un fiado se cobre, más allá de la planilla:'],
        pasos: [
          'Ponle un tope a cada cliente antes de fiarle: lo máximo que le prestas.',
          'Anota cada fiado en el momento, con la fecha y lo que se llevó, no solo el monto. Es lo primero que te van a preguntar.',
          'Cuando abone, anótalo en la misma hoja: lo que debe queda a la vista en la última línea.',
          'Pídele su firma o sus iniciales en cada línea. Te ahorra discusiones después.',
          'Acuerda qué días paga y anótalo arriba.',
          'Una vez a la semana, mira quién pasó su tope o lleva más tiempo sin abonar, y cobra.',
        ],
      },
      {
        titulo: 'Fiar sin perder plata.',
        parrafos: [
          'El fiado es plata tuya en la casa de otro. Conviene que sea poca por persona y que vuelva rápido: un tope bajo al principio, que subes a los que pagan bien.',
          'Lo difícil del cuaderno de papel no es anotar, es sumar. Con muchos clientes, saber cuánto te deben en total toma una tarde, y esa suma es la que la planilla hace sola.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿Tengo que registrarme para bajarla?',
        respuesta: 'No. La bajas directo, sin dejar tu correo. Es tuya: la imprimes las veces que quieras y la compartes.',
      },
      {
        pregunta: '¿Cómo la imprimo?',
        respuesta: `Abre la hoja Para imprimir y manda a imprimir esa hoja, en carta o A4 vertical. Sale en una página, con ${LINEAS_PARA_IMPRIMIR} líneas.`,
      },
      {
        pregunta: '¿Qué pasa si un cliente pasa su tope?',
        respuesta: 'En la hoja Clientes, al lado de lo que debe, aparece Pasó el tope. En el papel lo ves en la columna Debe.',
      },
      {
        pregunta: '¿Cómo le muestro al cliente lo que debe?',
        respuesta: 'Con su hoja, que tiene cada cosa que se llevó y cada abono, en orden. Le sacas una foto y se la mandas, o se la muestras en el mostrador.',
      },
    ],
    conHigestio: {
      titulo: 'En HiGestio, el fiado se anota solo al cobrar.',
      texto:
        'Al cobrar eliges Fiado y el cliente, y lo que se llevó queda en su cuenta, con su boleta. Si con esa compra se pasa de su tope, el mostrador frena la venta.',
      lista: [
        'Quién te debe, cuánto y desde cuándo, ordenado para salir a cobrar.',
        'Cada abono entra a la caja con el medio con que pagó.',
        'La cuenta del cliente, para imprimirla o mandársela por mensaje.',
        'Lo que ya te debían en el cuaderno, lo cargas como deuda de antes.',
      ],
      pagina: '/fiado',
    },
    relacionadas: ['/fiado', '/herramientas/cuadre-de-caja-diario', '/software-para-minimarket'],
  },
]
