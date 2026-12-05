import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Proveedor } from '../../domain/entities/proveedor.entity';
import { cuadrarDocumento } from '../../domain/factura-del-proveedor/cuadrar-documento';
import { leerDocumentosDelProveedor } from '../../domain/factura-del-proveedor/documento-del-proveedor';
import {
  claveDeCodigoDelProveedor,
  codigosRepetidos,
  esCodigoUtil,
} from '../../domain/factura-del-proveedor/proponer-producto';
import { EmparejamientoRepository } from '../../domain/repositories/emparejamiento.repository';
import { ProveedorRepository } from '../../domain/repositories/proveedor.repository';
import { FacturaCompraRepository } from '../../domain/repositories/factura-compra.repository';
import {
  FacturaSinMercaderiaException,
  ProductoElegidoNoExisteException,
  RenglonSinProductoException,
  XmlDeFacturaIlegibleException,
} from '../../compras.exceptions';
import { CatalogoParaComprasPort } from '../ports/catalogo-para-compras.port';
import { RutDelNegocioPort } from '../ports/rut-del-negocio.port';
import {
  asegurarQueSePuedeCargar,
  buscarDocumento,
  devuelveMercaderiaPorDefecto,
  referenciaDeLaNota,
  buscarProveedorDeLaFactura,
  fechaDelDocumento,
  rutValido,
  tipoDeCompra,
} from './factura-del-proveedor.reglas';
import {
  ArticuloCompraInput,
  RegistrarFacturaCompraOutput,
  RegistrarFacturaCompraUseCase,
} from './registrar-factura-compra.use-case';

/** Lo que la persona decidió de cada renglón al revisar la factura. */
export interface RenglonConfirmado {
  numero: number;
  /** El producto tuyo que es. Obligatorio salvo que se omita. */
  productoId?: string | null;
  /** No es mercadería: el flete, un servicio. No entra al stock. */
  omitir?: boolean;
  enBultos?: boolean;
  /** En qué presentación del producto viene (la caja de 24). */
  presentacionId?: string | null;
  /** Lo que se tiró al abrir la caja, en unidades. */
  descartado?: number;
  /**
   * Guardar en la ficha del producto el impuesto a las bebidas que trae este
   * renglón, si la ficha no tiene ninguno. El código sale del XML, no de la
   * pantalla: la pantalla solo dice que sí.
   */
  guardarIla?: boolean;
}

export interface CargarFacturaDelProveedorInput {
  xml: string;
  /** Cuál de las facturas del archivo: un envío puede traer varias. */
  tipoDte: number;
  folio: number;
  rutEmisor: string;
  renglones: RenglonConfirmado[];
  /**
   * La fecha de vencimiento que se ve en pantalla, si la persona la corrigió
   * (AAAA-MM-DD). Sin ella vale la del XML (`FchVenc`), si la trae.
   */
  fechaVencimiento?: string | null;
  /** Solo la nota de crédito: si la mercadería volvió al proveedor. Sin esto, lo que dice su referencia. */
  devuelveMercaderia?: boolean;
}

export interface CargarFacturaDelProveedorOutput extends RegistrarFacturaCompraOutput {
  otrosImpuestos: number;
  proveedorId: string;
  /** El proveedor no estaba y se agregó con los datos de la factura. */
  proveedorNuevo: boolean;
  /** Los productos a los que se les guardó el impuesto a las bebidas en su ficha. */
  productosConIlaNuevo: string[];
}

/**
 * CONFIRMAR LA FACTURA DEL PROVEEDOR CON UN CLIC.
 *
 * LOS MONTOS SALEN DEL XML, NO DE LA PANTALLA. La pantalla solo manda qué
 * producto es cada renglón; cantidades, precios, impuestos y totales se vuelven
 * a leer del archivo acá. Así nadie puede tipear mal un precio, y una pantalla
 * vieja o manipulada no puede cambiar lo que dice el documento.
 *
 * EL PROVEEDOR SE AGREGA SOLO si no estaba, con el RUT y la razón social de la
 * factura. Si estaba quitado de la lista, vuelve: le está facturando de nuevo.
 * Si estaba cargado sin RUT con el mismo nombre, se le pone el de la factura.
 *
 * TODO SE REVISA ANTES DE TOCAR NADA: que cada renglón tenga un producto y que
 * ese producto exista. Si no, el proveedor quedaba creado y la compra no.
 * Después el proveedor, y al final la compra.
 *
 * Después la compra entra por el mismo camino que la cargada a mano
 * (`RegistrarFacturaCompraUseCase`): la misma regla de factura repetida, el
 * mismo evento que sube el stock y pondera el costo, la misma memoria de cómo
 * llama ese proveedor a cada producto. Acá solo se agrega lo que el XML sabe y
 * la pantalla no: el código interno del proveedor, que también se recuerda.
 */
export class CargarFacturaDelProveedorUseCase {
  constructor(
    private readonly proveedores: ProveedorRepository,
    private readonly registrar: RegistrarFacturaCompraUseCase,
    private readonly rutDelNegocio: RutDelNegocioPort,
    private readonly catalogo: CatalogoParaComprasPort,
    private readonly emparejamientos?: EmparejamientoRepository,
    /** Para encontrar la factura que corrige una nota de crédito. */
    private readonly facturas?: FacturaCompraRepository,
  ) {}

  async execute(
    input: CargarFacturaDelProveedorInput,
    hoy: Date = new Date(),
  ): Promise<CargarFacturaDelProveedorOutput> {
    const documento = buscarDocumento(leerDocumentosDelProveedor(input.xml), input);
    asegurarQueSePuedeCargar(documento, await this.rutDelNegocio.rut());

    const cuadrado = cuadrarDocumento(documento);
    const confirmados = new Map(input.renglones.map((r) => [r.numero, r]));
    const elegidos = cuadrado.renglones.flatMap((renglon) => {
      const confirmado = confirmados.get(renglon.numero);
      if (confirmado?.omitir === true) return [];
      const productoId = confirmado?.productoId?.trim();
      if (!productoId) throw new RenglonSinProductoException(renglon.nombre);
      return [{ renglon, confirmado: { ...confirmado, productoId } }];
    });
    if (elegidos.length === 0) throw new FacturaSinMercaderiaException();

    const existentes = new Set((await this.catalogo.productosActivos()).map((p) => p.id));
    const perdido = elegidos.find(({ confirmado }) => !existentes.has(confirmado.productoId));
    if (perdido) throw new ProductoElegidoNoExisteException(perdido.renglon.nombre);

    const { proveedor, nuevo } = await this.proveedorDe(documento.emisor);

    const items: ArticuloCompraInput[] = elegidos.map(({ renglon, confirmado }) => ({
      productoId: confirmado.productoId,
      descripcion: renglon.nombre.slice(0, 255),
      cantidad: renglon.cantidad,
      precioUnitario: renglon.precioUnitario,
      tasaIva: renglon.tasaIva,
      descartado: confirmado.descartado,
      enBultos: confirmado.enBultos === true,
      presentacionId: confirmado.presentacionId ?? null,
      impuestoAdicional: renglon.impuestoAdicional,
      codigoIla: renglon.codigoIla,
    }));

    const registrada = await this.registrar.execute({
      proveedorId: proveedor.id.toString(),
      fecha: fechaDelDocumento(documento, hoy),
      numeroDocumento: String(documento.folio),
      tipoDocumento: tipoDeCompra(documento.tipoDte),
      items,
      totalesDelDocumento: cuadrado.totales,
      ilaPorCodigo: cuadrado.ilaPorCodigo,
      // EL VENCIMIENTO DEL XML SE GUARDA. Se leía y se mostraba, pero se
      // perdía al cargar: Proveedores no podía decir qué vence esta semana.
      fechaVencimiento: fechaDelDia(input.fechaVencimiento ?? documento.fechaVencimiento),
      ...(await this.siEsNotaDeCredito(documento, proveedor, input.devuelveMercaderia)),
    });

    // Solo los códigos que dicen algo: no el "0" que algunos ponen a todo, ni
    // el que la misma factura repite en varios renglones.
    const ambiguos = codigosRepetidos(cuadrado.renglones);
    await this.recordarCodigosDelProveedor(
      proveedor,
      elegidos.map(({ renglon, confirmado }) => ({
        codigos: renglon.codigos
          .map((c) => c.valor.trim())
          .filter((valor) => esCodigoUtil(valor) && !ambiguos.has(valor)),
        productoId: confirmado.productoId,
        enBultos: confirmado.enBultos === true || (confirmado.presentacionId ?? null) !== null,
        presentacionId: confirmado.presentacionId ?? null,
      })),
    );

    // EL CATÁLOGO SE COMPLETA CON LAS COMPRAS. Una botillería tiene miles de
    // productos y nadie les va a poner el impuesto a las bebidas uno por uno;
    // la factura del proveedor ya trae el código correcto. Se guarda al
    // confirmar, junto con la compra, en vez de un clic por renglón: la persona
    // ya vio la propuesta en cada renglón y pudo desmarcarla. Después de
    // registrar, porque si la compra falla no hay nada que aprender.
    const productosConIlaNuevo = await this.catalogo.guardarIlaDondeFalte(
      elegidos.flatMap(({ renglon, confirmado }) =>
        confirmado.guardarIla === true && renglon.codigoIla !== null
          ? [{ productoId: confirmado.productoId, codigoIla: renglon.codigoIla }]
          : [],
      ),
    );

    return {
      ...registrada,
      otrosImpuestos: cuadrado.totales.otrosImpuestos,
      proveedorId: proveedor.id.toString(),
      proveedorNuevo: nuevo,
      productosConIlaNuevo,
    };
  }

  /**
   * LA NOTA DE CRÉDITO DEL XML: la factura que corrige se busca por el folio de
   * su referencia, entre las vigentes de ese proveedor. Si no está (o está
   * anulada), la nota entra igual (baja el IVA) pero no tiene deuda que rebajar,
   * y no saca mercadería salvo que la persona lo marque
   * (`devuelveMercaderiaPorDefecto`).
   */
  private async siEsNotaDeCredito(
    documento: ReturnType<typeof buscarDocumento>,
    proveedor: Proveedor,
    devuelveMercaderia: boolean | undefined,
  ): Promise<{ facturaReferenciaId?: string; devuelveMercaderia?: boolean }> {
    if (documento.tipoDte !== 61) return {};
    const referencia = referenciaDeLaNota(documento);
    const factura =
      referencia === null
        ? undefined
        : ((await this.facturas?.listarPorProveedor(proveedor.id)) ?? []).find(
            (f) =>
              f.tipoDocumento.codigo === referencia.tipo &&
              f.numeroDocumento === referencia.folio &&
              !f.estado.esAnulada(),
          );
    return {
      ...(factura !== undefined ? { facturaReferenciaId: factura.id.toString() } : {}),
      devuelveMercaderia: devuelveMercaderia ?? devuelveMercaderiaPorDefecto(referencia, factura !== undefined),
    };
  }

  private async proveedorDe(emisor: {
    rut: string;
    razonSocial: string;
  }): Promise<{ proveedor: Proveedor; nuevo: boolean }> {
    const rut = rutValido(emisor.rut);
    if (rut === null) {
      throw new XmlDeFacturaIlegibleException(`el RUT del emisor (${emisor.rut}) no es válido`);
    }

    const { proveedor: existente, sinRut } = await buscarProveedorDeLaFactura(this.proveedores, emisor);
    if (existente !== null) {
      const estabaQuitado = !existente.activo;
      if (sinRut) {
        existente.actualizar({ nombre: existente.nombre, rut, datosContacto: existente.datosContacto });
      }
      if (estabaQuitado) existente.reactivar();
      if (sinRut || estabaQuitado) await this.proveedores.guardar(existente);
      return { proveedor: existente, nuevo: false };
    }

    const proveedor = Proveedor.crear({
      nombre: emisor.razonSocial.trim() === '' ? rut.formateado : emisor.razonSocial,
      rut,
    });
    await this.proveedores.guardar(proveedor);
    return { proveedor, nuevo: true };
  }

  /**
   * El código interno del proveedor es la forma más estable de reconocer su
   * producto: el nombre lo cambian con una promoción, el código no. Aprenderlo
   * es una ayuda; si falla, la compra ya está cargada y eso es lo que importa.
   */
  private async recordarCodigosDelProveedor(
    proveedor: Proveedor,
    renglones: Array<{ codigos: string[]; productoId: string; enBultos: boolean; presentacionId: string | null }>,
  ): Promise<void> {
    if (this.emparejamientos === undefined) return;
    for (const renglon of renglones) {
      for (const codigo of renglon.codigos) {
        try {
          await this.emparejamientos.recordar(
            proveedor.id,
            claveDeCodigoDelProveedor(codigo),
            UniqueEntityId.desde(renglon.productoId),
            renglon.enBultos,
            renglon.presentacionId,
          );
        } catch {
          // Aprender es opcional; cargar la factura no.
        }
      }
    }
  }
}

/** "2026-11-02" a mediodía de ese día (una fecha sin hora leída como UTC retrocede un día en Chile). */
function fechaDelDia(valor: string | null | undefined): Date | null {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor.trim())) return null;
  return new Date(`${valor.trim()}T12:00:00`);
}
