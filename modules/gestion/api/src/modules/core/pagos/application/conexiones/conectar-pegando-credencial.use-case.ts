import { ConexionPos } from '../../domain/entities/conexion-pos.entity';
import { ProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';
import { ConexionPosRepository } from '../../domain/repositories/conexion-pos.repository';
import { CatalogoDeMaquinasDelProveedor } from '../../domain/ports/maquinas-del-proveedor.port';
import { CredencialRechazadaException, ProveedorNoSeConectaAsiException } from '../../pagos.exceptions';

export interface ConectarPegandoCredencialInput {
  /** La clave del proveedor tal como viene de la ruta ('tuu', 'mercadopago'). */
  proveedor: string;
  /** La credencial de la cuenta del dueño, tal como la pegó. */
  credencial: string;
  ahora?: Date;
}

/**
 * CONECTAR PEGANDO LA CREDENCIAL DE LA CUENTA (M2-RF4).
 *
 * Es la puerta que no pasa por el botón: el dueño copia la credencial de SU
 * cuenta y la pega una vez por negocio, y sirve para todas sus máquinas. En TUU
 * es la única forma (nunca tuvo botón). En Mercado Pago es la que queda
 * mientras la aplicación de HiGestio no esté habilitada como Marketplace: el
 * Access Token de producción de la cuenta alcanza para listar las máquinas,
 * pasarlas a modo integrado y mandar los cobros.
 *
 * Se guarda cifrada y no vuelve a salir. No se renueva sola: si el dueño la
 * regenera en el proveedor, tiene que pegar la nueva.
 *
 * SE COMPRUEBA ANTES DE GUARDAR donde se puede (Mercado Pago: se le piden las
 * máquinas de la cuenta). Si la pegó mal, el error sale acá y no dos pantallas
 * después, cuando ya eligió la máquina. TUU no se puede comprobar sin mandar un
 * cobro de verdad, y eso es el "Probar" del paso 3.
 *
 * Pegar la misma dos veces (el doble clic) devuelve la conexión que ya estaba,
 * sin molestar al proveedor. Y pegar una DISTINTA reemplaza la que estaba en la
 * misma conexión, esté conectada o caída: es una por proveedor, y sus máquinas
 * ya tienen nombre, local y cuenta de caja, así que se quedan donde están.
 */
export class ConectarPegandoCredencialUseCase {
  constructor(
    private readonly conexiones: ConexionPosRepository,
    private readonly maquinas: CatalogoDeMaquinasDelProveedor,
  ) {}

  async execute(input: ConectarPegandoCredencialInput): Promise<{ id: string }> {
    const ahora = input.ahora ?? new Date();
    const proveedor = ProveedorPos.desdeClave(input.proveedor);
    if (!proveedor.seConectaPegandoCredencial()) {
      throw new ProveedorNoSeConectaAsiException(proveedor.nombreVisible, 'pegando la llave de la máquina');
    }
    const credencial = ConexionPos.limpiarCredencialPegada(proveedor, input.credencial);

    const pegadas = await this.lasPegadasDe(proveedor);
    const misma = pegadas.find((conexion) => conexion.tieneLaCredencial(credencial));
    // El doble clic: la misma credencial en una conexión que anda. Se devuelve
    // la que ya estaba sin molestar al proveedor.
    if (misma !== undefined && misma.estaConectada()) {
      return { id: misma.id.toString() };
    }

    await this.comprobarQueSirve(proveedor, credencial);

    // LA PEGADA ES UNA POR PROVEEDOR: LA NUEVA REEMPLAZA A LA QUE ESTABA, en la
    // misma conexión, con sus máquinas colgando de ella. Es lo que dice la
    // pantalla donde se pega ("Reemplaza a la que tenías guardada", "es una sola
    // para todo tu negocio") y lo que dice la lista de cuentas ("La cuenta de
    // cada marca se conecta una vez y sirve para todas sus máquinas").
    //
    // Y ES EL ÚNICO CAMINO QUE TIENE EL DUEÑO cuando regenera el token en el
    // proveedor: el viejo deja de servir allá, pero acá la conexión sigue
    // figurando conectada, porque el rechazo se sabe recién al usarla. Si acá
    // naciera otra conexión, sus máquinas quedarían colgando de la vieja —con el
    // token que ya no sirve— y el dueño terminaría con el mismo proveedor dos
    // veces en la pantalla y la misma máquina prendida dos veces, una fallando
    // cada cobro.
    const laQueEstaba = misma ?? this.laQueRecibeLaNueva(pegadas);
    if (laQueEstaba !== undefined) {
      laQueEstaba.reconectarPegandoCredencial(credencial, ahora);
      await this.conexiones.guardar(laQueEstaba);
      return { id: laQueEstaba.id.toString() };
    }

    const conexion = ConexionPos.conectarPegandoCredencial({ proveedor, credencial, ahora });
    await this.conexiones.guardar(conexion);
    return { id: conexion.id.toString() };
  }

  /**
   * Cuál de las conexiones pegadas de ese proveedor recibe la credencial nueva.
   * Desde la pantalla nunca hay más de una; si por un camino viejo quedaron dos,
   * primero la caída (es la que el dueño viene a arreglar) y después la más
   * nueva, para que la elección sea siempre la misma y no dependa del orden en
   * que las devuelva la base.
   */
  private laQueRecibeLaNueva(pegadas: ConexionPos[]): ConexionPos | undefined {
    const deLaMasNueva = [...pegadas].sort((a, b) => b.creadaEl.getTime() - a.creadaEl.getTime());
    return deLaMasNueva.find((conexion) => !conexion.estaConectada()) ?? deLaMasNueva[0];
  }

  /**
   * Las conexiones vivas de este proveedor que nacieron de una credencial
   * pegada. Las del botón no se tocan: son la otra puerta, tienen sus tokens y
   * se reparan volviendo a autorizar.
   */
  private async lasPegadasDe(proveedor: ProveedorPos): Promise<ConexionPos[]> {
    const vigentes = await this.conexiones.listarVigentes();
    return vigentes.filter(
      (conexion) => conexion.proveedor.equals(proveedor) && conexion.credencial.tipo === 'api_key',
    );
  }

  /**
   * Le pregunta al proveedor si la credencial sirve, pidiéndole las máquinas de
   * la cuenta. Un "no" se cuenta en palabras del dueño y con el `code` que la
   * pantalla usa para dejarlo en el campo. Si el proveedor no contesta, el
   * error sube tal cual: no se guarda una credencial que no se pudo comprobar,
   * porque el dueño se iría creyendo que quedó conectado.
   */
  private async comprobarQueSirve(proveedor: ProveedorPos, credencial: string): Promise<void> {
    if (!proveedor.sePuedeComprobarLaCredencial()) {
      return;
    }
    try {
      await this.maquinas.para(proveedor).listar(credencial);
    } catch (error) {
      if (error instanceof CredencialRechazadaException) {
        throw new CredencialRechazadaException(
          proveedor.nombreVisible,
          false,
          // Solo Mercado Pago se comprueba antes de guardar (`sePuedeComprobarLaCredencial`),
          // así que el nombre entre paréntesis es el que la persona ve en su panel.
          `${proveedor.nombreVisible} no aceptó esa llave de la máquina: ` +
            `cópiala de nuevo desde ${proveedor.dondeSeCopiaLaCredencial} (allá se llama Access Token).`,
        );
      }
      throw error;
    }
  }
}
