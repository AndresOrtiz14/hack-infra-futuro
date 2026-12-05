import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ComprobanteAnulado, FormaDevolucionAnulacion } from '../events/comprobante-anulado.event';
import { ComprobanteEmitido } from '../events/comprobante-emitido.event';
import { ComprobanteReenviado } from '../events/comprobante-reenviado.event';
import { ComprobanteConElTotalDeLaCaja } from '../events/comprobante-con-el-total-de-la-caja.event';
import { DocumentoVenta, DocumentoVentaProps } from './documento-venta';
import { EstadoComprobante } from '../value-objects/estado-comprobante.vo';
import { TipoDocumentoVenta } from '../value-objects/tipo-documento-venta.vo';
import { ReceptorFiscal } from '../value-objects/receptor-fiscal.vo';
import { FormaPago } from '../value-objects/forma-pago.vo';
import { construirSnapshotFiscal } from '../snapshot-fiscal';
import { LineaVenta } from './linea-venta.entity';
import {
  NumeroDocumentoInvalidoException,
  ComprobanteNoAnulableException,
  ComprobanteNoClonableException,
  ReceptorInvalidoParaFacturaException,
  BoletaAltoMontoRequiereReceptorException,
  ComprobanteNoReenviableException,
  ReenviosSinCambiosAgotadosException,
} from '../../ventas.exceptions';

/**
 * Umbral CLP desde el cual una boleta electrónica exige identificar al
 * receptor real: la Resolución Ex. SII N°44/2025 obliga, desde 2025, a
 * mandar RznSocRecep (y medio de pago) en boletas sobre 135 UF — no basta el
 * consumidor final genérico. La UF cambia día a día (hoy ronda los $38.000),
 * así que en vez de convertir 135 UF en cada emisión, el umbral se fija en
 * CLP y se puede ajustar por env var (`UMBRAL_BOLETA_NOMINATIVA_CLP`, ver
 * `EmitirComprobanteUseCase`); este valor es solo el default cuando esa var
 * no está seteada (~135 UF al momento de escribir esto).
 */
export const UMBRAL_BOLETA_NOMINATIVA_CLP_POR_DEFECTO = 5_100_000;

/**
 * Cuántas veces se puede volver a mandar al SII una venta rechazada SIN
 * corregir nada (decisión del 18-10). Cada envío gasta un folio, y mandar lo
 * mismo suele volver con el mismo rechazo.
 */
export const MAXIMO_REENVIOS_SIN_CAMBIOS = 2;

export interface ComprobanteVentaProps extends DocumentoVentaProps {
  tipoDocumento: TipoDocumentoVenta;
  clienteId: UniqueEntityId;
  receptor: ReceptorFiscal | null;
  formaPago: FormaPago;
  /**
   * La guía de despacho que esta venta factura, si viene de una.
   *
   * NO es solo trazabilidad: la mercadería SALIÓ al emitirse la guía, así que
   * el stock ya se descontó. Sin este dato, facturar la guía rehaciendo la
   * venta a mano descontaba el stock por segunda vez y el sistema decía que
   * había la mitad de lo que había.
   */
  remitoOrigenId: UniqueEntityId | null;
  /**
   * Cuántas veces se volvió a mandar al SII sin corregir nada. Opcional: las
   * ventas de antes y las que arman los tests a mano parten en 0.
   */
  reenviosSinCambios?: number;
}

export interface CrearComprobante {
  tipoDocumento: TipoDocumentoVenta;
  clienteId: UniqueEntityId;
  fecha: Date;
  lineas?: LineaVenta[];
  formaPago?: FormaPago;
  /** La guía que se está facturando, si la venta viene de una. */
  remitoOrigenId?: UniqueEntityId | null;
}

export class ComprobanteVenta extends DocumentoVenta<ComprobanteVentaProps> {
  private constructor(props: ComprobanteVentaProps, id?: UniqueEntityId) {
    super(props, id);
  }

  //crea en modo BORRADOR
  static crear(datos: CrearComprobante): ComprobanteVenta { 
    return new ComprobanteVenta({
      tipoDocumento: datos.tipoDocumento,
      clienteId: datos.clienteId,
      fecha: datos.fecha,
      lineas: [...(datos.lineas ?? [])],
      estado: EstadoComprobante.BORRADOR,
      correlativo: null,
      folio: null,
      receptor: null,
      formaPago: datos.formaPago ?? FormaPago.credito(),
      remitoOrigenId: datos.remitoOrigenId ?? null,
      reenviosSinCambios: 0,
    });
  }

  static desdePersistencia(props: ComprobanteVentaProps, id: UniqueEntityId): ComprobanteVenta {
    return new ComprobanteVenta({ ...props, lineas: [...props.lineas] }, id);
  }

  get tipoDocumento(): TipoDocumentoVenta {
    return this.props.tipoDocumento;
  }

  get clienteId(): UniqueEntityId {
    return this.props.clienteId;
  }

  /** La guía que esta venta factura, o null si la venta nació sola. */
  get remitoOrigenId(): UniqueEntityId | null {
    return this.props.remitoOrigenId;
  }

  get receptor(): ReceptorFiscal | null {
    return this.props.receptor;
  }

  get formaPago(): FormaPago {
    return this.props.formaPago;
  }

  /** Cuántas veces se volvió a mandar al SII sin corregir nada. */
  get reenviosSinCambios(): number {
    return this.props.reenviosSinCambios ?? 0;
  }

  /**
   * LA VENTA QUE LA CAJA YA COBRÓ QUEDA CON LO QUE COBRÓ (28-11-2026). Cambia
   * los renglones del borrador por los que dan ese total y la deja marcada
   * para que el dueño la revise. Solo en borrador: lo emitido no se toca.
   */
  cobrarConElTotalDeLaCaja(lineas: LineaVenta[], totalDelServidor: number): void {
    this.asegurarBorrador();
    this.props.lineas = [...lineas];
    this.record(
      new ComprobanteConElTotalDeLaCaja(this.id.toString(), this.totales().total.pesos, totalDelServidor),
    );
  }

  emitir(
    correlativo: number,
    receptor: ReceptorFiscal,
    fechaEmision: Date = new Date(),
    umbralBoletaNominativaClp: number = UMBRAL_BOLETA_NOMINATIVA_CLP_POR_DEFECTO,
  ): void {
    this.asegurarBorrador();
    this.asegurarConLineas();
    if (!Number.isInteger(correlativo) || correlativo <= 0) {
      throw new NumeroDocumentoInvalidoException(correlativo);
    }
    this.asegurarReceptorValido(receptor, umbralBoletaNominativaClp);
    if (this.props.tipoDocumento.esFactura()) {
      this.asegurarQueCabeEnElSii('factura');
    }
    this.props.estado = EstadoComprobante.EMITIDA;
    this.props.correlativo = correlativo;
    this.props.receptor = receptor;
    this.props.fecha = fechaEmision;
    this.record(
      new ComprobanteEmitido(
        this.id.toString(),
        this.props.clienteId.toString(),
        this.props.tipoDocumento.codigo,
        correlativo,
        construirSnapshotFiscal({ 
          fecha: this.props.fecha, 
          receptor, 
          lineas: this.props.lineas,
          formaPago: this.props.formaPago
        }),
        this.props.remitoOrigenId?.toString() ?? null,
      ),
    );
  }

  /**
   * Las reglas del receptor al emitir, las mismas al volver a mandar: un
   * cliente corregido tiene que servir igual que uno puesto la primera vez.
   */
  private asegurarReceptorValido(receptor: ReceptorFiscal, umbralBoletaNominativaClp: number): void {
    if (this.props.tipoDocumento.esFactura() && !receptor.sirveParaFactura()) {
      throw new ReceptorInvalidoParaFacturaException(this.id.toString(), receptor.faltaParaFactura());
    }
    // RN Resolución Ex. SII N°44/2025: una boleta que supera el umbral no
    // puede quedar a nombre del consumidor final genérico ni sin razón
    // social — exige identificar al receptor real. No aplica a factura (ya
    // exige receptor real arriba) ni a ticket (no es DTE, fiscal lo ignora).
    if (this.props.tipoDocumento.esBoleta()) {
      const total = this.totales().total.pesos;
      const receptorSinIdentificar = receptor.esConsumidorFinal() || !(receptor.razonSocial ?? '').trim();
      if (total > umbralBoletaNominativaClp && receptorSinIdentificar) {
        throw new BoletaAltoMontoRequiereReceptorException(this.id.toString(), total, umbralBoletaNominativaClp);
      }
    }
  }

  /**
   * VOLVER A MANDAR AL SII UNA VENTA QUE RECHAZÓ (punto 2, decisiones del 18-10).
   *
   * La venta ya ocurrió: se cobró, salió la mercadería. Lo que falló es el
   * documento, así que lo único que se puede corregir son los datos del
   * cliente. Con `receptorCorregido` en null (o igual al de antes) se manda lo
   * mismo, y eso se permite hasta `MAXIMO_REENVIOS_SIN_CAMBIOS` veces: cada
   * envío gasta un folio.
   *
   * Vuelve a `emitida`, que es "esperando la respuesta del SII": así el
   * veredicto del reenvío la congela o la rechaza de nuevo. Registra
   * `comprobante.reenviado` y NO `comprobante.emitido`, para que inventario y
   * tesorería no vuelvan a descontar ni a cobrar.
   *
   * Quien llama revisa primero con `revisarReenvio` (que no cambia nada),
   * manda el documento al SII, y recién si salió llama a esto y guarda.
   */
  reenviar(
    receptorCorregido: ReceptorFiscal | null,
    umbralBoletaNominativaClp: number = UMBRAL_BOLETA_NOMINATIVA_CLP_POR_DEFECTO,
  ): { conCambios: boolean } {
    const { conCambios, receptor } = this.revisarReenvio(receptorCorregido, umbralBoletaNominativaClp);

    this.props.estado = EstadoComprobante.EMITIDA;
    this.props.receptor = receptor;
    if (!conCambios) {
      this.props.reenviosSinCambios = this.reenviosSinCambios + 1;
    }
    this.record(
      new ComprobanteReenviado(
        this.id.toString(),
        this.props.clienteId.toString(),
        this.props.tipoDocumento.codigo,
        this.props.correlativo ?? 0,
        conCambios,
      ),
    );
    return { conCambios };
  }

  /**
   * SI SE PUEDE VOLVER A MANDAR, y con qué cliente, SIN CAMBIAR NADA: las
   * mismas reglas de `reenviar`. Existe para preguntar antes de gastar un
   * folio: si la respuesta es no, no se le pide nada al SII.
   */
  revisarReenvio(
    receptorCorregido: ReceptorFiscal | null,
    umbralBoletaNominativaClp: number = UMBRAL_BOLETA_NOMINATIVA_CLP_POR_DEFECTO,
  ): { conCambios: boolean; receptor: ReceptorFiscal } {
    if (!this.props.estado.esRechazada()) {
      throw new ComprobanteNoReenviableException(this.id.toString(), this.props.estado.codigo);
    }
    const anterior = this.props.receptor ?? ReceptorFiscal.consumidorFinal();
    const conCambios = receptorCorregido !== null && !mismoReceptor(receptorCorregido, anterior);
    if (!conCambios && this.reenviosSinCambios >= MAXIMO_REENVIOS_SIN_CAMBIOS) {
      throw new ReenviosSinCambiosAgotadosException(this.id.toString(), MAXIMO_REENVIOS_SIN_CAMBIOS);
    }
    const receptor = conCambios && receptorCorregido !== null ? receptorCorregido : anterior;
    this.asegurarReceptorValido(receptor, umbralBoletaNominativaClp);
    // La factura de antes con más de 60 renglones volvería a rechazarse con otro folio.
    if (this.props.tipoDocumento.esFactura()) {
      this.asegurarQueCabeEnElSii('factura');
    }
    return { conCambios, receptor };
  }

  /**
   * EL SII YA LA TIENE DE NUEVO: el documento volvió a salir con folio nuevo
   * por otro camino (el reemitir de fiscal). La venta deja de estar rechazada
   * y vuelve a esperar el veredicto; si no, la respuesta del SII al reenvío
   * llegaba a una venta que no esperaba nada y se perdía.
   *
   * Devuelve si cambió algo: la que ya está emitida (porque se reenvió desde
   * Mis ventas) no se toca. Sin eventos: no hay nada nuevo que contar.
   */
  volverAEsperarAlSii(): boolean {
    if (!this.props.estado.esRechazada()) {
      return false;
    }
    this.props.estado = EstadoComprobante.EMITIDA;
    return true;
  }

  clonar(): ComprobanteVenta {
    if (!this.props.estado.esRechazada()) {
      throw new ComprobanteNoClonableException(this.id.toString(), this.props.estado.codigo);
    }
    
    const lineasClonadas = this.props.lineas.map(l => 
      LineaVenta.crear({
        productoId: l.productoId ? UniqueEntityId.desde(l.productoId.toString()) : undefined,
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        unidadMedida: l.unidadMedida,
        precioUnitario: l.precioUnitario,
        // EL PRECIO QUE SE COBRÓ, CON SU REBAJA (01-12-2026). Sin el bruto, la
        // copia quedaba en modo neto: 3 a $1.990 (neto $1.672) daban $5.969 y
        // no $5.970, y se perdían el descuento, el redondeo y la unidad.
        precioUnitarioBruto: l.precioUnitarioBruto,
        descuento: l.descuento,
        redondeo: l.redondeo,
        // El clon conserva el costo del momento: es la misma mercadería vendida
        // el mismo día, y perderlo dejaría el margen de ese documento en blanco.
        costoUnitario: l.costoUnitario,
        tasaIva: l.tasaIva,
        garantiaEnvase: l.esGarantiaDeEnvase(),
      })
    );

    return ComprobanteVenta.crear({
      tipoDocumento: this.props.tipoDocumento,
      clienteId: UniqueEntityId.desde(this.props.clienteId.toString()),
      fecha: new Date(), 
      lineas: lineasClonadas,
      formaPago: this.props.formaPago
    });
  }

  /**
   * Anula un borrador (lo descarta) o una venta que el SII rechazó.
   *
   * La rechazada ya se cobró y su mercadería ya salió: `formaDevolucion` dice
   * cómo se le devuelve la plata (decisión del 18-10: se pregunta). Sin ella
   * se comporta como antes, que es lo que esperan los que descartan
   * borradores (el salón, el mostrador).
   */
  anular(formaDevolucion: FormaDevolucionAnulacion | null = null): void {
    if (!this.props.estado.esBorrador() && !this.props.estado.esRechazada()) {
      throw new ComprobanteNoAnulableException(this.id.toString(), this.props.estado.codigo);
    }
    const eraRechazada = this.props.estado.esRechazada();
    this.props.estado = EstadoComprobante.ANULADA;

    const num = this.props.correlativo ?? 0;
    this.record(
      new ComprobanteAnulado(
        this.id.toString(),
        this.props.clienteId.toString(),
        num,
        eraRechazada ? formaDevolucion : null,
        eraRechazada ? this.totales().total.pesos : 0,
      ),
    );
  }
}

/** El mismo cliente para el SII: se comparan los datos que van en el documento. */
function mismoReceptor(a: ReceptorFiscal, b: ReceptorFiscal): boolean {
  const limpio = (v: string | null) => (v ?? '').trim();
  return (
    a.rut.valor === b.rut.valor &&
    limpio(a.razonSocial) === limpio(b.razonSocial) &&
    limpio(a.giro) === limpio(b.giro) &&
    limpio(a.direccion) === limpio(b.direccion) &&
    limpio(a.comuna) === limpio(b.comuna) &&
    limpio(a.ciudad) === limpio(b.ciudad)
  );
}
