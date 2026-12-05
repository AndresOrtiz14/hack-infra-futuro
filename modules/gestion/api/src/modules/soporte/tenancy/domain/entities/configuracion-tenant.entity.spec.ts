import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ConfiguracionTenant } from './configuracion-tenant.entity';
import { ColorHex } from '../value-objects/color-hex.vo';
import { Rubro } from '../value-objects/rubro.vo';
import { TerminoVacioException, TopeDeDescuentoInvalidoException } from '../../tenancy.exceptions';
import { CATALOGO_MODULOS } from '@shared/domain/catalogo-modulos';

function crearConfig(rubro: Rubro = Rubro.ALMACEN): ConfiguracionTenant {
  return ConfiguracionTenant.crear(UniqueEntityId.desde('tenant-1'), rubro);
}

describe('ConfiguracionTenant (agregado, 1 por tenant)', () => {
  describe('creación desde el preset del rubro', () => {
    it('nace con el preset del almacén, con stock y sin SII, logo ni eventos', () => {
      const config = crearConfig();
      expect(config.terminologia).toEqual({
        terminoProducto: 'Producto',
        terminoUnidad: 'Unidad',
        terminoCliente: 'Cliente',
        terminoVenta: 'Venta',
        terminoRemito: 'Guía de despacho',
      });
      expect(config.colorPrimario.valor).toBe('#1E8E5A');
      expect(config.colorSecundario.valor).toBe('#43D188');
      expect(config.modulos).toEqual({
        stockActivo: true,
        usaRemitos: false,
        usaProduccion: false,
        emiteConSii: false,
      });
      expect(config.logo).toBeNull();
      expect(config.domainEvents).toHaveLength(0);
    });

    it('RN-15: la moneda es CLP fija', () => {
      expect(crearConfig().moneda).toBe('CLP');
      expect(crearConfig(Rubro.PANADERIA).moneda).toBe('CLP');
    });

    it('nace con el preset del rubro pedido (mayorista: guía de reparto, stock y guías)', () => {
      const config = crearConfig(Rubro.DISTRIBUIDORA);
      expect(config.rubro.equals(Rubro.DISTRIBUIDORA)).toBe(true);
      expect(config.terminologia.terminoRemito).toBe('Guía de reparto');
      expect(config.modulos.stockActivo).toBe(true);
      expect(config.modulos.usaRemitos).toBe(true);
      expect(config.modulos.usaProduccion).toBe(false);
      expect(config.colorPrimario.valor).toBe('#1F4E79');
    });

    it('la palabra de la unidad es "Unidad" en todos los rubros', () => {
      // Cada producto ya dice si es kilo, litro o ml (24-10-2026).
      for (const rubro of [Rubro.ALMACEN, Rubro.BOTILLERIA, Rubro.PANADERIA, Rubro.DISTRIBUIDORA]) {
        expect(crearConfig(rubro).terminologia.terminoUnidad).toBe('Unidad');
      }
    });

    it('la caja nace simple', () => {
      expect(crearConfig().cajaConBanco).toBe(false);
    });
  });

  describe('RN-13: aplicarPresetRubro (base + rubro)', () => {
    it('panaderia → botilleria no arrastra lo de la panadería', () => {
      const config = crearConfig(Rubro.PANADERIA);
      config.aplicarPresetRubro(Rubro.BOTILLERIA);

      expect(config.rubro.equals(Rubro.BOTILLERIA)).toBe(true);
      expect(config.terminologia.terminoProducto).toBe('Producto');
      expect(config.terminologia.terminoCliente).toBe('Cliente');
      expect(config.terminologia.terminoVenta).toBe('Venta');
      expect(config.terminologia.terminoUnidad).toBe('Unidad');
      expect(config.colorPrimario.valor).toBe('#8E2D4D');
      expect(config.modulos.usaProduccion).toBe(false); // la panadería lo tenía en true
    });

    it('conserva emiteConSii y logo al reaplicar preset (no son del preset)', () => {
      const config = crearConfig(Rubro.DISTRIBUIDORA);
      config.actualizarModulos({ emiteConSii: true });
      config.asignarLogo('logos/tenant-1.png');

      config.aplicarPresetRubro(Rubro.ALMACEN);

      expect(config.modulos.emiteConSii).toBe(true);
      expect(config.logo).toBe('logos/tenant-1.png');
      expect(config.modulos.usaRemitos).toBe(false); // pisado por el preset almacen
    });
  });

  describe('la caja simple o con banco y tarjetas', () => {
    it('es un ajuste, no un módulo: se cambia y se lee', () => {
      const config = crearConfig();
      config.definirCajaConBanco(true);
      expect(config.cajaConBanco).toBe(true);
      expect(config.modulosActivos).not.toContain('caja_completa');
      config.definirCajaConBanco(false);
      expect(config.cajaConBanco).toBe(false);
    });
  });

  describe('RN-14: pulido por cliente (Capa 4)', () => {
    it('actualizarTerminologia cambia solo lo pedido y recorta espacios', () => {
      const config = crearConfig();
      config.actualizarTerminologia({ terminoProducto: '  Artículo  ' });
      expect(config.terminologia.terminoProducto).toBe('Artículo');
      expect(config.terminologia.terminoUnidad).toBe('Unidad'); // intacto
    });

    it('rechaza términos vacíos', () => {
      const config = crearConfig();
      expect(() => config.actualizarTerminologia({ terminoVenta: '' })).toThrow(
        TerminoVacioException,
      );
      expect(() => config.actualizarTerminologia({ terminoCliente: '   ' })).toThrow(
        TerminoVacioException,
      );
    });

    it('actualizarColores acepta ColorHex ya validados (RN-12)', () => {
      const config = crearConfig();
      config.actualizarColores(ColorHex.crear('#123abc'), ColorHex.crear('#DEF456'));
      expect(config.colorPrimario.valor).toBe('#123ABC');
      expect(config.colorSecundario.valor).toBe('#DEF456');
    });

    it('asignarLogo guarda la ruta y vacío la limpia a null', () => {
      const config = crearConfig();
      config.asignarLogo('logos/mi-logo.svg');
      expect(config.logo).toBe('logos/mi-logo.svg');
      config.asignarLogo('   ');
      expect(config.logo).toBeNull();
    });
  });

  describe('desdePersistencia', () => {
    it('rehidrata sin eventos', () => {
      const original = crearConfig(Rubro.ALMACEN);
      const rehidratada = ConfiguracionTenant.desdePersistencia(
        {
          tenantId: original.tenantId,
          rubro: original.rubro,
          terminologia: { ...original.terminologia },
          colorPrimario: original.colorPrimario,
          colorSecundario: original.colorSecundario,
          modulosActivos: original.modulosActivos,
          logo: null,
          datosNegocio: { ...original.datosNegocio },
          moneda: 'CLP',
          circuitoDespacho: 'al_entregar',
        formatoBalanza: null,
        prefijoBalanza: 2,
    elCostoLoActualizaLaCompra: true,
        },
        UniqueEntityId.desde('config-1'),
      );
      expect(rehidratada.id.toString()).toBe('config-1');
      expect(rehidratada.terminologia.terminoUnidad).toBe('Unidad');
      expect(rehidratada.domainEvents).toHaveLength(0);
    });
  });

  /**
   * LOS CUATRO INTERRUPTORES VIEJOS YA NO SON UN DATO: SALEN DE LA LISTA.
   *
   * Eran una copia guardada aparte que el agregado reescribía en cada cambio,
   * así que decían la verdad solo si la configuración se había vuelto a guardar
   * después de mover los módulos. Ahora se calculan al momento de leerlos.
   */
  describe('los interruptores viejos se calculan de los módulos activos', () => {
    it('la fila que trae la copia vieja contradiciendo la lista muestra la lista', () => {
      const original = crearConfig(Rubro.ALMACEN);
      // Una fila a la que le cambiaron la lista en la base (una migración, un
      // arreglo de soporte) y que nadie volvió a guardar por el sistema: la
      // copia quedó diciendo que el negocio lleva stock, reparte con guía,
      // produce y emite con el SII, y la lista dice que no.
      const fila = {
        tenantId: original.tenantId,
        rubro: original.rubro,
        terminologia: { ...original.terminologia },
        colorPrimario: original.colorPrimario,
        colorSecundario: original.colorSecundario,
        modulos: { stockActivo: true, usaRemitos: true, usaProduccion: true, emiteConSii: true },
        modulosActivos: ['dashboard', 'ventas', 'config'],
        logo: null,
        datosNegocio: { ...original.datosNegocio },
        moneda: 'CLP',
        circuitoDespacho: 'al_entregar' as const,
        formatoBalanza: null,
        prefijoBalanza: 2 as const,
        elCostoLoActualizaLaCompra: true,
      };

      const config = ConfiguracionTenant.desdePersistencia(fila, UniqueEntityId.desde('config-1'));

      expect(config.modulos).toEqual({
        stockActivo: false,
        usaRemitos: false,
        usaProduccion: false,
        emiteConSii: false,
      });

      // Y encender el módulo mueve el interruptor en el acto, sin guardar nada:
      // el Resumen dice "Facturación al día con el SII" por `emiteConSii`, y eso
      // tiene que significar exactamente "el módulo fiscal está encendido".
      config.definirModulosActivos([...config.modulosActivos, 'inventario', 'fiscal']);

      expect(config.modulos.stockActivo).toBe(true);
      expect(config.modulos.emiteConSii).toBe(true);
    });
  });

  /**
   * EL PUENTE entre el rubro y sus módulos.
   *
   * Lo que se protege: que elegir un rubro al registrarse ENCIENDA sus módulos.
   * Antes daba el color y el vocabulario pero los dejaba apagados, así que el
   * rubro con más trabajo construido era el que llegaba más vacío.
   */
  describe('el rubro enciende sus módulos', () => {
    it('una botillería nace con los envases, y sin nada del alcohol', () => {
      const config = ConfiguracionTenant.crear(
        UniqueEntityId.crear(),
        Rubro.BOTILLERIA,
        'inicio',
      );

      expect(config.modulosActivos).toContain('envases_retornables');
      expect(config.modulosActivos).not.toContain('restriccion_alcohol');
      expect(config.modulosActivos).toEqual(
        expect.arrayContaining(['ventas', 'clientes', 'inventario', 'tesoreria', 'config']),
      );
    });

    it('las claves viejas que llegan al definir los módulos se guardan con las de hoy', () => {
      // Un navegador con el front de antes abierto manda `merma`, `rutas` o
      // `notas_debito`: no puede perderse lo que el comerciante dejó marcado.
      const config = ConfiguracionTenant.crear(UniqueEntityId.crear(), Rubro.ALMACEN, 'inicio');
      config.definirModulosActivos(['ventas', 'clientes', 'notas_debito', 'rutas', 'merma', 'caja_completa']);

      expect(config.modulosActivos).toEqual(
        expect.arrayContaining(['notas_credito', 'pedidos', 'inventario']),
      );
      for (const vieja of ['notas_debito', 'rutas', 'merma', 'caja_completa']) {
        expect(config.modulosActivos).not.toContain(vieja);
      }
    });

    it('lo que no se apaga queda encendido aunque la pantalla no lo mande', () => {
      const config = ConfiguracionTenant.crear(UniqueEntityId.crear(), Rubro.ALMACEN, 'inicio');
      config.definirModulosActivos(['clientes']);
      expect(config.modulosActivos).toEqual(expect.arrayContaining(['ventas', 'dashboard', 'config', 'auditoria']));
    });

    it('una panadería nace con la producción, las recetas y los encargos', () => {
      const config = ConfiguracionTenant.crear(
        UniqueEntityId.crear(),
        Rubro.PANADERIA,
        'inicio',
      );

      expect(config.modulosActivos).toEqual(
        expect.arrayContaining(['produccion', 'recetas', 'encargos']),
      );
    });

    it('la botillería nace también con la bitácora, y con los Clientes que piden sus Pedidos', () => {
      const config = ConfiguracionTenant.crear(UniqueEntityId.crear(), Rubro.BOTILLERIA, 'inicio');

      expect(config.modulosActivos).toEqual(
        expect.arrayContaining(['envases_retornables', 'auditoria', 'ventas', 'tesoreria', 'config', 'pedidos', 'clientes']),
      );
    });

    it('un almacén no recibe lo de la panadería', () => {
      const config = ConfiguracionTenant.crear(UniqueEntityId.crear(), Rubro.ALMACEN, 'inicio');

      expect(config.modulosActivos).not.toContain('produccion');
      expect(config.modulosActivos).not.toContain('recetas');
    });

    it('una panadería recibe producción, recetas, encargos y reparto', () => {
      const config = ConfiguracionTenant.crear(
        UniqueEntityId.crear(),
        Rubro.PANADERIA,
        'inicio',
      );

      expect(config.modulosActivos).toEqual(
        expect.arrayContaining(['produccion', 'recetas', 'encargos', 'pedidos', 'inventario']),
      );
    });

    it('cambiar de rubro trae los módulos del rubro NUEVO', () => {
      const config = ConfiguracionTenant.crear(UniqueEntityId.crear(), Rubro.PANADERIA, 'inicio');
      expect(config.modulosActivos).toContain('produccion');

      config.aplicarPresetRubro(Rubro.BOTILLERIA, 'inicio');

      expect(config.modulosActivos).toContain('envases_retornables');
      // Y se lleva los del rubro viejo: ya no es una panadería.
      expect(config.modulosActivos).not.toContain('produccion');
    });

    it('una panadería nace con la Producción del día encendida de verdad', () => {
      const config = ConfiguracionTenant.crear(UniqueEntityId.crear(), Rubro.PANADERIA, 'inicio');

      expect(config.modulosActivos).toContain('produccion');
      expect(config.modulos.usaProduccion).toBe(true);
    });

    it('el plan nace con Reportes, lo del contador, la bitácora y lo que hace falta para atender', () => {
      // Y nacen ENCENDIDOS: dejárselos apagados al que los paga repite el error
      // del rubro que llegaba vacío, porque nadie va a Configuración a buscar
      // algo que no sabe que existe.
      const config = ConfiguracionTenant.crear(UniqueEntityId.crear(), Rubro.ALMACEN, 'inicio');

      expect(config.modulosActivos).toEqual(
        expect.arrayContaining(['reportes', 'libro_iva', 'auditoria', 'ventas', 'clientes', 'inventario', 'tesoreria', 'config']),
      );
    });

    it('ningún negocio nace con la caja con banco: la simple es para todos', () => {
      // El que necesita varias cuentas o conciliar la tarjeta la cambia. De
      // entrada, abrir, sacar plata y cerrar.
      for (const [rubro, plan] of [
        [Rubro.ALMACEN, 'inicio'],
        [Rubro.ALMACEN, 'pro'],
        [Rubro.PANADERIA, 'pro'],
      ] as const) {
        const config = ConfiguracionTenant.crear(UniqueEntityId.crear(), rubro, plan);
        expect(config.modulosActivos).toContain('tesoreria');
        expect(config.cajaConBanco).toBe(false);
      }
    });

    it('ningún negocio nace diciendo que ya emite al SII', () => {
      // `emiteConSii` es el flag que el Resumen lee para el cartel "Facturación
      // al día con el SII". Un negocio recién dado de alta no tiene CAF ni
      // certificado: encenderlo sería mentirle en la primera pantalla que ve.
      const config = ConfiguracionTenant.crear(UniqueEntityId.crear(), Rubro.ALMACEN, 'inicio');

      expect(config.modulos.emiteConSii).toBe(false);
      expect(config.modulosActivos).not.toContain('fiscal');
    });

    it('los módulos vienen con sus dependencias cerradas', () => {
      // El reparto no sirve sin clientes: encender uno sin el otro dejaría una
      // pantalla a medio funcionar.
      const config = ConfiguracionTenant.crear(
        UniqueEntityId.crear(),
        Rubro.PANADERIA,
        'inicio',
      );

      for (const clave of config.modulosActivos) {
        const modulo = CATALOGO_MODULOS.find((m) => m.clave === clave);
        for (const requerido of modulo?.requiere ?? []) {
          expect(config.modulosActivos).toContain(requerido);
        }
      }
    });
  });

  describe('el tope del descuento a mano', () => {
    it('nace en 20%: más que eso pide la clave de un administrador', () => {
      expect(crearConfig().topeDescuentoManual).toBe(20);
    });

    it('se cambia, se saca, y no acepta lo que no es un porcentaje', () => {
      const config = crearConfig();
      config.definirTopeDescuentoManual(35);
      expect(config.topeDescuentoManual).toBe(35);
      config.definirTopeDescuentoManual(null);
      expect(config.topeDescuentoManual).toBeNull();
      expect(() => config.definirTopeDescuentoManual(0)).toThrow(TopeDeDescuentoInvalidoException);
      expect(() => config.definirTopeDescuentoManual(120)).toThrow(TopeDeDescuentoInvalidoException);
      expect(() => config.definirTopeDescuentoManual(12.5)).toThrow(TopeDeDescuentoInvalidoException);
    });
  });

  describe('la etiqueta de la balanza', () => {
    it('nace apagada y, al encenderla, espera dos dígitos fijos, como sale de fábrica', () => {
      const config = crearConfig();
      expect(config.formatoBalanza).toBeNull();
      expect(config.prefijoBalanza).toBe(2);
    });

    it('guarda el formato y la forma de empezar juntos', () => {
      const config = crearConfig();
      config.definirFormatoBalanza('precio', 1);
      expect(config.formatoBalanza).toBe('precio');
      expect(config.prefijoBalanza).toBe(1);
    });

    it('el front viejo manda solo el formato, y la forma que estaba no se pisa', () => {
      const config = crearConfig();
      config.definirFormatoBalanza('peso', 1);
      config.definirFormatoBalanza('precio');
      expect(config.prefijoBalanza).toBe(1);
    });
  });
});
