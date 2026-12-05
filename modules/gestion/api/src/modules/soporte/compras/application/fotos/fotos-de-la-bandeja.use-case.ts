import { randomBytes } from 'node:crypto';
import {
  FotoDeFacturaNoEncontradaException,
  FotoDeFacturaNoEstaListaException,
  FotoDeFacturaNoSeVuelveALeerException,
} from '../../compras.exceptions';
import { QUE_DECIR } from '../../domain/factura-de-la-foto/lectura-de-la-foto';
import { FotoDeFactura, FotosDeFacturasRepository } from '../../domain/repositories/fotos-de-facturas.repository';
import { FacturaLeida, LeerFacturaDelProveedorUseCase } from '../factura-compra/leer-factura-del-proveedor.use-case';
import { LectorDeFotosPort } from '../ports/lector-de-fotos.port';
import { LeerLaFotoUseCase } from './leer-la-foto.use-case';

export interface FotoEnLaBandeja extends FotoDeFactura {
  /** Qué hacer si no está lista, en palabras del comerciante. */
  queHacer: string | null;
}

export interface LasFotos {
  /** La llave del QR del negocio: el celular abre `<sitio>/foto/<llave>`. */
  llave: string;
  /** Si la lectura con IA está encendida. Sin eso el QR no sirve todavía. */
  encendido: boolean;
  fotos: FotoEnLaBandeja[];
}

const TOPE = 50;
/** Una lectura que no terminó en este tiempo se cayó a la mitad (un reinicio). */
const LECTURA_TRABADA_MS = 3 * 60 * 1000;

/**
 * Cuántas veces se puede volver a leer la misma foto. Cada lectura son hasta
 * tres llamadas al modelo, y la tercera va al caro: sin tope, una sola foto
 * gastaba la llave sin límite. Si a la tercera no resultó, es otra foto.
 */
export const MAXIMO_DE_RELECTURAS_POR_FOTO = 3;

const SI_FALLA_LA_LECTURA = 'No se pudo leer. Vuelve a intentarlo, o cárgala a mano.';

/**
 * LAS FOTOS EN COMPRAS, DEL LADO DEL COMPUTADOR.
 *
 * Se ven junto a lo que llegó por correo, se abren con la misma pantalla de
 * revisar y se confirman con el mismo botón. Acá también vive la llave del QR:
 * se crea sola la primera vez y se puede cambiar si el QR se filtró.
 */
export class FotosDeLaBandejaUseCase {
  constructor(
    private readonly fotos: FotosDeFacturasRepository,
    private readonly lector: LectorDeFotosPort,
    private readonly leerFactura: LeerFacturaDelProveedorUseCase,
    private readonly leerLaFoto: LeerLaFotoUseCase,
    private readonly enSegundoPlano: (trabajo: () => Promise<void>) => void = (trabajo) => {
      setImmediate(() => void trabajo().catch(() => undefined));
    },
  ) {}

  async ver(ahora: Date = new Date()): Promise<LasFotos> {
    const [llave, fotos] = await Promise.all([this.fotos.llaveDelNegocio(llaveNueva), this.fotos.porRevisar(TOPE)]);
    return {
      llave,
      encendido: this.lector.encendido(),
      fotos: fotos.map((f) => conQueHacer(f, ahora)),
    };
  }

  async cambiarLlave(): Promise<{ llave: string }> {
    const llave = llaveNueva();
    await this.fotos.cambiarLlave(llave);
    return { llave };
  }

  /** La foto leída, lista para la pantalla de revisar, con el XML que se confirma. */
  async abrir(id: string, hoy: Date = new Date()): Promise<{ xml: string; facturas: FacturaLeida[] }> {
    const xml = await this.fotos.xml(id);
    if (xml === null) throw new FotoDeFacturaNoEstaListaException();
    const { facturas } = await this.leerFactura.execute({ xml, desdeFoto: true }, hoy);
    return { xml, facturas };
  }

  async imagen(id: string): Promise<Buffer> {
    const imagenes = await this.fotos.imagenes(id);
    if (imagenes === null) throw new FotoDeFacturaNoEncontradaException();
    return imagenes.entera;
  }

  async descartar(id: string, ahora: Date = new Date()): Promise<void> {
    if (!(await this.fotos.descartar(id, ahora))) throw new FotoDeFacturaNoEncontradaException();
  }

  /**
   * Cuando la lectura falló o se trabó: se vuelve a leer, desde el modelo barato.
   *
   * SOLO ESO, Y CON TOPE (13-11-2026). Antes aceptaba cualquier foto, en
   * cualquier estado y sin límite de veces: cuarenta pedidos a la vez sobre
   * una misma foto dispararon ciento veinte lecturas en medio segundo, y
   * releer una ya lista le borraba la lectura buena. Ahora es lo mismo que
   * ofrece la pantalla: la que falló o se trabó, de a una y hasta
   * `MAXIMO_DE_RELECTURAS_POR_FOTO` veces.
   */
  async volverALeer(id: string, ahora: Date = new Date()): Promise<void> {
    const resultado = await this.fotos.volverALeer(id, {
      trabadaAntesDe: new Date(ahora.getTime() - LECTURA_TRABADA_MS),
      maximo: MAXIMO_DE_RELECTURAS_POR_FOTO,
    });
    if (resultado === 'no_existe') throw new FotoDeFacturaNoEncontradaException();
    if (resultado !== 'vuelve') throw new FotoDeFacturaNoSeVuelveALeerException(resultado);
    this.enSegundoPlano(() => this.leerLaFoto.execute(id));
  }
}

function conQueHacer(foto: FotoDeFactura, ahora: Date): FotoEnLaBandeja {
  if (foto.estado === 'leyendo' && ahora.getTime() - foto.recibidaEn.getTime() > LECTURA_TRABADA_MS) {
    return { ...foto, estado: 'no_se_pudo', motivo: 'FALLO_LA_LECTURA', queHacer: SI_FALLA_LA_LECTURA };
  }
  if (foto.motivo === null) return { ...foto, queHacer: null };
  return { ...foto, queHacer: foto.motivo === 'FALLO_LA_LECTURA' ? SI_FALLA_LA_LECTURA : QUE_DECIR[foto.motivo] };
}

/** 24 bytes al azar: no se adivina, y cabe en un QR chico. */
function llaveNueva(): string {
  return randomBytes(24).toString('base64url');
}
