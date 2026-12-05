import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { EmisionDelNegocioPort } from '../../domain/ports/emision-del-negocio.port';
import { FoliosDeLaCajaRepository } from '../../domain/repositories/folios-de-la-caja.repository';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import {
  DemasiadosFoliosSinUsarException,
  PedidoDeFoliosDeLaCajaInvalidoException,
  SinFoliosParaLaCajaException,
} from '../../fiscal.exceptions';

/**
 * Lo más que se aparta de una vez. Lo apartado y no usado no vuelve al lote
 * (ver el spec del módulo), así que el tope es corto: alcanza para un día
 * largo sin internet en un local chico, y el error de dedo no se lleva el
 * lote entero.
 */
export const MAXIMO_FOLIOS_DE_LA_CAJA_POR_PEDIDO = 200;

/**
 * LO MÁS QUE PUEDE QUEDAR APARTADO SIN USAR (hallazgo F1.4 del ciclo fiscal
 * del 01-12). Apartar lo pide la sesión del cajero, la caja es el id que él
 * mande, y lo apartado no vuelve al lote: sin tope, veinticinco pedidos se
 * llevaban el lote entero y el mostrador se quedaba sin folios.
 *
 * Por caja, el doble de lo que pide la caja de verdad (30 cuando le quedan
 * menos de 10): alcanza aunque tenga ventas por subir. Por negocio, cinco
 * cajas así. De un tipo de boleta y en el ambiente activo; lo de un lote
 * vencido no cuenta.
 */
export const TOPE_FOLIOS_SIN_USAR_POR_CAJA = 60;
export const TOPE_FOLIOS_SIN_USAR_POR_NEGOCIO = 300;

/** La caja solo imprime boletas sin internet: la factura necesita al SII para el receptor. */
const TIPOS_DE_LA_CAJA: readonly number[] = [TipoDte.BOLETA.codigo, TipoDte.BOLETA_EXENTA.codigo];

export interface ApartarFoliosParaLaCajaInput {
  dispositivoId: string;
  /** El local donde está la caja: queda anotado, para saber de dónde son los folios. */
  sucursalId: string;
  /** 39 (boleta) si no viene; 41 para la boleta exenta. */
  tipoDte?: number;
  cantidad: number;
  claveIdempotencia?: string | null;
  hoy: Date;
}

export interface ApartarFoliosParaLaCajaOutput {
  reservaId: string;
  tipoDte: number;
  desde: number;
  hasta: number;
  cantidad: number;
  cafId: string;
  /** Día chileno (AAAA-MM-DD) desde el que estos folios ya no sirven. */
  venceEl: string;
  /** `true` si fue un reintento con una clave que ya había apartado su bloque. */
  yaExistia: boolean;
}

/**
 * LA CAJA INSTALADA SE APARTA FOLIOS (30-10-2026), para imprimir boletas con
 * folio aunque se quede sin internet.
 *
 * Desde 2026 el timbre en el papel es opcional (Res. Ex. 207): lo que la
 * boleta impresa tiene que llevar es el folio, el nombre del documento y
 * "Verifique en www.sii.cl". Por eso la caja no necesita el archivo de folios
 * ni el certificado: solo números que nadie más vaya a usar. El documento se
 * arma, se timbra, se firma y se manda cuando la venta sube, como siempre,
 * con el folio que la caja ya imprimió.
 *
 * Se piden con la emisión encendida: si el negocio no emite, la venta nunca
 * va a tener documento y el folio impreso no le serviría a nadie.
 */
export class ApartarFoliosParaLaCajaUseCase {
  constructor(
    private readonly folios: FoliosDeLaCajaRepository,
    private readonly emision: EmisionDelNegocioPort,
    /** Para apartar solo de los lotes de su RUT. Opcional: sin él, no se filtra. */
    private readonly emisor?: DatosEmisorPort,
  ) {}

  async execute(input: ApartarFoliosParaLaCajaInput): Promise<ApartarFoliosParaLaCajaOutput> {
    const codigo = input.tipoDte ?? TipoDte.BOLETA.codigo;
    if (!TIPOS_DE_LA_CAJA.includes(codigo)) {
      throw new PedidoDeFoliosDeLaCajaInvalidoException(
        'La caja solo aparta folios de boleta (39) o de boleta exenta (41).',
      );
    }
    if (
      !Number.isInteger(input.cantidad) ||
      input.cantidad < 1 ||
      input.cantidad > MAXIMO_FOLIOS_DE_LA_CAJA_POR_PEDIDO
    ) {
      throw new PedidoDeFoliosDeLaCajaInvalidoException(
        `La caja aparta entre 1 y ${MAXIMO_FOLIOS_DE_LA_CAJA_POR_PEDIDO} folios por vez.`,
      );
    }
    if (!(await this.emision.estaEncendida())) {
      throw new PedidoDeFoliosDeLaCajaInvalidoException(
        'Tu negocio no tiene encendida la boleta electrónica, así que la caja no tiene folios que apartar. ' +
          'Enciéndela en Configuración y vuelve a intentarlo.',
      );
    }
    const tipoDte = TipoDte.desdeCodigo(codigo);
    const clave = input.claveIdempotencia?.trim() || null;

    const resultado = await this.folios.apartar({
      dispositivoId: input.dispositivoId,
      sucursalId: input.sucursalId,
      tipoDte,
      rutEmisor: await this.rutDelEmisor(),
      cantidad: input.cantidad,
      claveIdempotencia: clave,
      hoy: input.hoy,
      topes: {
        porCaja: TOPE_FOLIOS_SIN_USAR_POR_CAJA,
        porNegocio: TOPE_FOLIOS_SIN_USAR_POR_NEGOCIO,
      },
    });
    if (resultado === null) {
      throw new SinFoliosParaLaCajaException(codigo);
    }
    if ('tope' in resultado) {
      throw new DemasiadosFoliosSinUsarException(resultado.tope, resultado.sinUsar, codigo);
    }
    const { reserva, yaExistia } = resultado;
    if (reserva.tipoDte !== codigo) {
      throw new PedidoDeFoliosDeLaCajaInvalidoException(
        'Esa clave ya se usó para apartar folios de otro tipo de boleta. Cada pedido de la caja lleva su propia clave.',
      );
    }
    return {
      reservaId: reserva.reservaId,
      tipoDte: reserva.tipoDte,
      desde: reserva.desde,
      hasta: reserva.hasta,
      cantidad: reserva.hasta - reserva.desde + 1,
      cafId: reserva.cafId,
      venceEl: reserva.venceEl,
      yaExistia,
    };
  }

  /**
   * El RUT con el que van a salir las boletas de la caja. Si el negocio
   * todavía no tiene emisor, se aparta como antes, sin mirar el RUT: al
   * timbrar, F2.5 frena el documento de un lote ajeno.
   */
  private async rutDelEmisor(): Promise<string | null> {
    if (this.emisor === undefined) return null;
    try {
      return (await this.emisor.obtenerEmisor()).rut;
    } catch {
      return null;
    }
  }
}
