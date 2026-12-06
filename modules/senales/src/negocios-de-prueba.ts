// Negocios de prueba para probar el flujo de una empresa real sin datos reales. TODO es ficticio: RUT, nombres,
// direcciones y montos inventados. Los mismos tres negocios viven en dos lados:
//   - HiGestio: la semilla de higestio-backend (scripts/semillar-negocios-de-prueba.js) carga sus ventas venta a venta
//     desde el JSON que deja `npm run negocios-de-prueba`.
//   - SII: el Fapro simulado (fapro-simulado.ts) responde con las cifras de aquí.
// Como salen del mismo lugar, cuadran: lo que HiGestio registró menos lo devuelto es lo que se declaró al SII.
// La excepción va a propósito, para que el analista tenga algo que preguntar: la panadería declaró más de lo que
// registró en agosto y septiembre de 2026 (vendió fuera del sistema mientras el POS estuvo malo).
// Siempre da lo mismo: cada negocio tiene su semilla fija.
import { ultimosMeses } from './base.ts';

/** El último mes cerrado de los datos. */
export const HASTA = '2026-11';
/** Meses que el SII tiene del negocio (Fapro entrega unos 28). */
const MESES_SII = 24;
/** UF promedio de 2025, para la categoría del SII. */
const UF_2025 = 39_000;

export type Medio = 'efectivo' | 'debito' | 'credito' | 'transferencia';

export interface SocioPrueba {
  /** `12345678-5`. */
  rut: string;
  nombres: string | null;
  paterno: string | null;
  materno: string | null;
  /** Solo si el socio es una empresa. */
  razonSocial: string | null;
  porcentaje: number;
  /** `AAAA-MM-DD`. */
  desde: string;
  capital: number;
}

export interface MesPrueba {
  mes: string;
  /** El negocio ya usaba HiGestio ese mes (si no, solo existe en el SII). */
  enHiGestio: boolean;
  /** Lo que registró el sistema de ventas, con IVA. */
  boleta: { ventas: number; total: number };
  factura: { ventas: number; total: number };
  /** Notas de crédito del mes, con IVA. */
  devuelto: { notas: number; total: number };
  anuladas: { ventas: number; total: number };
  /** Lo declarado al SII, con IVA. Sin ruido: boletas + facturas − devuelto = lo de HiGestio. */
  sii: { boletas: number; boletasDocs: number; facturas: number; devuelto: number; bruto: number };
  compras: { neto: number; exento: number };
}

export interface ProductoPrueba {
  nombre: string;
  precio: number;
  costo: number;
  unidad: string;
}

export interface ClienteFactura {
  rut: string;
  razonSocial: string;
  giro: string;
  /** Peso relativo en las facturas: el primero es el que más compra. */
  peso: number;
}

export interface NegocioPrueba {
  subdominio: string;
  nombre: string;
  razonSocial: string;
  rubro: 'almacen' | 'distribuidora' | 'panaderia';
  rut: string;
  giro: string;
  actividad: { codigo: string; glosa: string };
  domicilio: string;
  /** Inicio de actividades, `AAAA-MM-DD`. */
  inicio: string;
  socios: SocioPrueba[];
  /** Representante legal (es uno de los socios): con su RUT se entra en la pantalla. */
  representante: SocioPrueba;
  /** Primer mes con ventas en HiGestio. */
  usaHiGestioDesde: string;
  /** Cómo le pagan las ventas al contado, de 0 a 1. */
  medios: Record<Medio, number>;
  /** Parte de las facturas que se venden a crédito (cuenta corriente del cliente). */
  facturasACredito: number;
  ticketBoleta: number;
  ticketFactura: number;
  clientesFactura: ClienteFactura[];
  productos: ProductoPrueba[];
  /** Lo que no calza a propósito, en simple. */
  ruido: string | null;
  meses: MesPrueba[];
  categoria: { categoria: string; tramo: number; tramo_label: string; anio: number };
}

// ---------- utilidades ----------

/** Dígito verificador (módulo 11). */
export function dv(cuerpo: number): string {
  let suma = 0;
  let factor = 2;
  for (const d of String(cuerpo).split('').reverse()) {
    suma += Number(d) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const r = 11 - (suma % 11);
  return r === 11 ? '0' : r === 10 ? 'K' : String(r);
}
const rut = (cuerpo: number) => `${cuerpo}-${dv(cuerpo)}`;

function azarCon(semilla: number) {
  let s = semilla >>> 0;
  const azar = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { azar, entre: (a: number, b: number) => a + azar() * (b - a) };
}
const a10 = (x: number) => Math.round(x / 10) * 10;
const a1000 = (x: number) => Math.round(x / 1000) * 1000;

/** Venta del mes respecto del promedio: diciembre y septiembre suben, febrero baja. */
const TEMPORADA_ALMACEN = [0.94, 0.9, 0.98, 0.97, 0.99, 0.98, 1.0, 0.99, 1.12, 1.0, 1.01, 1.22];
const TEMPORADA_OBRA = [1.08, 0.92, 1.05, 1.0, 0.92, 0.85, 0.84, 0.9, 0.97, 1.1, 1.14, 1.12];
const TEMPORADA_PANADERIA = [0.96, 0.92, 1.0, 0.98, 1.0, 1.02, 1.03, 1.0, 1.15, 0.99, 1.0, 1.3];

interface Receta {
  base: Omit<NegocioPrueba, 'meses' | 'categoria' | 'representante'> & { representante: number };
  semilla: number;
  /** Venta mensual promedio con IVA, al principio de los 24 meses. */
  ventaMes: number;
  /** Crecimiento por mes. */
  crecimiento: number;
  temporada: number[];
  parteBoleta: number;
  devolucion: number;
  compras: number;
  /** Meses en que el SII tiene más que HiGestio, y cuánto más (1,25 = 25 %). */
  ruidoMeses?: Record<string, number>;
}

const persona = (cuerpo: number, nombres: string, paterno: string, materno: string, porcentaje: number, desde: string, capital: number): SocioPrueba => ({
  rut: rut(cuerpo), nombres, paterno, materno, razonSocial: null, porcentaje, desde, capital,
});

const RECETAS: Receta[] = [
  {
    semilla: 20261201,
    ventaMes: 7_900_000,
    crecimiento: 0.006,
    temporada: TEMPORADA_ALMACEN,
    parteBoleta: 0.91,
    devolucion: 0.004,
    compras: 0.68,
    base: {
      subdominio: 'almacenlastresmarias',
      nombre: 'Almacén Las Tres Marías',
      razonSocial: 'COMERCIAL LAS TRES MARIAS SPA',
      rubro: 'almacen',
      rut: rut(77_910_234),
      giro: 'ALMACEN DE ABARROTES',
      actividad: { codigo: '472101', glosa: 'VENTA AL POR MENOR DE ALIMENTOS EN COMERCIOS ESPECIALIZADOS (ALMACENES PEQUENOS Y MINIMARKET)' },
      domicilio: 'PASAJE INVENTADO 456, SAN PEDRO DE LA PAZ, CONCEPCION',
      inicio: '2019-04-15',
      socios: [
        persona(15_432_871, 'AMARANTA', 'QUIROZ', 'BELMAR', 60, '2019-04-15', 6_000_000),
        persona(16_208_354, 'TEODORO', 'QUIROZ', 'BELMAR', 40, '2019-04-15', 4_000_000),
      ],
      representante: 0,
      usaHiGestioDesde: '2025-10',
      medios: { efectivo: 0.38, debito: 0.44, credito: 0.12, transferencia: 0.06 },
      facturasACredito: 0,
      ticketBoleta: 9_400,
      ticketFactura: 92_000,
      clientesFactura: [
        { rut: rut(76_990_112), razonSocial: 'CASINO ESCOLAR LOS AROMOS LTDA', giro: 'SERVICIOS DE ALIMENTACION', peso: 3 },
        { rut: rut(77_004_215), razonSocial: 'HOSTAL PUERTA SUR SPA', giro: 'HOSPEDAJE', peso: 2 },
        { rut: rut(76_881_043), razonSocial: 'TALLER MECANICO EL CRUCE SPA', giro: 'REPARACION DE VEHICULOS', peso: 1 },
        { rut: rut(77_120_576), razonSocial: 'JARDIN INFANTIL PEQUENOS PASOS SPA', giro: 'EDUCACION PREESCOLAR', peso: 1 },
      ],
      productos: [
        { nombre: 'Pan amasado (kg)', precio: 2_400, costo: 1_500, unidad: 'kg' },
        { nombre: 'Leche entera 1 L', precio: 1_290, costo: 950, unidad: 'un' },
        { nombre: 'Arroz grado 2, 1 kg', precio: 1_590, costo: 1_150, unidad: 'un' },
        { nombre: 'Azúcar 1 kg', precio: 1_390, costo: 1_020, unidad: 'un' },
        { nombre: 'Aceite maravilla 900 cc', precio: 2_990, costo: 2_250, unidad: 'un' },
        { nombre: 'Fideos spaghetti 400 g', precio: 990, costo: 690, unidad: 'un' },
        { nombre: 'Huevos (docena)', precio: 3_600, costo: 2_700, unidad: 'un' },
        { nombre: 'Bebida cola 1,5 L', precio: 1_990, costo: 1_350, unidad: 'un' },
        { nombre: 'Detergente en polvo 1 kg', precio: 3_490, costo: 2_500, unidad: 'un' },
        { nombre: 'Papel higiénico 4 rollos', precio: 2_890, costo: 2_050, unidad: 'un' },
        { nombre: 'Café instantáneo 170 g', precio: 4_990, costo: 3_600, unidad: 'un' },
        { nombre: 'Té 100 bolsitas', precio: 2_490, costo: 1_700, unidad: 'un' },
        { nombre: 'Atún lomitos 160 g', precio: 1_890, costo: 1_300, unidad: 'un' },
        { nombre: 'Yogur 1 L', precio: 1_990, costo: 1_400, unidad: 'un' },
        { nombre: 'Mantequilla 250 g', precio: 2_590, costo: 1_900, unidad: 'un' },
        { nombre: 'Queso gauda (kg)', precio: 9_990, costo: 7_300, unidad: 'kg' },
        { nombre: 'Jamón de pavo (kg)', precio: 8_990, costo: 6_400, unidad: 'kg' },
        { nombre: 'Galletas de vino', precio: 1_090, costo: 720, unidad: 'un' },
      ],
      ruido: null,
    },
  },
  {
    semilla: 20261202,
    ventaMes: 13_200_000,
    crecimiento: 0.004,
    temporada: TEMPORADA_OBRA,
    parteBoleta: 0.43,
    devolucion: 0.016,
    compras: 0.74,
    base: {
      subdominio: 'distribuidoraelperno',
      nombre: 'Distribuidora El Perno',
      razonSocial: 'DISTRIBUIDORA EL PERNO SPA',
      rubro: 'distribuidora',
      rut: rut(77_920_345),
      giro: 'FERRETERIA Y MATERIALES DE CONSTRUCCION',
      actividad: { codigo: '475201', glosa: 'VENTA AL POR MENOR DE ARTICULOS DE FERRETERIA Y MATERIALES DE CONSTRUCCION' },
      domicilio: 'AVENIDA FICTICIA 2890, CHIGUAYANTE, CONCEPCION',
      inicio: '2016-08-01',
      socios: [
        persona(13_877_612, 'FERMIN', 'ACHURRA', 'LILLO', 50, '2016-08-01', 10_000_000),
        persona(14_390_258, 'SOLANGE', 'VIDAURRE', 'TAPIA', 35, '2016-08-01', 7_000_000),
        {
          rut: rut(76_745_309), nombres: null, paterno: null, materno: null, razonSocial: 'INVERSIONES OCARANZA RIQUELME LTDA',
          porcentaje: 15, desde: '2021-02-10', capital: 3_000_000,
        },
      ],
      representante: 0,
      usaHiGestioDesde: '2025-12',
      medios: { efectivo: 0.14, debito: 0.28, credito: 0.18, transferencia: 0.4 },
      facturasACredito: 0.3,
      ticketBoleta: 17_500,
      ticketFactura: 236_000,
      clientesFactura: [
        { rut: rut(76_612_874), razonSocial: 'CONSTRUCTORA BAHIA AZUL LTDA', giro: 'CONSTRUCCION DE EDIFICIOS', peso: 9 },
        { rut: rut(77_315_420), razonSocial: 'INMOBILIARIA LOMAS DEL SUR SPA', giro: 'ACTIVIDADES INMOBILIARIAS', peso: 4 },
        { rut: rut(76_502_918), razonSocial: 'MANTENCIONES INDUSTRIALES BIOBIO SPA', giro: 'MANTENCION INDUSTRIAL', peso: 3 },
        { rut: rut(77_208_663), razonSocial: 'GASFITERIA Y CLIMA DEL PACIFICO SPA', giro: 'INSTALACIONES SANITARIAS', peso: 2 },
        { rut: rut(76_955_147), razonSocial: 'COLEGIO PARTICULAR VALLE NONGUEN SPA', giro: 'EDUCACION', peso: 1 },
        { rut: rut(77_401_386), razonSocial: 'SERVICIOS ELECTRICOS RAYO SPA', giro: 'INSTALACIONES ELECTRICAS', peso: 2 },
      ],
      productos: [
        { nombre: 'Cemento 25 kg', precio: 5_990, costo: 4_700, unidad: 'un' },
        { nombre: 'Fierro estriado 8 mm x 6 m', precio: 4_490, costo: 3_400, unidad: 'un' },
        { nombre: 'Clavo corriente 2" (kg)', precio: 2_290, costo: 1_600, unidad: 'kg' },
        { nombre: 'Tornillo volcanita, caja 100', precio: 3_990, costo: 2_700, unidad: 'un' },
        { nombre: 'Plancha volcanita 10 mm', precio: 8_990, costo: 6_900, unidad: 'un' },
        { nombre: 'Pintura látex (galón)', precio: 17_990, costo: 12_800, unidad: 'un' },
        { nombre: 'Brocha 3"', precio: 2_490, costo: 1_500, unidad: 'un' },
        { nombre: 'Rodillo antigota', precio: 4_990, costo: 3_100, unidad: 'un' },
        { nombre: 'Cerámica de piso (m2)', precio: 8_490, costo: 6_100, unidad: 'm2' },
        { nombre: 'Adhesivo cerámico 25 kg', precio: 7_990, costo: 5_800, unidad: 'un' },
        { nombre: 'Tubo PVC 110 mm x 6 m', precio: 12_990, costo: 9_400, unidad: 'un' },
        { nombre: 'Cable 2,5 mm, rollo 100 m', precio: 39_990, costo: 30_500, unidad: 'un' },
        { nombre: 'Taladro percutor 650 W', precio: 49_990, costo: 36_000, unidad: 'un' },
        { nombre: 'Guantes de trabajo', precio: 2_990, costo: 1_800, unidad: 'un' },
        { nombre: 'Silicona neutra 280 ml', precio: 3_490, costo: 2_300, unidad: 'un' },
        { nombre: 'Pino dimensionado 2x4 x 3,2 m', precio: 4_290, costo: 3_200, unidad: 'un' },
      ],
      ruido: 'Un cliente (una constructora) se lleva cerca de un quinto de lo vendido, y casi un tercio de las facturas se vende a crédito.',
    },
  },
  {
    semilla: 20261203,
    ventaMes: 4_700_000,
    crecimiento: 0.007,
    temporada: TEMPORADA_PANADERIA,
    parteBoleta: 0.96,
    devolucion: 0.002,
    compras: 0.52,
    // Sin ruido desde el 06-12 (Danilo: "que este análisis financiero salga super bien"): la panadería es el caso
    // ordenado de la demo. Lo único que se pregunta es septiembre, que sube por las Fiestas Patrias.
    base: {
      subdominio: 'panaderiaelmolino',
      nombre: 'Panadería El Molino',
      razonSocial: 'PANADERIA Y CAFETERIA EL MOLINO SPA',
      rubro: 'panaderia',
      rut: rut(77_930_456),
      giro: 'PANADERIA Y CAFETERIA',
      actividad: { codigo: '107100', glosa: 'ELABORACION DE PRODUCTOS DE PANADERIA Y PASTELERIA' },
      domicilio: 'CALLE IMAGINARIA 77, TOME, CONCEPCION',
      inicio: '2021-11-02',
      socios: [persona(17_605_942, 'BALTAZAR', 'OCARANZA', 'RIQUELME', 100, '2021-11-02', 5_000_000)],
      representante: 0,
      usaHiGestioDesde: '2025-08',
      medios: { efectivo: 0.3, debito: 0.52, credito: 0.14, transferencia: 0.04 },
      facturasACredito: 0,
      ticketBoleta: 5_300,
      ticketFactura: 58_000,
      clientesFactura: [
        { rut: rut(77_052_731), razonSocial: 'OFICINA CONTABLE TOME LTDA', giro: 'SERVICIOS CONTABLES', peso: 2 },
        { rut: rut(76_843_590), razonSocial: 'CENTRO MEDICO COSTA SPA', giro: 'SERVICIOS DE SALUD', peso: 2 },
        { rut: rut(77_266_108), razonSocial: 'EVENTOS Y BANQUETES LA CALETA SPA', giro: 'SERVICIOS DE EVENTOS', peso: 1 },
      ],
      productos: [
        { nombre: 'Marraqueta (kg)', precio: 2_290, costo: 1_100, unidad: 'kg' },
        { nombre: 'Hallulla (kg)', precio: 2_290, costo: 1_100, unidad: 'kg' },
        { nombre: 'Pan amasado (kg)', precio: 2_590, costo: 1_300, unidad: 'kg' },
        { nombre: 'Café americano', precio: 1_900, costo: 500, unidad: 'un' },
        { nombre: 'Cappuccino', precio: 2_800, costo: 800, unidad: 'un' },
        { nombre: 'Té', precio: 1_200, costo: 250, unidad: 'un' },
        { nombre: 'Empanada de pino', precio: 2_500, costo: 1_200, unidad: 'un' },
        { nombre: 'Kuchen (trozo)', precio: 2_200, costo: 900, unidad: 'un' },
        { nombre: 'Torta (trozo)', precio: 2_900, costo: 1_200, unidad: 'un' },
        { nombre: 'Sándwich ave palta', precio: 3_900, costo: 1_900, unidad: 'un' },
        { nombre: 'Jugo natural', precio: 2_500, costo: 900, unidad: 'un' },
        { nombre: 'Medialuna', precio: 900, costo: 350, unidad: 'un' },
        { nombre: 'Berlín', precio: 1_100, costo: 450, unidad: 'un' },
        { nombre: 'Queque', precio: 4_500, costo: 2_000, unidad: 'un' },
        { nombre: 'Galletas surtidas (kg)', precio: 6_990, costo: 3_300, unidad: 'kg' },
      ],
      ruido: null,
    },
  },
];

function categoriaSii(meses: MesPrueba[]): NegocioPrueba['categoria'] {
  const netoUf = meses.filter((m) => m.mes.startsWith('2025-')).reduce((s, m) => s + m.sii.bruto / 1.19, 0) / UF_2025;
  const tramos: [number, number, string, string][] = [
    [200, 2, 'Micro Empresa', '1er Rango Micro Empresa'],
    [600, 3, 'Micro Empresa', '2do Rango Micro Empresa'],
    [2_400, 4, 'Micro Empresa', '3er Rango Micro Empresa'],
    [5_000, 5, 'Pequeña Empresa', '1er Rango Pequeña Empresa'],
    [10_000, 6, 'Pequeña Empresa', '2do Rango Pequeña Empresa'],
    [25_000, 7, 'Pequeña Empresa', '3er Rango Pequeña Empresa'],
  ];
  const [, tramo, categoria, tramo_label] = tramos.find(([tope]) => netoUf <= tope) ?? [0, 8, 'Mediana Empresa', '1er Rango Mediana Empresa'];
  return { categoria, tramo, tramo_label, anio: 2025 };
}

function armar(r: Receta): NegocioPrueba {
  const { entre } = azarCon(r.semilla);
  const meses = ultimosMeses(HASTA, MESES_SII).map((mes, i): MesPrueba => {
    const enHiGestio = mes >= r.base.usaHiGestioDesde;
    const total = r.ventaMes * (1 + r.crecimiento) ** i * r.temporada[Number(mes.slice(5)) - 1] * entre(0.96, 1.04);
    const boletaTotal = a10(total * r.parteBoleta * entre(0.98, 1.02));
    const facturaTotal = a10(total - boletaTotal);
    const boleta = { ventas: Math.max(1, Math.round((boletaTotal / r.base.ticketBoleta) * entre(0.95, 1.05))), total: boletaTotal };
    const factura = { ventas: Math.max(1, Math.round((facturaTotal / r.base.ticketFactura) * entre(0.9, 1.1))), total: facturaTotal };
    const devueltoTotal = a10(total * r.devolucion * entre(0.5, 1.5));
    const devuelto = { notas: devueltoTotal > 0 ? Math.max(1, Math.round(devueltoTotal / (r.base.ticketFactura * 0.4))) : 0, total: devueltoTotal };
    const anuladasN = Math.floor(entre(0, 4));
    const anuladas = { ventas: anuladasN, total: anuladasN ? a10(anuladasN * r.base.ticketBoleta * entre(0.6, 1.4)) : 0 };
    const extra = r.ruidoMeses?.[mes] ?? 1;
    const boletasSii = a10(boletaTotal * extra);
    const sii = {
      boletas: boletasSii,
      boletasDocs: Math.round(boleta.ventas * extra),
      facturas: facturaTotal,
      devuelto: devueltoTotal,
      bruto: boletasSii + facturaTotal - devueltoTotal,
    };
    const netoVenta = sii.bruto / 1.19;
    const compras = { neto: a1000(netoVenta * r.compras * entre(0.92, 1.08)), exento: a1000(entre(0, 90_000)) };
    return { mes, enHiGestio, boleta, factura, devuelto, anuladas, sii, compras };
  });
  const { representante, ...base } = r.base;
  return { ...base, representante: base.socios[representante], meses, categoria: categoriaSii(meses) };
}

export const NEGOCIOS_DE_PRUEBA: NegocioPrueba[] = RECETAS.map(armar);

/** El negocio de prueba con ese RUT (`77910234-5`, con o sin puntos), si hay. */
export function negocioPorRut(rutEmpresa: string): NegocioPrueba | undefined {
  const limpio = rutEmpresa.replace(/[.\s]/g, '').toUpperCase();
  return NEGOCIOS_DE_PRUEBA.find((n) => n.rut === limpio);
}

/** Lo que la semilla de HiGestio necesita para cargar las ventas venta a venta (solo los meses en HiGestio). */
export function paraHiGestio() {
  return {
    generadoDesde: 'hack-infra-futuro/modules/senales/src/negocios-de-prueba.ts',
    hasta: HASTA,
    negocios: NEGOCIOS_DE_PRUEBA.map((n) => ({
      subdominio: n.subdominio,
      nombre: n.nombre,
      razonSocial: n.razonSocial,
      rubro: n.rubro,
      rut: n.rut,
      giro: n.giro,
      domicilio: n.domicilio,
      medios: n.medios,
      facturasACredito: n.facturasACredito,
      clientesFactura: n.clientesFactura,
      productos: n.productos,
      meses: n.meses
        .filter((m) => m.enHiGestio)
        .map(({ mes, boleta, factura, devuelto, anuladas }) => ({ mes, boleta, factura, devuelto, anuladas })),
    })),
  };
}
