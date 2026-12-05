import { FormaDeConectar, ProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';
import { CatalogoDeAutorizaciones } from '../../domain/ports/autorizacion-oauth.port';

export interface ProveedorParaConectar {
  proveedor: string;
  /**
   * La forma de siempre, la que ya leía el front viejo. Se queda tal cual para
   * no romperlo: lo que la pantalla nueva mira es `formas`.
   */
  forma: 'boton' | 'api_key' | 'red_del_local' | 'cable_del_local';
  /** Todas las formas de conectarlo: el botón, pegar la credencial, o las dos. */
  formas: FormaDeConectar[];
  /** Mercado Pago sin las credenciales de HiGestio aparece "no disponible". */
  disponible: boolean;
}

/**
 * QUÉ SE PUEDE CONECTAR EN ESTE DESPLIEGUE (M2-RF1), para que la pantalla
 * muestre "no disponible" antes de que el dueño apriete, y no después.
 *
 * OJO con `disponible`: dice si está el botón de HiGestio (las credenciales de
 * la aplicación en Mercado Pago). Pegar la credencial de la cuenta no depende de
 * eso —es la cuenta del dueño hablándole al proveedor—, así que la ruta de la
 * credencial funciona igual. La pantalla decide mirando `formas`.
 */
export class ProveedoresParaConectarUseCase {
  constructor(private readonly autorizaciones: CatalogoDeAutorizaciones) {}

  execute(): ProveedorParaConectar[] {
    // Getnet y Transbank quedan fuera de la lista hasta probarlos con una
    // máquina real (ver `ProveedorPos.seOfreceParaConectar`).
    return this.todos().filter((p) => ProveedorPos.desdeClave(p.proveedor).seOfreceParaConectar());
  }

  private todos(): ProveedorParaConectar[] {
    return [
      {
        proveedor: ProveedorPos.MERCADO_PAGO.clave,
        forma: 'boton',
        formas: ProveedorPos.MERCADO_PAGO.formasDeConectar(),
        disponible: this.autorizaciones.para(ProveedorPos.MERCADO_PAGO).disponible(),
      },
      {
        proveedor: ProveedorPos.TUU.clave,
        forma: 'api_key',
        formas: ProveedorPos.TUU.formasDeConectar(),
        disponible: true,
      },
      // Por el agente del computador de la caja (29-10-2026): no dependen de nada del despliegue.
      {
        proveedor: ProveedorPos.GETNET.clave,
        forma: 'red_del_local',
        formas: ProveedorPos.GETNET.formasDeConectar(),
        disponible: true,
      },
      {
        proveedor: ProveedorPos.TRANSBANK.clave,
        forma: 'cable_del_local',
        formas: ProveedorPos.TRANSBANK.formasDeConectar(),
        disponible: true,
      },
      {
        proveedor: ProveedorPos.SIMULADO.clave,
        forma: 'boton',
        formas: ProveedorPos.SIMULADO.formasDeConectar(),
        disponible: this.autorizaciones.para(ProveedorPos.SIMULADO).disponible(),
      },
    ];
  }
}
