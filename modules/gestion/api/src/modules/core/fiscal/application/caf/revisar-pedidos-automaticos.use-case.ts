import { EventPublisher } from '@shared/application/event-publisher';
import { ErrorDeNegocio } from '@shared/error-de-negocio';
import { DIAS_DE_CONSUMO_MIRADOS } from '../../domain/entities/aviso-de-folios.entity';
import {
  FoliosDelTipo,
  foliosDisponiblesPorTipo,
  PedidoAutomaticoDeFolios,
} from '../../domain/entities/pedido-automatico-de-folios.entity';
import { PedidoAutomaticoDeFoliosRepository } from '../../domain/repositories/pedido-automatico-de-folios.repository';
import { CafRepository } from '../../domain/repositories/caf.repository';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { ConsumoDeFoliosPort } from '../../domain/ports/consumo-de-folios.port';
import { EmisionDelNegocioPort } from '../../domain/ports/emision-del-negocio.port';
import { FoliosAsignadosSinCargarException, FoliosRechazadosPorElSiiException } from '../../fiscal.exceptions';
import { SolicitarCafUseCase } from './solicitar-caf.use-case';

const MS_POR_DIA = 24 * 60 * 60 * 1000;

/** Lo que pasó con un tipo en la vuelta, para el log del proceso. Los que no tocaba no aparecen. */
export interface VueltaDelPedido {
  tipoDte: number;
  resultado: 'pedido' | 'rechazado' | 'error' | 'rango_sin_cargar' | 'pospuesto';
  /** El detalle técnico del fallo, que no va al dueño pero sí al log. */
  detalle: string | null;
}

/**
 * UNA VUELTA DEL PEDIDO AUTOMÁTICO DE FOLIOS en el negocio activo.
 *
 * Para cada tipo con el pedido activo decide con la regla
 * (`decidirPedidoAutomatico`) y, si toca pedir, se los pide al SII por el mismo
 * camino que el botón del dueño (`SolicitarCafUseCase`). Lo que no toca no le
 * habla al SII: correr esto cada hora es gratis.
 *
 * SOLO PARA EL NEGOCIO QUE EMITE DE VERDAD: con la emisión electrónica
 * encendida y un certificado vigente. El que todavía no contrató, o se le
 * venció el certificado, no tiene a nombre de quién pedir; y el aviso de
 * certificado por vencer ya le cuenta lo que le falta.
 *
 * UN RANGO QUEMADO NO SE REINTENTA. Si el SII ya asignó el rango y no quedó
 * cargado (`FoliosAsignadosSinCargarException`: no entregó el archivo, se cortó
 * la conexión después de confirmar, o no lo pudimos guardar), el pedido se
 * detiene al primer intento: mañana pediría otro rango y quemaría otro. Los
 * rechazos ANTES de asignar siguen la regla de los tres intentos.
 *
 * DOS PEDIDOS A LA VEZ, NUNCA. Antes de pedir se reclama la fila
 * (`reclamar`, un UPDATE condicional) y, ganada, se vuelve a leer y a decidir:
 * la otra vuelta pudo haber pedido y soltado justo antes. Sin esa segunda
 * lectura, dos procesos que leyeron lo mismo pedirían uno detrás del otro.
 */
export class RevisarPedidosAutomaticosUseCase {
  constructor(
    private readonly pedidos: PedidoAutomaticoDeFoliosRepository,
    private readonly cafs: CafRepository,
    private readonly consumo: ConsumoDeFoliosPort,
    private readonly emision: EmisionDelNegocioPort,
    private readonly certificados: CertificadoRepository,
    private readonly solicitarCaf: SolicitarCafUseCase,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(ahora: Date): Promise<VueltaDelPedido[]> {
    const activos = (await this.pedidos.listar()).filter((pedido) => pedido.activo && !pedido.detenido);
    if (activos.length === 0) {
      return [];
    }
    if (!(await this.emision.estaEncendida()) || (await this.certificados.vigente(ahora)) === null) {
      return [];
    }

    const disponibles = foliosDisponiblesPorTipo(await this.cafs.listar(), ahora);
    const usados = await this.consumo.foliosUsadosDesde(new Date(ahora.getTime() - DIAS_DE_CONSUMO_MIRADOS * MS_POR_DIA));

    const vuelta: VueltaDelPedido[] = [];
    for (const pedido of activos) {
      const folios: FoliosDelTipo = {
        disponibles: disponibles.get(pedido.tipoDte) ?? 0,
        usadosUltimos7Dias: usados.get(pedido.tipoDte) ?? 0,
      };
      if (pedido.decidir(folios, ahora).accion === 'nada') {
        continue;
      }
      const resultado = await this.conLaFilaTomada(pedido.tipoDte, folios, ahora);
      if (resultado !== null) {
        vuelta.push(resultado);
      }
    }
    return vuelta;
  }

  private async conLaFilaTomada(tipoDte: number, folios: FoliosDelTipo, ahora: Date): Promise<VueltaDelPedido | null> {
    if (!(await this.pedidos.reclamar(tipoDte, ahora))) {
      // Otra vuelta lo tiene: el trabajo lo hace ella.
      return null;
    }
    let registrado = false;
    try {
      const pedido = await this.pedidos.buscar(tipoDte);
      const decision = pedido?.decidir(folios, ahora);
      if (pedido === null || decision === undefined || decision.accion === 'nada') {
        return null;
      }

      let resultado: VueltaDelPedido;
      if (decision.accion === 'posponer') {
        pedido.posponer(ahora);
        resultado = { tipoDte, resultado: 'pospuesto', detalle: null };
      } else {
        resultado = await this.pedir(pedido, decision.cantidad, ahora);
      }

      await this.pedidos.registrarVuelta(pedido);
      registrado = true;
      await this.publisher.publish(pedido.pullDomainEvents());
      return resultado;
    } finally {
      if (!registrado) {
        await this.pedidos.soltar(tipoDte);
      }
    }
  }

  private async pedir(pedido: PedidoAutomaticoDeFolios, cantidad: number, ahora: Date): Promise<VueltaDelPedido> {
    try {
      const caf = await this.solicitarCaf.solicitar({ tipoDteCodigo: pedido.tipoDte, cantidad });
      pedido.registrarPedido({ desde: caf.rango.desde, hasta: caf.rango.hasta }, ahora);
      return { tipoDte: pedido.tipoDte, resultado: 'pedido', detalle: null };
    } catch (error) {
      if (error instanceof FoliosAsignadosSinCargarException) {
        // El SII ya asignó y no quedó cargado: se detiene ya, porque mañana
        // pediría otro rango. El dueño tiene que bajar este a mano.
        pedido.registrarRangoSinCargar({ rango: error.rango, motivo: error.motivo, explicacion: error.message }, ahora);
        return { tipoDte: pedido.tipoDte, resultado: 'rango_sin_cargar', detalle: error.detalleTecnico ?? error.message };
      }
      const fallo = motivoDelFallo(error);
      pedido.registrarFallo(fallo.resultado, fallo.motivo, ahora);
      return { tipoDte: pedido.tipoDte, resultado: fallo.resultado, detalle: fallo.detalle };
    }
  }
}

/**
 * EL MOTIVO, EN TEXTO PARA EL DUEÑO.
 *
 * Si el SII dijo que no, va lo que escribió el SII: suele decirle exactamente
 * qué trámite le falta. Si fue una regla nuestra (el certificado sin archivo,
 * los datos del emisor), su mensaje ya está escrito para él. Lo demás es un
 * error técnico que al dueño no le sirve leer: se le dice lo que pasó en
 * palabras simples y el detalle queda en el log.
 */
function motivoDelFallo(error: unknown): { resultado: 'rechazado' | 'error'; motivo: string; detalle: string } {
  const detalle = error instanceof Error ? error.message : String(error);
  if (error instanceof FoliosRechazadosPorElSiiException) {
    return { resultado: 'rechazado', motivo: error.motivoDelSii, detalle };
  }
  if (error instanceof ErrorDeNegocio) {
    return { resultado: 'error', motivo: error.message, detalle };
  }
  return { resultado: 'error', motivo: 'no pudimos comunicarnos con el SII', detalle };
}
