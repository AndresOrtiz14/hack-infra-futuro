import { ErrorDeNegocio } from '@shared/error-de-negocio';
import type { CodigoIla } from '@shared/domain/impuesto-a-las-bebidas';
import type { IlaPorCodigo } from '../../domain/impuesto-a-las-bebidas-de-la-compra';
import { FacturaCompra } from '../../domain/entities/factura-compra.entity';
import { Proveedor } from '../../domain/entities/proveedor.entity';
import { cuadrarDocumento } from '../../domain/factura-del-proveedor/cuadrar-documento';
import { AvisoDeLaFactura, aviso } from '../../domain/factura-del-proveedor/aviso-de-la-factura';
import {
  DocumentoDelProveedor,
  separarDocumentos,
} from '../../domain/factura-del-proveedor/documento-del-proveedor';
import { revisarTimbre, TimbreRevisado } from '../../domain/factura-del-proveedor/timbre';
import {
  codigosRepetidos,
  EmparejadorDeProductos,
  LoQueSeRecuerda,
  ProductoParaEmparejar,
  Propuesta,
} from '../../domain/factura-del-proveedor/proponer-producto';
import { EmparejamientoRepository } from '../../domain/repositories/emparejamiento.repository';
import { FacturaCompraRepository } from '../../domain/repositories/factura-compra.repository';
import { ProveedorRepository } from '../../domain/repositories/proveedor.repository';
import { FacturaCompraRepetidaException, XmlDeFacturaIlegibleException } from '../../compras.exceptions';
import { CatalogoParaComprasPort } from '../ports/catalogo-para-compras.port';
import { RutDelNegocioPort } from '../ports/rut-del-negocio.port';
import {
  asegurarQueSePuedeCargar,
  buscarProveedorDeLaFactura,
  fechaDelDocumento,
  formatearRut,
  nombreDelDocumento,
  rutValido,
  referenciaDeLaNota,
  devuelveMercaderiaPorDefecto,
  tipoDeCompra,
} from './factura-del-proveedor.reglas';

export interface RenglonLeido {
  numero: number;
  /** Cómo lo llama el proveedor. */
  nombre: string;
  descripcion: string | null;
  /** El primer código que trae, para mostrarlo. */
  codigo: string | null;
  cantidad: number;
  unidad: string | null;
  /** Neto por unidad, ya con los descuentos repartidos. */
  precioUnitario: number;
  montoNeto: number;
  /** El impuesto a las bebidas que es costo, del renglón entero. */
  impuestoAdicional: number;
  /**
   * El impuesto a las bebidas que el renglón dice llevar ('24' licores...), o
   * null. Si el producto elegido no lo tiene en su ficha, la pantalla propone
   * guardárselo: así el catálogo se completa solo con las compras.
   */
  codigoIla: CodigoIla | null;
  exento: boolean;
  /** Qué producto tuyo parece ser, y cómo se llegó a eso. Null: hay que elegirlo. */
  propuesta: Propuesta | null;
}

export interface FacturaLeida {
  tipoDte: number;
  nombreDocumento: string;
  folio: number;
  /** 'AAAA-MM-DD'. */
  fecha: string;
  fechaVencimiento: string | null;
  emisor: { rut: string; rutFormateado: string; razonSocial: string; giro: string | null };
  /** El proveedor que ya tienes con ese RUT. Null: se agrega al confirmar. */
  proveedor: { id: string; nombre: string; quitado: boolean } | null;
  totales: { neto: number; iva: number; otrosImpuestos: number; total: number };
  /** El impuesto a las bebidas por código, con su tasa, como lo declara la factura. */
  ilaPorCodigo: IlaPorCodigo[];
  renglones: RenglonLeido[];
  /**
   * Si el timbre prueba que la emitió de verdad ese proveedor con folios del
   * SII. Ver `revisarTimbre`.
   */
  timbre: TimbreRevisado;
  /** Por qué no se puede cargar, si no se puede. La pantalla no deja confirmar. */
  impedimento: { codigo: string; mensaje: string } | null;
  /**
   * Lo que conviene mirar antes de confirmar, sin impedirlo, con un código que
   * no cambia y su gravedad. La pantalla clasifica por el código, no por la frase.
   */
  avisos: AvisoDeLaFactura[];
  /**
   * Solo la nota de crédito: qué factura corrige y si la encontramos entre las
   * tuyas, cuánto se le debe todavía, y si la nota devuelve mercadería (lo que
   * dice su referencia; la pantalla deja cambiarlo).
   */
  notaDeCredito?: {
    folioDeLaFactura: string | null;
    facturaId: string | null;
    saldoDeLaFactura: number | null;
    devuelveMercaderia: boolean;
    razon: string | null;
  };
  /**
   * Los mismos avisos, solo el texto y en el mismo orden. Se mantiene para la
   * pantalla que todavía no lee `avisos`: el front y el back se suben por
   * separado.
   */
  advertencias: string[];
}

/**
 * LEER LA FACTURA DEL PROVEEDOR Y DEJARLA LISTA PARA UN CLIC.
 *
 * No guarda nada. Lee el XML, cuadra los renglones, propone el producto de
 * cada uno y dice si hay algo que impida cargarla o que convenga mirar. La
 * persona revisa lo que la pantalla le marca y confirma; ahí recién entra la
 * compra, con `CargarFacturaDelProveedorUseCase`.
 *
 * UN ARCHIVO PUEDE TRAER VARIAS FACTURAS, y cada una se juzga sola: que una
 * esté repetida no impide cargar las otras.
 */
export class LeerFacturaDelProveedorUseCase {
  constructor(
    private readonly proveedores: ProveedorRepository,
    private readonly facturas: FacturaCompraRepository,
    private readonly emparejamientos: EmparejamientoRepository,
    private readonly catalogo: CatalogoParaComprasPort,
    private readonly rutDelNegocio: RutDelNegocioPort,
  ) {}

  /**
   * `desdeFoto`: el XML lo armamos nosotros con lo que la IA leyó de una foto.
   * No trae timbre, y en vez de "no trae el timbre del SII" se dice de dónde
   * salió, para que la persona compare con el papel.
   */
  async execute(
    input: { xml: string; desdeFoto?: boolean },
    hoy: Date = new Date(),
  ): Promise<{ facturas: FacturaLeida[] }> {
    const { documentos } = separarDocumentos(input.xml);
    if (documentos.length === 0) throw new XmlDeFacturaIlegibleException('no trae ninguna factura que se pueda leer');
    const [catalogo, rutPropio] = await Promise.all([
      this.catalogo.productosActivos(),
      this.rutDelNegocio.rut(),
    ]);

    const facturas: FacturaLeida[] = [];
    for (const { documento, xml } of documentos) {
      facturas.push(
        await this.leerUna(documento, revisarTimbre(xml, documento), catalogo, rutPropio, hoy, input.desdeFoto === true),
      );
    }
    return { facturas };
  }

  private async leerUna(
    documento: DocumentoDelProveedor,
    timbre: TimbreRevisado,
    catalogo: ProductoParaEmparejar[],
    rutPropio: string | null,
    hoy: Date,
    desdeFoto = false,
  ): Promise<FacturaLeida> {
    const { proveedor, sinRut } = await buscarProveedorDeLaFactura(this.proveedores, documento.emisor);
    const memoria = proveedor === null ? [] : await this.emparejamientos.listarPorProveedor(proveedor.id);

    const cuadrado = cuadrarDocumento(documento);
    const emparejador = new EmparejadorDeProductos(
      catalogo,
      new Map<string, LoQueSeRecuerda>(memoria.map((m) => [m.textoNormalizado, m])),
    );
    const ambiguos = codigosRepetidos(cuadrado.renglones);

    const advertencias: AvisoDeLaFactura[] = [
      // Lo primero: si no se puede probar que la emitió ese proveedor, todo lo
      // demás importa menos.
      ...(desdeFoto
        ? [
            aviso(
              'LEIDA_DE_UNA_FOTO',
              'La leímos de una foto. Mira que el total y los productos calcen con el papel antes de anotarla.',
            ),
          ]
        : timbre.motivo === null
        ? []
        : [
            timbre.estado === 'invalido'
              ? aviso('TIMBRE_INVALIDO', `${timbre.motivo} No la confirmes sin revisarla en el SII.`)
              : aviso('TIMBRE_SIN_VERIFICAR', timbre.motivo),
          ]),
      ...cuadrado.avisos,
      ...avisarGuias(documento),
      ...(proveedor === null ? [] : await this.avisarCargadasAMano(documento, proveedor, hoy)),
    ];
    if (proveedor !== null && sinRut) {
      advertencias.push(
        aviso(
          'PROVEEDOR_SIN_RUT',
          `Tu proveedor "${proveedor.nombre}" no tenía RUT. Al confirmar le queda el de la factura (${formatearRut(documento.emisor.rut)}).`,
        ),
      );
    }
    if (proveedor !== null && !proveedor.activo) {
      advertencias.push(
        aviso(
          'PROVEEDOR_QUITADO',
          `Tenías a ${proveedor.nombre} quitado de tu lista de proveedores. Al confirmar vuelve a quedar activo.`,
        ),
      );
    }
    if (rutPropio === null) {
      advertencias.push(
        aviso(
          'RUT_SIN_CARGAR',
          `Tu negocio no tiene su RUT anotado en Configuración, así que no podemos comprobar que esta factura venga a tu nombre. Viene a nombre de ${documento.receptor.razonSocial ?? 'otra razón social'} (RUT ${formatearRut(documento.receptor.rut)}).`,
        ),
      );
    }

    return {
      tipoDte: documento.tipoDte,
      nombreDocumento: nombreDelDocumento(documento.tipoDte),
      folio: documento.folio,
      fecha: documento.fechaEmision,
      fechaVencimiento: documento.fechaVencimiento,
      emisor: {
        rut: documento.emisor.rut,
        rutFormateado: formatearRut(documento.emisor.rut),
        razonSocial: documento.emisor.razonSocial,
        giro: documento.emisor.giro,
      },
      proveedor:
        proveedor === null
          ? null
          : { id: proveedor.id.toString(), nombre: proveedor.nombre, quitado: !proveedor.activo },
      totales: cuadrado.totales,
      timbre,
      ilaPorCodigo: cuadrado.ilaPorCodigo,
      renglones: cuadrado.renglones.map((r) => ({
        numero: r.numero,
        nombre: r.nombre,
        descripcion: r.descripcion,
        codigo: r.codigos[0]?.valor ?? null,
        cantidad: r.cantidad,
        unidad: r.unidad,
        precioUnitario: r.precioUnitario,
        montoNeto: r.montoNeto,
        impuestoAdicional: r.impuestoAdicional,
        codigoIla: r.codigoIla,
        exento: r.tasaIva === '0',
        propuesta: emparejador.proponer(r, ambiguos),
      })),
      impedimento: await this.impedimento(documento, rutPropio, proveedor),
      ...(documento.tipoDte === 61 ? { notaDeCredito: await this.laFacturaDeLaNota(documento, proveedor) } : {}),
      avisos: advertencias,
      advertencias: advertencias.map((a) => a.texto),
    };
  }

  /**
   * Es un aviso, no una regla: si las compras viejas de ese proveedor no se
   * pueden leer (un dato antiguo que el sistema ya no reconoce), se sigue sin
   * el aviso en vez de impedir leer la factura nueva.
   */
  private async avisarCargadasAMano(
    documento: DocumentoDelProveedor,
    proveedor: Proveedor,
    hoy: Date,
  ): Promise<AvisoDeLaFactura[]> {
    try {
      return cargadasAMano(documento, await this.facturas.listarPorProveedor(proveedor.id), hoy);
    } catch {
      return [];
    }
  }

  /** La factura que corrige la nota de crédito, buscada entre las de ese proveedor. */
  private async laFacturaDeLaNota(
    documento: DocumentoDelProveedor,
    proveedor: Proveedor | null,
  ): Promise<NonNullable<FacturaLeida['notaDeCredito']>> {
    const referencia = referenciaDeLaNota(documento);
    const factura =
      referencia === null || proveedor === null
        ? undefined
        : (await this.facturas.listarPorProveedor(proveedor.id)).find(
            (f) =>
              f.tipoDocumento.codigo === referencia.tipo &&
              f.numeroDocumento === referencia.folio &&
              !f.estado.esAnulada(),
          );
    return {
      folioDeLaFactura: referencia?.folio ?? null,
      facturaId: factura?.id.toString() ?? null,
      saldoDeLaFactura: factura === undefined ? null : factura.saldo.pesos,
      // Sin su factura no se saca nada salvo que la persona lo marque.
      devuelveMercaderia: devuelveMercaderiaPorDefecto(referencia, factura !== undefined),
      razon: referencia?.razon ?? null,
    };
  }

  /**
   * Las mismas reglas que va a aplicar la carga, preguntadas antes. Se
   * convierten en un aviso en vez de un error porque el archivo puede traer
   * otras facturas que sí se pueden cargar.
   */
  private async impedimento(
    documento: DocumentoDelProveedor,
    rutPropio: string | null,
    proveedor: Proveedor | null,
  ): Promise<{ codigo: string; mensaje: string } | null> {
    try {
      asegurarQueSePuedeCargar(documento, rutPropio);
      if (rutValido(documento.emisor.rut) === null) {
        throw new XmlDeFacturaIlegibleException(`el RUT del emisor (${documento.emisor.rut}) no es válido`);
      }
      const tipo = tipoDeCompra(documento.tipoDte);
      if (
        proveedor !== null &&
        (await this.facturas.existeVigenteConNumero(proveedor.id, tipo, String(documento.folio)))
      ) {
        throw new FacturaCompraRepetidaException(String(documento.folio), tipo);
      }
      return null;
    } catch (error) {
      if (error instanceof ErrorDeNegocio) {
        return { codigo: error.code, mensaje: error.message };
      }
      throw error;
    }
  }
}

/**
 * LA FACTURA QUE JUNTA GUÍAS. Muchos proveedores entregan con guía y facturan a
 * fin de mes. Si la mercadería ya se ingresó cuando llegó el camión, confirmar
 * la factura la metería otra vez.
 */
function avisarGuias(documento: DocumentoDelProveedor): AvisoDeLaFactura[] {
  const guias = documento.referencias.filter((r) => r.tipoDocumento === '52');
  if (guias.length === 0) return [];
  const cuales = guias
    .map((g) => g.folio)
    .filter((f): f is string => f !== null)
    .slice(0, 5)
    .join(', ');
  return [
    aviso(
      'GUIA_YA_INGRESADA',
      `Esta factura junta ${guias.length === 1 ? 'la guía de despacho' : `${guias.length} guías de despacho`}${cuales === '' ? '' : ` (${cuales})`}. Si esa mercadería ya la ingresaste cuando llegó, no la confirmes: se sumaría dos veces.`,
    ),
  ];
}

/**
 * LA MISMA MERCADERÍA CARGADA DOS VECES. El caso que más duele: alguien la
 * ingresó a mano cuando llegó, y ahora llega la factura. El folio no lo pilla
 * si a mano se escribió "F-123" en vez de "123", ni si se cargó sin número.
 */
function cargadasAMano(
  documento: DocumentoDelProveedor,
  anteriores: FacturaCompra[],
  hoy: Date,
): AvisoDeLaFactura[] {
  const aMano = anteriores.filter((f) => !f.desdeXml && !f.estado.esAnulada());
  const fecha = fechaDelDocumento(documento, hoy);

  const mismoNumero = aMano.find(
    (f) => f.numeroDocumento !== null && soloDigitos(f.numeroDocumento) === String(documento.folio),
  );
  if (mismoNumero) {
    return [
      aviso(
        'CARGADA_A_MANO',
        `Parece que esta factura ya la cargaste a mano con el número ${mismoNumero.numeroDocumento}. Si es la misma, no la confirmes.`,
      ),
    ];
  }

  const UNA_SEMANA = 7 * 24 * 60 * 60 * 1000;
  const cercanas = aMano.filter((f) => Math.abs(f.fecha.getTime() - fecha.getTime()) <= UNA_SEMANA);
  return cercanas.slice(0, 3).map((f) =>
    aviso(
      'CARGADA_A_MANO',
      `El ${diaMes(f.fecha)} cargaste a mano una compra de este proveedor por $${f.totales.total.pesos.toLocaleString('es-CL')}. Si es la misma mercadería, no confirmes esta.`,
    ),
  );
}

function soloDigitos(texto: string): string {
  return texto.replace(/\D/g, '').replace(/^0+/, '');
}

function diaMes(fecha: Date): string {
  return `${String(fecha.getDate()).padStart(2, '0')}-${String(fecha.getMonth() + 1).padStart(2, '0')}`;
}
