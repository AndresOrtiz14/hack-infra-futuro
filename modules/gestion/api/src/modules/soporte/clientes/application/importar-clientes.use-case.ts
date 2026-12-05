import { EventPublisher } from '@shared/application/event-publisher';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { Email } from '@shared/domain/value-objects/email.vo';
import { DatosContacto } from '../domain/value-objects/datos-contacto.vo';
import { Cliente } from '../domain/entities/cliente.entity';
import { ClienteRepository } from '../domain/repositories/cliente.repository';

export interface FilaImportacionCliente {
  nombre?: string;
  rut?: string | null;
  email?: string | null;
  telefono?: string | null;
  direccion?: string | null;
  razonSocial?: string | null;
  giro?: string | null;
  comuna?: string | null;
  ciudad?: string | null;
}

export interface ResultadoFilaCliente {
  fila: number;
  resultado: 'creado' | 'actualizado' | 'error';
  nombre: string;
  motivo?: string;
}

export interface ResumenImportacionClientes {
  creados: number;
  actualizados: number;
  errores: number;
  filas: ResultadoFilaCliente[];
}

export interface OpcionesImportacionClientes {
  /**
   * La vista previa: responde exactamente lo mismo que la importación de verdad
   * y no escribe nada, ni la cartera ni los eventos del buzón (O7-RN1).
   */
  simular?: boolean;
}

/**
 * Carga la cartera de clientes de una.
 *
 * Es la otra mitad del gancho de migración: un negocio que factura se trae su
 * lista de clientes, y volver a escribir cien RUT a mano es lo que hace que no
 * se cambie.
 *
 * Mismas tres reglas que la importación de productos, por los mismos motivos:
 * una fila mala no voltea el archivo, volver a subirlo no duplica nada, y
 * actualizar no pisa con vacíos lo que ya estaba cargado. Lo único distinto es
 * por qué se reconoce a cada uno: **por RUT**, que es el identificador de
 * verdad de un cliente que factura, y solo por nombre cuando la fila no trae
 * RUT. Con RUT distinto son dos clientes, aunque se llamen igual.
 */
export class ImportarClientesUseCase {
  constructor(
    private readonly clientes: ClienteRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(
    filas: FilaImportacionCliente[],
    opciones: OpcionesImportacionClientes = {},
  ): Promise<ResumenImportacionClientes> {
    const simular = opciones.simular === true;
    const existentes = await this.clientes.listar();
    const porRut = new Map<string, Cliente>();
    const porNombre = new Map<string, Cliente>();
    for (const cliente of existentes) {
      if (cliente.rut != null) porRut.set(cliente.rut.valor, cliente);
      porNombre.set(ImportarClientesUseCase.clave(cliente.nombre), cliente);
    }

    const resultados: ResultadoFilaCliente[] = [];
    for (const [indice, fila] of filas.entries()) {
      const numero = indice + 1;
      const nombre = (fila.nombre ?? '').trim();
      try {
        // El RUT se normaliza acá para poder buscarlo: viene con puntos del
        // Excel y guardado sin ellos, y comparar los strings crudos no
        // encontraría a nadie.
        const rutTexto = (fila.rut ?? '').toString().trim();
        const rut = rutTexto === '' ? null : Rut.crear(rutTexto);
        // POR NOMBRE, SOLO SI LA FILA NO TRAE RUT (29-11-2026). Antes la fila
        // con RUT que no calzaba con nadie caía a buscar por nombre: dos "Juan
        // Pérez" con RUT distinto quedaban como uno, con las deudas mezcladas.
        // Con RUT, el RUT manda: si no está, es otro cliente.
        const existente =
          rut !== null ? porRut.get(rut.valor) : porNombre.get(ImportarClientesUseCase.clave(nombre));

        if (existente !== undefined) {
          await this.actualizar(existente, fila, simular);
          resultados.push({ fila: numero, resultado: 'actualizado', nombre: existente.nombre });
          continue;
        }

        const creado = await this.crear(nombre, rut, fila, simular);
        if (creado.rut != null) porRut.set(creado.rut.valor, creado);
        porNombre.set(ImportarClientesUseCase.clave(creado.nombre), creado);
        resultados.push({ fila: numero, resultado: 'creado', nombre: creado.nombre });
      } catch (error) {
        resultados.push({
          fila: numero,
          resultado: 'error',
          nombre: nombre === '' ? '(sin nombre)' : nombre,
          motivo: error instanceof Error ? error.message : 'No se pudo cargar',
        });
      }
    }

    return {
      creados: resultados.filter((r) => r.resultado === 'creado').length,
      actualizados: resultados.filter((r) => r.resultado === 'actualizado').length,
      errores: resultados.filter((r) => r.resultado === 'error').length,
      filas: resultados,
    };
  }

  private async crear(
    nombre: string,
    rut: Rut | null,
    fila: FilaImportacionCliente,
    simular: boolean,
  ): Promise<Cliente> {
    const cliente = Cliente.crear({
      nombre,
      rut,
      datosContacto: ImportarClientesUseCase.contacto(fila),
      razonSocial: fila.razonSocial?.trim() || undefined,
      giro: fila.giro?.trim() || undefined,
      direccion: fila.direccion?.trim() || undefined,
      comuna: fila.comuna?.trim() || undefined,
      ciudad: fila.ciudad?.trim() || undefined,
    });
    await this.guardar(cliente, simular);
    return cliente;
  }

  /**
   * Solo el contacto, y solo lo que el archivo trae con valor.
   *
   * Los datos fiscales de uno que ya existe no se tocan: son los que el
   * comerciante completó a mano para poder facturarle, y un Excel de contactos
   * los borraría de un saque.
   */
  private async actualizar(cliente: Cliente, fila: FilaImportacionCliente, simular: boolean): Promise<void> {
    const nuevo = ImportarClientesUseCase.contacto(fila, cliente.datosContacto);
    cliente.actualizarContacto(nuevo);
    await this.guardar(cliente, simular);
  }

  /**
   * Simulando no se escribe NADA: ni el cliente ni sus eventos, que el
   * repositorio encola en el buzón en la misma transacción. Todo lo demás corre
   * igual, así que la vista previa dice exactamente lo que va a pasar.
   */
  private async guardar(cliente: Cliente, simular: boolean): Promise<void> {
    if (simular) {
      return;
    }
    await this.clientes.guardar(cliente);
    await this.publisher.publish(cliente.pullDomainEvents());
  }

  private static contacto(fila: FilaImportacionCliente, actual?: DatosContacto): DatosContacto {
    const email = (fila.email ?? '').trim();
    const telefono = (fila.telefono ?? '').trim();
    const direccion = (fila.direccion ?? '').trim();
    return DatosContacto.crear({
      email: email !== '' ? Email.crear(email) : (actual?.email ?? null),
      telefono: telefono !== '' ? telefono : (actual?.telefono ?? null),
      direccion: direccion !== '' ? direccion : (actual?.direccion ?? null),
    });
  }

  private static clave(nombre: string): string {
    return nombre.trim().toLowerCase().replace(/\s+/g, ' ');
  }
}
