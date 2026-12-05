// Catálogo de herramientas del agente. Una de cada nivel de riesgo, como ejemplo del estándar.
// Para agregar una: definir({...}) aquí y listo; el agente, el MCP, los webhooks, el gate y la auditoría la toman solos.
// En el monolito modular, cada módulo exporta sus herramientas desde su index y el núcleo las junta aquí.
import { createHash } from 'node:crypto';
import * as z from 'zod';
import { grabadoOReal } from '../fixtures.ts';
import { anular, crearCobro } from '../payku.ts';
import { definir, type Herramienta } from './tipos.ts';

const LIMITE_COBRO = Number(process.env.LIMITE_COBRO_CLP ?? 100_000);
const pesos = (n: number) => '$' + n.toLocaleString('es-CL');

export const HERRAMIENTAS: Herramienta[] = [
  definir({
    nombre: 'indicadores_economicos',
    descripcion: 'Valores de hoy de la UF, UTM y dólar en Chile. Úsala para convertir montos entre pesos, UF y UTM o cuando pregunten cuánto vale la UF.',
    riesgo: 'lectura',
    source: 'mindicador',
    inputSchema: z.object({}),
    timeoutMs: 8_000,
    run: async (_args, { signal, mock }) => {
      type Indicador = { valor: number; fecha: string };
      const d = await grabadoOReal('indicadores_economicos/hoy', mock, async () =>
        (await (await fetch('https://mindicador.cl/api', { signal })).json()) as Record<string, Indicador>);
      return {
        texto: `UF ${pesos(d.uf.valor)} · UTM ${pesos(d.utm.valor)} · Dólar ${pesos(d.dolar.valor)} (fuente mindicador.cl, ${d.uf.fecha.slice(0, 10)}${mock ? ', respuesta grabada' : ''})`,
        data: { uf: d.uf.valor, utm: d.utm.valor, dolar: d.dolar.valor, fecha: d.uf.fecha.slice(0, 10) },
      };
    },
  }),

  definir({
    nombre: 'crear_link_de_pago',
    descripcion: 'Crea un cobro en Payku y devuelve el link de pago para enviárselo a la persona. Úsala solo después de que la persona confirmó el monto y el motivo. Nunca pidas datos de tarjeta.',
    riesgo: 'escritura',
    source: 'payku',
    inputSchema: z.object({
      email: z.string().email().describe('Correo de quien paga, ej. "rosa@ejemplo.cl"'),
      monto: z.number().int().positive().describe('Monto entero en pesos chilenos, sin puntos. Ej: 25000'),
      motivo: z.string().min(3).max(200).describe('Qué se cobra, ej. "Abono limpieza de vidrios 12-12"'),
    }),
    sobreLimite: (a) => (a.monto > LIMITE_COBRO ? `monto sobre el límite de ${pesos(LIMITE_COBRO)}` : null),
    idempotencia: (a, ctx) => `cobro:${ctx.sessionId}:${a.email}:${a.monto}:${a.motivo}`,
    run: async (a, ctx) => {
      // Orden determinística: si el agente reintenta tras un corte, Payku recibe la misma orden.
      const orden = createHash('sha256').update(`${ctx.sessionId}:${a.email}:${a.monto}:${a.motivo}`).digest('hex').slice(0, 20);
      const c = await crearCobro({ email: a.email, orden, asunto: a.motivo, monto: a.monto }, ctx.mock, ctx.signal);
      return { texto: `Link de pago por ${pesos(a.monto)}${c.mock ? ' (MOCK, no se cobró)' : ''}: ${c.url}`, data: { ...c, orden }, source: c.mock ? 'mock' : 'payku' };
    },
  }),

  definir({
    nombre: 'anular_cobro',
    descripcion: 'Anula (devuelve) un cobro ya pagado en Payku. Es irreversible: siempre queda pendiente hasta que un encargado lo apruebe. Úsala solo si la persona pide explícitamente la devolución.',
    riesgo: 'irreversible',
    source: 'payku',
    inputSchema: z.object({
      id_transaccion: z.string().min(5).describe('Id de la transacción de Payku, ej. "trx3b4d77b43acd9a720"'),
      monto: z.number().int().positive().describe('Monto a devolver en pesos, entero'),
      motivo: z.string().min(3).max(200).describe('Por qué se anula, en palabras de la persona'),
    }),
    idempotencia: (a) => `anular:${a.id_transaccion}`, // una transacción se anula una sola vez
    run: async (a, ctx) => {
      const r = await anular({ id: a.id_transaccion, monto: a.monto, motivo: a.motivo }, ctx.mock, ctx.signal);
      return { texto: `Anulación de ${pesos(a.monto)} enviada a Payku${r.mock ? ' (MOCK)' : ''}.`, data: r, source: r.mock ? 'mock' : 'payku' };
    },
  }),
];

export const buscarHerramienta = (nombre: string) => HERRAMIENTAS.find((h) => h.nombre === nombre);
