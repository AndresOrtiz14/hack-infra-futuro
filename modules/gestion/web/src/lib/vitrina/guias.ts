import { enlaceAlRegistro } from '../landing'
import type { PaginaDeContenido } from './tipos'

/**
 * LAS GUÍAS DEL SII: dudas reales del comercio, respondidas con la norma en la mano.
 *
 * Cada dato (plazos, montos, resoluciones, artículos y cómo es cada trámite)
 * se volvió a leer en la fuente oficial el día de `revisada`: sii.cl y la
 * Biblioteca del Congreso (bcn.cl). Si el SII cambia una página o una regla, se
 * corrige acá y se cambia la fecha. Lo que no se pudo confirmar no se publica.
 */
export const GUIAS: PaginaDeContenido[] = [
  {
    ruta: '/guias/cambiarse-del-e-boleta-del-sii',
    h1: 'Cómo dejar el e-Boleta del SII y emitir con tu propio sistema',
    bajada:
      'Mientras sigas en el sistema gratuito de boletas del SII, ningún otro sistema puede emitir tus boletas. El orden para cambiarte sin dejar de vender, y qué hacer si el e-Boleta falla o lo quieres usar en el computador.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    secciones: [
      {
        titulo: 'Por qué tu sistema nuevo todavía no puede emitir.',
        parrafos: [
          'El SII pide que cada negocio use un solo sistema de boletas electrónicas: el gratuito del SII, que en el celular se llama e-Boleta, o uno propio o de mercado. Mientras sigas inscrito en el gratuito, tus boletas salen de ahí y no de otro sistema.',
          'Por eso cambiarse no es solo instalar otro programa: es un trámite tuyo ante el SII. Y va al revés de lo que parece. Primero habilitas el sistema nuevo y recién al final te sales del gratuito, para no pasar ni un día sin poder dar boleta.',
          'Puedes ver sin clave qué documentos electrónicos tiene habilitados tu empresa. En la consulta pública de contribuyentes autorizados del SII escribes el RUT de la empresa y miras la lista.',
        ],
      },
      {
        titulo: 'Las dos formas de salir del gratuito.',
        parrafos: [
          'El SII da dos caminos, y sus propias preguntas frecuentes no coinciden. La 001.380.7816 dice que el cambio no se hace en el sitio web, y la 001.380.7820 dice que sí. Lo que comprobamos el 24-11-2026: la página de desafiliación existe en sii.cl, se llama "Desafiliación del sistema de boleta electrónica gratuito del SII" y se entra con la clave de quien representa a la empresa. Si en línea no te deja, usa el formulario.',
        ],
        tabla: {
          encabezados: ['Camino', 'Dónde se hace', 'Qué dice el SII'],
          filas: [
            [
              'En línea',
              'sii.cl, Servicios online, Boleta de Ventas y Servicios Electrónica, Sistema de Emisión de Boletas Electrónicas SII, opción "Desafiliación de Boleta Electrónica SII"',
              'Pregunta frecuente 001.380.7820, actualizada el 24-07-2026',
            ],
            [
              'En la oficina',
              'Formulario 2117 en la Dirección Regional o la unidad del SII de tu domicilio',
              'Pregunta frecuente 001.380.7816, actualizada el 23-07-2026. Pide habilitar el sistema nuevo en paralelo',
            ],
          ],
        },
      },
      {
        titulo: 'El orden para cambiarte sin dejar de vender.',
        parrafos: [
          'El instructivo de certificación del SII pide además que ya seas emisor electrónico, por ejemplo de facturas, o que te certifiques para eso al mismo tiempo. Durante todo el trámite sigues vendiendo con el e-Boleta.',
        ],
        pasos: [
          'Consigue tu certificado digital. El e-Boleta no lo pide, pero un sistema propio o de mercado sí, porque con él se firma cada boleta.',
          'Habilita el sistema nuevo mientras sigues en el e-Boleta. El representante legal pide al SII un set de pruebas, el sistema emite las boletas de prueba y el SII las revisa en 10 a 15 días hábiles, según su instructivo.',
          'Cuando llegue el visto bueno, el representante legal firma la declaración de cumplimiento. El SII te habilita a emitir desde el primer día de ese mes.',
          'Antes de salir, revisa y guarda lo que emitiste en el e-Boleta, con su resumen de ventas diarias.',
          'Recién ahora desafíliate del gratuito, en línea o con el Formulario 2117.',
          'Pide tus folios de boleta en el sistema nuevo y empieza a emitir con él.',
        ],
      },
      {
        titulo: '¿Qué hago si el e-Boleta del SII no funciona?',
        parrafos: [
          'Puede que el e-Boleta te falle antes de cambiarte o mientras haces el trámite. Estos son los casos que el SII explica en sus guías y preguntas frecuentes, y lo que dice que hagas.',
        ],
        lista: [
          'Te acabas de inscribir: el sistema te habilita en un plazo máximo de 3 horas. Espera y vuelve a entrar.',
          'Te sale "necesitas tener al menos un EMISOR registrado": entraste con un RUT que no está autorizado a emitir por la empresa. Entra con tu propio RUT y tu clave, no con los de la empresa, y pide que te agreguen como usuario.',
          'No aparece tu empresa o te sale "Error: null": en el menú de tres líneas eliges "Contribuyente" y presionas "Actualizar Contribuyente" hasta que el botón quede gris. Si tu empresa no aparece, eso lo hace otro usuario autorizado.',
          'Se cortó internet: la aplicación del celular sigue emitiendo y la versión web no. Las boletas que salen sin timbre electrónico por la conexión son igual de válidas.',
          'Se cortó la luz u otra emergencia te impide emitir: cuando todo vuelva, emites una boleta electrónica que resuma lo vendido en ese rato. Si un cliente pidió su boleta, anotas sus datos y se la emites aparte.',
          'Si nada de esto resulta: el SII indica ingresar una petición administrativa o contactar a su mesa de ayuda. En sii.cl, en Ayuda, está el Contacto web, que según el SII responde en un plazo máximo de 5 días hábiles. También tiene atención telefónica y oficinas.',
        ],
      },
      {
        titulo: 'Cómo usar el e-Boleta en el computador.',
        parrafos: [
          'En el computador no se instala nada: el sistema gratuito se usa en el sitio del SII, con el navegador, desde un notebook o un PC. En el celular se usa la aplicación e-Boleta SII, que está en Play Store, App Store y App Gallery. En el computador necesitas internet todo el rato; la aplicación del celular aguanta los cortes.',
          'El SII dice que el procedimiento es el mismo en la web y en la aplicación. En cada venta escribes el monto total a mano, y el detalle de los productos es opcional.',
        ],
        pasos: [
          'Entra a sii.cl, Servicios online, "Boleta de Ventas y Servicios Electrónica" y luego "Sistema de Emisión de Boletas Electrónicas SII", con tu RUT y tu clave.',
          'Elige la empresa con la que vas a emitir, escribe el monto total de la venta y presiona "Emitir".',
          'Elige boleta afecta o exenta, según lo que vendes.',
          'Si quieres, agrega los datos del cliente o el detalle de la venta.',
          'Revisa y presiona "Emitir". Después puedes imprimirla, descargarla o compartirla.',
        ],
      },
      {
        titulo: 'Lo que conviene saber antes de cambiarte.',
        parrafos: ['Tres cosas que confunden y que el SII deja escritas.'],
        lista: [
          'Boletas y facturas van por separado: el e-Boleta es independiente del facturador gratuito del SII. Salir de uno no te saca del otro.',
          'Ojo con volver a inscribirte en el gratuito: el SII avisa que, si lo haces, no podrás seguir usando tu otro sistema de boletas.',
          'Si tu sistema nuevo no logra emitir mientras sigues en el gratuito, no es una falla del programa: es la regla de un solo sistema.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿Puedo usar el e-Boleta y otro sistema de boletas al mismo tiempo?',
        respuesta:
          'No. El SII pide un solo sistema de boletas electrónicas. Sí puedes emitir boletas con un sistema y facturas con otro, porque el e-Boleta es independiente del facturador gratuito.',
      },
      {
        pregunta: '¿Cuánto demora cambiarse?',
        respuesta:
          'Lo que más demora es la revisión de las boletas de prueba: el instructivo del SII habla de 10 a 15 días hábiles. Mientras tanto sigues emitiendo con el e-Boleta.',
      },
      {
        pregunta: '¿Necesito certificado digital?',
        respuesta: 'Para el e-Boleta no. Para emitir con un sistema propio o de mercado sí, porque con él se firma cada boleta.',
      },
      {
        pregunta: '¿Hay un e-Boleta para el PC?',
        respuesta:
          'No hace falta instalar nada. En el computador se emite en el sitio del SII con tu RUT y tu clave, y en el celular con la aplicación e-Boleta SII.',
      },
      {
        pregunta: '¿Qué hago si el e-Boleta no me deja emitir?',
        respuesta:
          'Revisa los casos de arriba. Si fue un corte de luz, cuando vuelva emites una boleta que resuma lo vendido en ese rato. Si el error sigue, escríbele al SII por el Contacto web de sii.cl o ve a una oficina.',
      },
    ],
    relacionadas: ['/boleta-y-factura-electronica', '/punto-de-venta', '/punto-de-venta-sin-internet', '/guias/anular-boleta-electronica'],
    revisada: '24-11-2026',
    fuentes: [
      {
        texto: 'SII, pregunta frecuente 001.380.7803: un solo sistema de boletas electrónicas (actualizada el 22-07-2026)',
        url: 'https://www.sii.cl/preguntas_frecuentes/bol_electr_vtas_serv/001_380_7803.htm',
      },
      {
        texto: 'SII, pregunta frecuente 001.380.7816: Formulario 2117 y habilitación en paralelo (23-07-2026)',
        url: 'https://www.sii.cl/preguntas_frecuentes/bol_electr_vtas_serv/001_380_7816.htm',
      },
      {
        texto: 'SII, pregunta frecuente 001.380.7820: salir del sistema desde Servicios online (24-07-2026)',
        url: 'https://www.sii.cl/preguntas_frecuentes/bol_electr_vtas_serv/001_380_7820.htm',
      },
      {
        texto: 'SII, menú del Sistema de Emisión de Boletas Electrónicas SII: inscripción y desafiliación',
        url: 'https://www.sii.cl/servicios_online/3532-3810.html',
      },
      {
        texto: 'SII, Desafiliación del sistema de boleta electrónica gratuito del SII (se entra con clave)',
        url: 'https://www1.sii.cl/cvc_cgi/dte/pf2_desinscripcionBoleta',
      },
      {
        texto: 'SII, Instructivo para certificación de boletas electrónicas',
        url: 'https://www.sii.cl/factura_electronica/guia_emitir_boleta_servicio.htm',
      },
      {
        texto: 'SII, consulta pública de contribuyentes autorizados para emitir documentos electrónicos',
        url: 'https://palena.sii.cl/cvc/dte/ee_empresas_dte.html',
      },
      {
        texto: 'SII, guía "Emitir boletas electrónicas en e-Boleta SII" (junio de 2025)',
        url: 'https://www.sii.cl/ayudas/boleta_electronica/emitir_boletas_electronicas_en_e-boleta.pdf',
      },
      {
        texto: 'SII, guía "Reflejar actualización de datos de la empresa en e-Boleta SII" (junio de 2025)',
        url: 'https://www.sii.cl/ayudas/boleta_electronica/reflejar_actualizacion_de_datos_de_empresa_en_e-boleta.pdf',
      },
      {
        texto: 'SII, preguntas frecuentes 001.380.7800, 7801, 7804, 7806, 7814, 7837, 7871 y 8145',
        url: 'https://www.sii.cl/preguntas_frecuentes/bol_electr_vtas_serv/arbol_faqs_bol_electr_vtas_serv_2288.htm',
      },
      {
        texto: 'SII, pregunta frecuente 001.380.7837: emitir con cortes de luz y otras contingencias (05-11-2026)',
        url: 'https://www.sii.cl/preguntas_frecuentes/bol_electr_vtas_serv/001_380_7837.htm',
      },
      {
        texto: 'SII, Asistencia: Contacto web, atención telefónica y oficinas',
        url: 'https://www.sii.cl/ayudas/asistencia/3042-mesa_ayuda-3044.html',
      },
    ],
    conHigestio: {
      titulo: 'El trámite lo hacemos contigo.',
      texto:
        'HiGestio trae una guía para habilitarte ante el SII, paso por paso. Lo que va en el sitio del SII lo haces tú con tu clave, y las boletas de prueba las emitimos nosotros con tu certificado digital. Si vienes del e-Boleta, la desafiliación queda al final, para que no pases un día sin poder emitir.',
    },
  },
  {
    ruta: '/guias/voucher-o-boleta-electronica',
    h1: '¿El voucher es válido como boleta? Tarjeta, efectivo y transferencia',
    bajada:
      'Sí, pero solo por lo que te pagan con tarjeta, y según el modelo de emisión que declaraste en el SII. El efectivo y la transferencia llevan boleta electrónica siempre, tengas Transbank, Getnet o Mercado Pago.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    secciones: [
      {
        titulo: 'Cuándo el voucher vale como boleta.',
        parrafos: [
          'El voucher es el comprobante que entrega la máquina de tarjetas. El SII lo reconoce como boleta electrónica por los pagos con tarjeta de débito, crédito u otro medio de pago electrónico, cuando lo entrega un operador inscrito en el SII.',
          'Que te sirva como boleta depende del modelo de emisión que declaraste. Todo negocio que emite boletas electrónicas tiene que declararlo, y hay dos, con estos nombres en el sitio del SII:',
        ],
        lista: [
          '"No emito Boleta de Ventas y Servicios cuando recibo un pago electrónico": en la venta con tarjeta, el voucher es tu boleta.',
          '"Siempre emito Boleta de Ventas y Servicios aún cuando reciba un pago electrónico": en la venta con tarjeta das boleta, además del voucher.',
        ],
        tabla: {
          encabezados: ['Te pagan con', 'No emito', 'Siempre emito'],
          filas: [
            ['Efectivo', 'Boleta', 'Boleta'],
            ['Transferencia', 'Boleta', 'Boleta'],
            ['Tarjeta u otro pago electrónico', 'El voucher vale como boleta', 'Boleta y voucher'],
          ],
        },
      },
      {
        titulo: 'El efectivo y la transferencia llevan boleta siempre.',
        parrafos: [
          'La guía del SII lo dice así: independiente del modelo elegido, siempre se emite boleta por los pagos en efectivo y por transferencia. La transferencia no cuenta como pago electrónico para esto, aunque la plata llegue al tiro.',
          'Si tu máquina solo da voucher, la boleta del efectivo y de la transferencia la emites aparte: en tu sistema de caja, o en el sistema gratuito del SII, en el computador o con la aplicación e-Boleta.',
          'Y la tienes que entregar, impresa o virtual: por correo, mensaje, foto o código QR (Res. Ex. SII N° 53 de 2025). Rige desde el 1 de mayo de 2025 para quien tenía impresora y desde el 1 de marzo de 2026 para el resto. No entregarla se sanciona igual que no darla.',
        ],
      },
      {
        titulo: 'Transbank, Getnet y Mercado Pago: qué pasa con el efectivo.',
        parrafos: [
          'Las tres están vigentes en la nómina de operadores de medios de pago del SII, actualizada en noviembre de 2026, así que su voucher vale como boleta en los pagos con tarjeta. Con el efectivo cambia la cosa:',
        ],
        lista: [
          'Transbank: en octubre de 2024 la CMF lo multó por permitir que sus clientes emitieran boletas electrónicas a través de otra empresa, algo que según la CMF queda fuera de su giro. Si cobras con Transbank, la boleta del efectivo la emites con otro sistema.',
          'Mercado Pago: tiene un servicio de boletas para la Point Smart que se contrata aparte. Según Mercado Pago, para cobrar en efectivo en la máquina necesitas ese servicio, y al contratarlo recomienda declarar Siempre emito.',
          'Getnet: pregúntale si su máquina emite la boleta del efectivo y en qué condiciones. Si no, la emites aparte.',
          'Otra empresa: búscala en esa misma nómina. Redelcom y Red Apoyo, por ejemplo, aparecen como no vigentes.',
        ],
      },
      {
        titulo: 'Cómo declarar o cambiar tu modelo de emisión.',
        parrafos: [
          'Antes de empezar, una cosa: el modelo nuevo rige desde el día en que lo declaras, y para cambiarlo otra vez tienes que esperar al día siguiente. Por eso el SII recomienda hacer el cambio el día 1 del mes.',
        ],
        pasos: [
          'Entra a sii.cl, Servicios online, "Boleta de Ventas y Servicios Electrónica".',
          'Elige "Declaración de Modelo de Emisión" y entra con el RUT y la clave tributaria de la empresa.',
          'Lee las dos opciones, marca la que calza con lo que hace tu caja y presiona "Enviar declaración".',
          'Presiona "Confirmar" y descarga el comprobante. Guárdalo: es tu respaldo del modelo que declaraste.',
        ],
      },
      {
        titulo: 'Dónde ves tus vouchers ante el SII.',
        parrafos: [
          'Los operadores le informan al SII cada día las ventas con tarjeta de cada comercio, con hasta 3 días de desfase. Esos vouchers aparecen en tu Registro de Compras y Ventas (RCV), en la pestaña Venta, como "Total mes Comprobantes Pago Electrónicos (48)", cuando declaraste No emito o cuando nunca declaraste modelo.',
          'Ahí también los puedes corregir: el SII dice que si tus vouchers no calzan con tus ventas, modificas el RCV, por mes o por día. Y como la propuesta de tu Formulario 29 se arma con el RCV, el SII recomienda revisarlo seguido.',
          'La regla que te ahorra problemas: declara el modelo que tu caja hace de verdad.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿El voucher es válido como boleta?',
        respuesta:
          'Sí, por los pagos con tarjeta u otro medio electrónico, si lo entrega un operador inscrito en el SII y tu modelo de emisión es No emito. Con Siempre emito, das boleta además del voucher.',
      },
      {
        pregunta: '¿Tengo que dar boleta si me pagan en efectivo y tengo máquina de tarjetas?',
        respuesta:
          'Sí. El efectivo y la transferencia llevan boleta electrónica siempre, declares el modelo que declares. El voucher solo cubre lo que se paga con tarjeta.',
      },
      {
        pregunta: '¿La transferencia cuenta como pago electrónico?',
        respuesta: 'No para esto. El SII pide boleta por los pagos recibidos en efectivo y por transferencia electrónica.',
      },
      {
        pregunta: '¿Qué pasa si nunca declaré mi modelo de emisión?',
        respuesta:
          'El SII pide que todo el que emite boletas electrónicas lo declare. Mientras no lo hagas, tus vouchers aparecen en tu RCV igual que con No emito.',
      },
      {
        pregunta: '¿Puedo entregar la boleta sin imprimirla?',
        respuesta:
          'Sí. Desde la Res. Ex. SII N° 53 de 2025 se entrega impresa o virtual: por correo, mensaje, foto o código QR, entre otros medios.',
      },
    ],
    relacionadas: ['/con-mercado-pago-point', '/con-tuu', '/boleta-y-factura-electronica', '/guias/anular-boleta-electronica'],
    revisada: '24-11-2026',
    fuentes: [
      {
        texto: 'SII, guía "Declarar modelo de emisión de boletas electrónicas" (junio de 2025)',
        url: 'https://www.sii.cl/ayudas/boleta_electronica/declarar_modelo_emision_boletas_electronicas.pdf',
      },
      {
        texto: 'SII, portal Boleta electrónica y comprobante de pago electrónico (voucher)',
        url: 'https://www.sii.cl/destacados/boleta_electronica_voucher/index.html',
      },
      {
        texto: 'SII, nómina de administradores u operadores de medios de pago electrónicos (noviembre de 2026)',
        url: 'https://www.sii.cl/servicios_online/3532-administradores_operadores.html',
      },
      {
        texto: 'SII, guía "Visualizar los comprobantes de pago electrónico en el RCV" (junio de 2025)',
        url: 'https://www.sii.cl/ayudas/boleta_electronica_voucher/visualizar_los_comprobantes_de_pago_electronico_en_el_rcv.pdf',
      },
      {
        texto: 'Res. Ex. SII N° 53 de 2025: entrega impresa o virtual de la boleta y del voucher',
        url: 'https://www.sii.cl/normativa_legislacion/resoluciones/2025/reso53.pdf',
      },
      {
        texto: 'CMF, multa a Transbank por infracción a las limitaciones de su giro exclusivo (18-10-2024)',
        url: 'https://www.cmfchile.cl/portal/prensa/625/w4-article-86185.html',
      },
      {
        texto: 'Mercado Pago, servicio de boletas electrónicas para Point Smart',
        url: 'https://www.mercadopago.cl/mp/boletas-electronicas',
      },
    ],
    conHigestio: {
      titulo: 'Boleta en cada venta, también con tarjeta.',
      texto:
        'HiGestio emite la boleta electrónica en cada venta, se pague en efectivo, transferencia o tarjeta: por eso el modelo que calza es Siempre emito, y al terminar el trámite ante el SII el sistema te deja el enlace para declararlo. Al cerrar la caja anotas el total de tu máquina de tarjetas y lo ves al lado de lo que cobraste con tarjeta.',
    },
  },
  {
    ruta: '/guias/anular-boleta-electronica',
    h1: 'Cómo anular una boleta electrónica en el SII: la nota de crédito',
    bajada:
      'Una boleta electrónica no se borra ni se corrige: se anula con una nota de crédito electrónica que lleva su folio. Dónde se hace según cómo emites, y el plazo de seis meses para las devoluciones.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    secciones: [
      {
        titulo: 'Anular, bajar o subir el monto.',
        parrafos: [
          'El SII lo dice en sus guías: no existe la opción de modificar el monto de una boleta. Todo se arregla con un documento nuevo, y la boleta original queda como está.',
        ],
        lista: [
          'Anular: nota de crédito por el total de la boleta.',
          'Bajar el precio: nota de crédito que anula la boleta, y una boleta nueva con el monto correcto.',
          'Subir el precio: otra boleta, por la diferencia.',
        ],
      },
      {
        titulo: 'Si no emites facturas: en el sitio del SII.',
        parrafos: [
          'Si no estás habilitado como facturador electrónico, haces la nota de crédito en el sitio del SII, con tu clave tributaria o tu Clave Única y sin certificado digital. Si no tienes a mano el folio, búscalo en el resumen de ventas diarias del e-Boleta.',
        ],
        pasos: [
          'Entra a sii.cl, Servicios online, "Boleta de Ventas y Servicios Electrónica", y elige "Emitir nota de crédito electrónica".',
          'Elige la empresa y presiona "Enviar".',
          'Revisa que la fecha de la nota esté bien, elige boleta afecta o exenta y escribe el folio de la boleta que anulas.',
          'Escribe la razón, por ejemplo "devolución del cliente", y el monto total de la boleta. El IVA se calcula solo.',
          'Presiona "Validar y visualizar", escribe el código de la imagen y presiona "Emitir".',
        ],
      },
      {
        titulo: 'Si emites facturas: en el facturador gratuito o en tu sistema.',
        parrafos: [
          'Si eres facturador electrónico, la nota de crédito va desde el Sistema de Facturación Gratuito del SII o desde el sistema propio o de mercado que uses. Aquí sí necesitas certificado digital, para firmarla. Estos son los pasos en el facturador gratuito:',
        ],
        pasos: [
          'En sii.cl, Servicios online, "Factura electrónica", entra al "Sistema de facturación gratuito del SII" y elige la empresa.',
          'Ve a "Nota de crédito electrónica" y luego a "Nota de crédito (en blanco) para documentos no emitidos por el portal SII".',
          'Si no tienes los datos del cliente, pon el RUT de tu propia empresa. Después marca esa nota como "no incluir" en el Registro de Compras y Ventas.',
          'Detalla lo que anulas con cantidad y precio, elige boleta afecta o exenta, y escribe el folio y la razón.',
          'Presiona "Validar y visualizar", firma con la clave de tu certificado y revisa el documento.',
        ],
      },
      {
        titulo: 'El plazo: seis meses si te devolvieron algo.',
        parrafos: [
          'Para rebajar el IVA de una devolución, el producto tiene que volver dentro de seis meses desde que lo entregaste (artículo 21 N° 2 y artículo 70 de la Ley del IVA). Si lo despachaste después de la boleta, con guía de despacho, se cuenta desde la fecha de la guía.',
          'Si era un servicio, los seis meses corren desde que cobraste, o desde la boleta si la emitiste antes del pago (Circular SII N° 19 de 2022).',
          '¿Por qué lees tres meses en internet? Porque ese era el plazo hasta 2022, y el SII mantiene publicado un oficio de 2018 que lo dice. La Ley 21.398 lo amplió a seis meses desde el 24 de marzo de 2022, pero varios blogs siguen repitiendo el plazo viejo.',
          'Pasados los seis meses, ya no puedes rebajar por esta vía el IVA de esa devolución. Antes de hacer la nota, conversa el caso con tu contador.',
        ],
      },
      {
        titulo: 'Una boleta del mes pasado, con error o pagada con tarjeta.',
        parrafos: [
          'Puedes anular una boleta de un mes anterior. Revisa la fecha de la nota: la guía del SII advierte que si la emites en un período que ya declaraste, tienes que rectificar el Formulario 29 de ese mes.',
          'Los seis meses de la ley son para devoluciones. Si la boleta salió con un error, por ejemplo con otro monto, anúlala apenas lo notes y emite la correcta.',
          'Si solo diste el voucher de la tarjeta, no hay un folio de boleta que anular. El SII dice que si tus vouchers no calzan con tus ventas, corriges el Registro de Compras y Ventas. La devolución a la tarjeta la ves con tu proveedor de la máquina, y el caso, con tu contador.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿Se puede borrar una boleta electrónica?',
        respuesta: 'No. Una vez emitida queda en el SII. Se anula con una nota de crédito electrónica que hace referencia a su folio.',
      },
      {
        pregunta: '¿Cuál es el plazo para anular una boleta por una devolución?',
        respuesta:
          'Seis meses desde que entregaste el producto, para poder rebajar el IVA. Era de tres meses hasta el 24 de marzo de 2022, cuando empezó a regir el cambio de la Ley 21.398.',
      },
      {
        pregunta: '¿Necesito certificado digital para hacer la nota de crédito?',
        respuesta:
          'Si no eres facturador electrónico, no: la haces en el sitio del SII con tu clave. Si eres facturador electrónico, sí, para firmarla.',
      },
      {
        pregunta: '¿Puedo cambiar el monto de una boleta?',
        respuesta:
          'No. Si cobraste de más, anulas la boleta con una nota de crédito y emites una nueva con el monto correcto. Si cobraste de menos, emites otra boleta por la diferencia.',
      },
      {
        pregunta: '¿Y la plata del cliente?',
        respuesta:
          'La nota de crédito es el documento; la plata se la devuelves tú, en efectivo, por transferencia o a la tarjeta. Haz las dos cosas juntas, para que lo que dice el SII calce con tu caja.',
      },
    ],
    relacionadas: ['/boleta-y-factura-electronica', '/guias/voucher-o-boleta-electronica', '/guias/monto-minimo-boleta'],
    revisada: '24-11-2026',
    fuentes: [
      {
        texto: 'SII, pregunta frecuente 001.380.7812: cómo se anula una boleta electrónica (actualizada el 23-07-2026)',
        url: 'https://www.sii.cl/preguntas_frecuentes/bol_electr_vtas_serv/001_380_7812.htm',
      },
      {
        texto: 'SII, guía "Anular una boleta electrónica sin estar inscrito en la factura electrónica" (julio de 2025)',
        url: 'https://www.sii.cl/ayudas/boleta_electronica/anular_boleta_electronica_sin_estar_inscrito_en_facturacion_electronica.pdf',
      },
      {
        texto: 'SII, guía "Anular una boleta electrónica estando inscrito en factura electrónica SII" (junio de 2025)',
        url: 'https://www.sii.cl/ayudas/boleta_electronica/anular_una_boleta_electronica_estando_inscrito_en_facturacion_electronica.pdf',
      },
      {
        texto: 'Ley sobre Impuesto a las Ventas y Servicios (DL 825), artículos 21 N° 2 y 70, en la Biblioteca del Congreso',
        url: 'https://www.bcn.cl/leychile/navegar?idNorma=6369',
      },
      {
        texto: 'Circular SII N° 19 de 2022: el plazo de seis meses de la Ley 21.398',
        url: 'https://www.sii.cl/normativa_legislacion/circulares/2022/circu19.pdf',
      },
      {
        texto: 'SII, Oficio N° 2543 de 2018: el plazo antiguo de tres meses',
        url: 'https://www.sii.cl/normativa_legislacion/jurisprudencia_administrativa/ley_impuesto_ventas/2018/ja2543.htm',
      },
      {
        texto: 'SII, portal Boleta electrónica y comprobante de pago electrónico (voucher)',
        url: 'https://www.sii.cl/destacados/boleta_electronica_voucher/index.html',
      },
    ],
    conHigestio: {
      titulo: 'Anular con nota de crédito, desde Mis ventas.',
      texto:
        'En HiGestio eliges la boleta en Mis ventas y tocas Anular con nota de crédito. Puedes devolver la venta completa o solo una parte, eliges cómo devuelves la plata, y la nota se va al SII igual que la boleta. Y si el SII no aceptó una boleta, la corriges y la reenvías desde ahí mismo.',
    },
  },
  {
    ruta: '/guias/monto-minimo-boleta',
    h1: '¿Cuál es el monto mínimo de la boleta en Chile? Desde $1',
    bajada:
      'En Chile no hay un mínimo que te libere: desde el 1 de julio de 2023 se da boleta por cada venta desde $1, con o sin IVA. El mínimo de $180 quedó derogado, y la boleta va incluso cuando un descuento deja la venta en $0.',
    accion: { texto: 'Prueba gratis', a: enlaceAlRegistro() },
    secciones: [
      {
        titulo: 'Qué dice la norma hoy.',
        parrafos: [
          'La Resolución Exenta SII N° 60, del 17 de mayo de 2023, fijó el monto mínimo de la boleta en $1 (un peso). Rige desde el 1 de julio de 2023, y esto es lo que dice:',
        ],
        lista: [
          'Obliga a dar boleta por cada operación, afecta o exenta de IVA.',
          'Cuenta como boleta también lo que opera como sustituto, como el voucher de la máquina de tarjetas.',
          'Derogó la Resolución 3943 de 1992, que fijaba el mínimo en $180.',
          'El monto lo fija el SII porque el Código Tributario se lo encarga: su artículo 88 dice que la Dirección del SII determina el monto mínimo de las boletas. Al 24-11-2026 no hay una resolución posterior que lo cambie.',
        ],
      },
      {
        titulo: 'Por qué todavía escuchas que bajo $180 no se da boleta.',
        parrafos: [
          'Porque fue la regla durante más de treinta años. El SII la derogó en 2023 y explicó por qué: con la boleta electrónica obligatoria, cada venta le llega en línea y le permite armarte una propuesta de Formulario 29 más completa.',
          'Si buscas en Google, también aparecen páginas de Perú. Allá no es obligatorio dar boleta por ventas menores a S/ 5, salvo que el comprador la exija, y al final del día se emite una boleta por el total de esas ventas chicas. En Chile eso no existe: la boleta va por cada venta.',
        ],
      },
      {
        titulo: 'Si un descuento deja la venta en $0.',
        parrafos: [
          'También va boleta. La misma resolución dice que si la venta queda en $0 por un descuento u otra condición de venta, la boleta se emite informando el descuento. Si tu sistema no tiene un campo para el descuento, va en el detalle de los productos.',
          'Por ejemplo, si una promoción deja un pan en $0, la boleta lleva el pan, su precio y el descuento que lo deja en cero.',
        ],
      },
      {
        titulo: 'Ventas chicas: lo que sí y lo que no.',
        parrafos: ['Lo que más se pregunta en el almacén, con lo que dice la norma.'],
        lista: [
          'No puedes juntar las ventas chicas del día en una sola boleta. Una boleta diaria o mensual solo existe si el SII se la autoriza a una empresa puntual con una resolución propia, como hizo en 2026 con las boleterías de Metro (Res. Ex. SII N° 111). Si no tienes una resolución así, la boleta va por cada venta.',
          'No puedes partir una venta para que se vea chica. Fraccionar ventas para no dar boleta es una infracción del artículo 97 N° 10 del Código Tributario.',
          'Lo exento también lleva boleta: la boleta exenta.',
          'Sí puedes entregarla sin papel: impresa o virtual, por correo, mensaje, foto o código QR (Res. Ex. SII N° 53 de 2025).',
        ],
      },
      {
        titulo: 'La multa no es chica aunque la venta lo sea.',
        parrafos: [
          'No dar boleta se multa con el 50% al 500% del monto de la venta, con un mínimo de 2 UTM, y además con clausura del local de hasta 20 días (artículo 97 N° 10 del Código Tributario). Con la UTM de noviembre de 2026, que es de $72.440, ese mínimo son $144.880, aunque la venta haya sido de $500.',
          'El cliente que no exige la boleta ni se la lleva también puede ser multado (artículo 97 N° 19). Que él no la quiera no te libra de emitirla.',
        ],
        tabla: {
          encabezados: ['Quién', 'Qué hizo', 'Multa'],
          filas: [
            ['El negocio', 'No dio boleta, o partió una venta para no darla', '50% a 500% de la venta, mínimo 2 UTM ($144.880 en noviembre de 2026), y clausura de hasta 20 días'],
            ['El cliente', 'No exigió la boleta ni se la llevó', 'Hasta 1 UTM ($72.440 en noviembre de 2026)'],
          ],
        },
      },
      {
        titulo: 'Por qué esto pesa en el almacén y la panadería.',
        parrafos: [
          'Un almacén o una panadería venden todo el día cosas chicas: un pan, un chicle, una bebida. Con boleta desde $1, cada una de esas ventas lleva la suya. Eso solo es llevadero si la boleta sale en el mismo gesto de cobrar, sin escribir nada aparte.',
        ],
      },
    ],
    preguntas: [
      {
        pregunta: '¿Desde qué monto se da boleta en Chile?',
        respuesta:
          'Desde $1, por cada venta, afecta o exenta. Rige desde el 1 de julio de 2023, por la Resolución Exenta SII N° 60 de ese año.',
      },
      {
        pregunta: '¿Todavía existe el mínimo de $180?',
        respuesta: 'No. La Resolución 3943 de 1992, que lo fijaba, quedó derogada el 1 de julio de 2023.',
      },
      {
        pregunta: '¿Puedo hacer una sola boleta al final del día con las ventas chicas?',
        respuesta:
          'No. Eso es una regla de Perú. En Chile va una boleta por cada venta, salvo que el SII le autorice otra cosa a una empresa con una resolución propia.',
      },
      {
        pregunta: '¿Si el cliente no quiere la boleta, igual la hago?',
        respuesta:
          'Sí. La emites y se la ofreces, impresa o virtual. El cliente que no la exige ni se la lleva arriesga una multa de hasta 1 UTM, pero eso no te libra a ti de emitirla.',
      },
      {
        pregunta: '¿Va boleta si un descuento deja la venta en $0?',
        respuesta: 'Sí. Se emite igual, informando el descuento aplicado.',
      },
    ],
    relacionadas: ['/punto-de-venta', '/guias/voucher-o-boleta-electronica', '/guias/anular-boleta-electronica'],
    revisada: '24-11-2026',
    fuentes: [
      {
        texto: 'Res. Ex. SII N° 60 de 2023: monto mínimo de $1 y boleta en $0 con descuento',
        url: 'https://www.sii.cl/normativa_legislacion/resoluciones/2023/reso60.pdf',
      },
      {
        texto: 'Código Tributario, artículos 88, 97 N° 10 y 97 N° 19, en la Biblioteca del Congreso (versión del 17-10-2026)',
        url: 'https://www.bcn.cl/leychile/navegar?idNorma=6374',
      },
      {
        texto: 'Circular SII N° 33 de 2025: el artículo 97 N° 10 tras la Ley 21.713',
        url: 'https://www.sii.cl/normativa_legislacion/circulares/2025/circu33.pdf',
      },
      {
        texto: 'Res. Ex. SII N° 53 de 2025: entrega impresa o virtual de la boleta',
        url: 'https://www.sii.cl/normativa_legislacion/resoluciones/2025/reso53.pdf',
      },
      {
        texto: 'Res. Ex. SII N° 111 de 2026: boleta diaria autorizada a Metro-Pago',
        url: 'https://www.sii.cl/normativa_legislacion/resoluciones/2026/reso111.pdf',
      },
      {
        texto: 'SII, valor de la UTM en 2026',
        url: 'https://www.sii.cl/valores_y_fechas/utm/utm2026.htm',
      },
      {
        texto: 'SUNAT (Perú), boletas por ventas menores a S/ 5, solo para comparar',
        url: 'https://orientacion.sunat.gob.pe/node/1624',
      },
    ],
    conHigestio: {
      titulo: 'La boleta sale en el mismo cobro.',
      texto:
        'En HiGestio pasas el producto con el lector, cobras y la boleta electrónica se va al SII en el mismo gesto, también la de un pan. Se imprime en la térmica de 80 mm y queda en Mis ventas, donde la puedes descargar en PDF.',
    },
  },
]
