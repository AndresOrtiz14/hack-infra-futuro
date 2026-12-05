import { BadRequestException, ValidationError } from '@nestjs/common';

/**
 * LOS ERRORES DE VALIDACIÓN, EN ESPAÑOL Y CON EL NOMBRE HUMANO DEL CAMPO.
 *
 * class-validator habla inglés ("precio must be an integer number") y nombra
 * las propiedades tal como están en el código. Ese texto llegaba tal cual a la
 * pantalla del comerciante: escribía "1.500" como precio y le contestaban en
 * inglés. Hay más de 600 validaciones en los DTO y solo un puñado tiene su
 * `message`; traducir una por una es imposible de mantener. Acá se traducen
 * TODAS de una, por el nombre del constraint, y el campo se nombra como lo
 * llama la persona ("el precio", "el RUT", "la cantidad").
 *
 * Reglas:
 *  - Si el DTO trae su propio `message` en español, se respeta.
 *  - Los constraints conocidos se traducen; uno desconocido cae en una frase
 *    genérica que igual nombra el campo, nunca en inglés.
 *  - Los errores anidados (líneas de una venta, pagos, ítems) se recorren y se
 *    dice en qué renglón ("Renglón 2: la cantidad tiene que ser mayor que 0").
 */

/** Cómo se llama cada campo cuando se le habla a una persona. */
const NOMBRES: Record<string, string> = {
  nombre: 'el nombre',
  cantidad: 'la cantidad',
  precio: 'el precio',
  precioUnitario: 'el precio',
  precioUnitarioBruto: 'el precio',
  costo: 'el costo',
  monto: 'el monto',
  montoPesos: 'el monto',
  montoAbonado: 'el monto abonado',
  montoConciliado: 'el monto conciliado',
  productoId: 'el producto',
  clienteId: 'el cliente',
  proveedorId: 'el proveedor',
  cuentaId: 'la cuenta',
  cuentaDestinoId: 'la cuenta de destino',
  categoriaId: 'la categoría',
  ventaId: 'la venta',
  comprobanteId: 'el comprobante',
  documentoId: 'el documento',
  usuarioId: 'el usuario',
  medioPago: 'la forma de pago',
  medio: 'la forma de pago',
  formaPago: 'la forma de pago',
  formaDevolucion: 'la forma de devolución',
  fecha: 'la fecha',
  fechaEntrega: 'la fecha de entrega',
  fechaRetiro: 'la fecha de retiro',
  fechaResolucion: 'la fecha de resolución',
  desde: 'la fecha desde',
  hasta: 'la fecha hasta',
  rut: 'el RUT',
  rutContribuyente: 'el RUT',
  email: 'el correo',
  telefono: 'el teléfono',
  telefonoContacto: 'el teléfono de contacto',
  direccion: 'la dirección',
  direccionEntrega: 'la dirección de entrega',
  direccionOrigen: 'la dirección de origen',
  comuna: 'la comuna',
  comunaOrigen: 'la comuna de origen',
  ciudad: 'la ciudad',
  razonSocial: 'la razón social',
  giro: 'el giro',
  nombreFantasia: 'el nombre de fantasía',
  actividadEconomica: 'la actividad económica',
  numeroResolucion: 'el número de resolución',
  numeroDocumento: 'el número del documento',
  descripcion: 'la descripción',
  detalle: 'el detalle',
  notas: 'las notas',
  nota: 'la nota',
  motivo: 'el motivo',
  concepto: 'el concepto',
  codigo: 'el código',
  ean: 'el código de barras',
  codigoSii: 'el código del SII',
  tasaIva: 'el IVA',
  unidad: 'la unidad',
  unidadMedida: 'la unidad de medida',
  unidades: 'las unidades',
  unidadesPorBulto: 'las unidades por bulto',
  presentacion: 'la presentación',
  presentaciones: 'las presentaciones',
  presentacionId: 'la presentación',
  paraVender: 'si sirve para vender',
  paraComprar: 'si sirve para comprar',
  sku: 'el SKU',
  productoBaseId: 'el producto',
  stockMinimo: 'el mínimo de stock',
  minimo: 'el mínimo',
  maximo: 'el máximo',
  minimoDeVenta: 'el mínimo de venta',
  username: 'el nombre de usuario',
  password: 'la clave',
  passwordActual: 'la clave actual',
  passwordNueva: 'la clave nueva',
  clave: 'la clave',
  claveDeRetiro: 'la clave de retiro',
  claveDeLevantada: 'la clave',
  subdominio: 'la dirección del negocio',
  empresa: 'el negocio',
  rubro: 'el rubro',
  plan: 'el plan',
  items: 'los productos',
  lineas: 'los renglones',
  linea: 'el renglón',
  pagos: 'los pagos',
  precios: 'los precios',
  escalones: 'los escalones de precio',
  packs: 'los packs',
  modificadores: 'las opciones',
  opciones: 'las opciones',
  insumos: 'los insumos',
  insumoId: 'el insumo',
  imputaciones: 'las imputaciones',
  operaciones: 'las operaciones',
  devoluciones: 'las devoluciones',
  destinos: 'los destinos',
  destinoId: 'el destino',
  pedidoIds: 'los pedidos',
  lineaIds: 'los renglones',
  repartidorId: 'el repartidor',
  sucursalId: 'el local',
  terminalId: 'el terminal',
  sector: 'el sector',
  capacidad: 'la capacidad',
  orden: 'el orden',
  prefijo: 'el prefijo',
  tipo: 'el tipo',
  tipoDocumento: 'el tipo de documento',
  tipoDte: 'el tipo de documento',
  tipoContribuyente: 'el tipo de contribuyente',
  tipoComision: 'el tipo de comisión',
  comision: 'la comisión',
  comisionPorcentaje: 'el porcentaje de comisión',
  porcentaje: 'el porcentaje',
  descuento: 'el descuento',
  senia: 'el abono',
  saldoInicial: 'el saldo inicial',
  saldoPendiente: 'el saldo pendiente',
  fondoFijo: 'el fondo fijo',
  tope: 'el tope',
  topeDeEfectivo: 'el tope de efectivo',
  billetaje: 'el conteo de billetes',
  declarados: 'los montos declarados',
  contado: 'lo contado',
  cobrado: 'lo cobrado',
  recibido: 'lo recibido',
  recibidos: 'lo recibido',
  devueltos: 'lo devuelto',
  descartado: 'lo descartado',
  cantidadNueva: 'la cantidad nueva',
  cantidadInicial: 'la cantidad inicial',
  delta: 'la diferencia',
  valor: 'el valor',
  titulo: 'el título',
  mensaje: 'el mensaje',
  mensajePie: 'el mensaje del pie',
  logo: 'el logo',
  xml: 'el archivo',
  serie: 'el número de serie',
  serial: 'el número de serie',
  venceEl: 'la fecha de vencimiento',
  horaDeCierre: 'la hora de cierre',
  estacion: 'la estación',
  comensal: 'el comensal',
  ubicacion: 'la ubicación',
  codigoIla: 'el impuesto a las bebidas',
  correccionesIla: 'el impuesto a las bebidas corregido',
  guardarIla: 'guardar el impuesto a las bebidas',
  marca: 'la marca',
  contacto: 'el contacto',
  proveedor: 'el proveedor',
  referencia: 'la referencia',
  referenciaId: 'la referencia',
  token: 'el enlace',
  refreshToken: 'la sesión',
  idToken: 'la cuenta de Google',
  googleIdToken: 'la cuenta de Google',
  apiKey: 'la clave de la API',
  credencial: 'la credencial',
  hostname: 'el dominio',
  formato: 'el formato',
  limite: 'el límite',
  offset: 'el desplazamiento',
  usosMaximos: 'los usos máximos',
  modulos: 'los módulos',
  admin: 'el administrador',
  estado: 'el estado',
  accion: 'la acción',
  entidad: 'la entidad',
  objetoId: 'el elemento',
  origenId: 'el origen',
  remitoOrigenId: 'la guía de origen',
  destinatarioId: 'el destinatario',
  equivalencia: 'la equivalencia',
  circuito: 'el circuito',
  tanda: 'la tanda',
  filas: 'las filas',
  item: 'el ítem',
  id: 'el identificador',
  usoMaximo: 'el uso máximo',
};

/** Nombre humano de una propiedad. Sin diccionario, se convierte "stockMinimo" en "stock minimo". */
export function nombreHumano(propiedad: string): string {
  const conocido = NOMBRES[propiedad];
  if (conocido) return conocido;
  const separado = propiedad
    .replace(/Id$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return `"${separado}"`;
}

/** Los constraints de class-validator, dichos en español y con el campo adentro. */
function traducir(constraint: string, campo: string, textoOriginal: string): string {
  const C = campo.charAt(0).toUpperCase() + campo.slice(1);
  const numero = (re: RegExp) => textoOriginal.match(re)?.[1];
  switch (constraint) {
    case 'isString':
      return `${C} tiene que ser texto`;
    case 'isNotEmpty':
    case 'isDefined':
      return `Falta ${campo}`;
    case 'isInt':
      return `${C} tiene que ser un número entero, sin punto ni coma`;
    case 'isNumber':
      return `${C} tiene que ser un número`;
    case 'isPositive':
      return `${C} tiene que ser mayor que 0`;
    case 'min': {
      const n = numero(/must not be less than (-?[\d.]+)/);
      return n !== undefined ? `${C} tiene que ser ${n} o más` : `${C} es demasiado chico`;
    }
    case 'max': {
      const n = numero(/must not be greater than (-?[\d.]+)/);
      return n !== undefined ? `${C} tiene que ser ${n} o menos` : `${C} es demasiado grande`;
    }
    case 'minLength': {
      const n = numero(/longer than or equal to (\d+)/);
      if (n === '1') return `Falta ${campo}`;
      return n !== undefined ? `${C} necesita al menos ${n} caracteres` : `${C} es demasiado corto`;
    }
    case 'maxLength': {
      const n = numero(/shorter than or equal to (\d+)/);
      return n !== undefined ? `${C} no puede tener más de ${n} caracteres` : `${C} es demasiado largo`;
    }
    case 'length':
      return `${C} no tiene el largo esperado`;
    case 'isEmail':
      return `Revisa ${campo}: no parece un correo válido`;
    case 'isUuid':
      return `${C} no es un identificador válido`;
    case 'isBoolean':
      return `${C} tiene que ser sí o no`;
    case 'isDate':
    case 'isDateString':
    case 'isIso8601':
      return `Revisa ${campo}: no es una fecha válida`;
    case 'isIn':
    case 'isEnum':
      return `${C} tiene un valor que no está entre los permitidos`;
    case 'isArray':
    case 'arrayNotEmpty':
    case 'arrayMinSize':
      return `Falta agregar al menos un elemento en ${campo}`;
    case 'arrayMaxSize':
      return `Hay demasiados elementos en ${campo}`;
    case 'isObject':
    case 'nestedValidation':
      return `${C} está incompleto`;
    case 'matches':
      return `Revisa ${campo}: no tiene el formato esperado`;
    case 'whitelistValidation':
      return `${C} no se puede enviar en este pedido`;
    default:
      return `Revisa ${campo}`;
  }
}

/** Frases del DTO escritas por nosotros (ya en español) se dejan pasar tal cual. */
function esNuestra(texto: string): boolean {
  return !/\b(must|should|cannot|contain|be a|be an|property)\b/.test(texto);
}

function recorrer(errores: ValidationError[], prefijo: string, salida: string[]): void {
  for (const e of errores) {
    // Un índice numérico es un renglón de una lista: "Renglón 2:".
    const esIndice = /^\d+$/.test(e.property);
    const etiqueta = esIndice ? `Renglón ${Number(e.property) + 1}: ` : prefijo;
    if (e.constraints) {
      const campo = esIndice ? 'el renglón' : nombreHumano(e.property);
      for (const [constraint, texto] of Object.entries(e.constraints)) {
        const frase = esNuestra(texto) ? texto : traducir(constraint, campo, texto);
        // Después de "Renglón 2: " la frase sigue en minúscula, como una oración.
        salida.push(etiqueta ? etiqueta + frase.charAt(0).toLowerCase() + frase.slice(1) : frase);
      }
    }
    if (e.children && e.children.length > 0) {
      recorrer(e.children, esIndice ? etiqueta : prefijo, salida);
    }
  }
}

/** Convierte los errores de class-validator en un 400 con mensajes en español. */
export function excepcionDeValidacionEnEspanol(errores: ValidationError[]): BadRequestException {
  const mensajes: string[] = [];
  recorrer(errores, '', mensajes);
  // Sin repetidos y sin desbordar: si un formulario viene todo mal, con los
  // primeros cinco alcanza para saber por dónde empezar.
  const unicos = [...new Set(mensajes)].slice(0, 5);
  return new BadRequestException({
    statusCode: 400,
    code: 'DATOS_INVALIDOS',
    message: unicos.length === 1 ? unicos[0] : unicos,
  });
}
