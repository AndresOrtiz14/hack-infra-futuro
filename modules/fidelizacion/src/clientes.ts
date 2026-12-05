import { z } from 'zod';
import { enviarCorreoTarjeta } from './correo.js';
import { pool } from './db.js';
import { normalizarTelefono } from './telefono.js';
import { nuevoCodigo, nuevoToken } from './seguridad.js';

export const esquemaInscripcion = z.object({
  nombre: z.string().trim().min(1).max(80),
  telefono: z.string().transform((valor, ctx) => {
    const telefono = normalizarTelefono(valor);
    if (!telefono) {
      ctx.addIssue({ code: 'custom', message: 'Debe ser un celular chileno' });
      return z.NEVER;
    }
    return telefono;
  }),
  correo: z.email().max(120).transform((valor) => valor.toLowerCase()),
});

export type Inscripcion = z.infer<typeof esquemaInscripcion>;

export interface ClienteInscrito {
  id: string;
  nombre: string;
  codigo: string;
  correo: string;
  token_wallet: string;
}

export type ResultadoInscripcion =
  | { estado: 'creado'; cliente: ClienteInscrito; correo_enviado: boolean }
  | { estado: 'ya_registrado'; cliente: Pick<ClienteInscrito, 'nombre' | 'codigo'> };

/** Lo hace la cajera o el garzón. El cliente queda pendiente hasta aceptar en su correo. */
export async function inscribirCliente(negocio: { id: string; nombre: string }, datos: Inscripcion): Promise<ResultadoInscripcion> {
  for (let intento = 0; intento < 8; intento++) {
    try {
      const { rows } = await pool.query<ClienteInscrito>(
        `INSERT INTO clientes (negocio_id, telefono, correo, nombre, codigo, token_wallet)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, nombre, codigo, correo, token_wallet`,
        [negocio.id, datos.telefono, datos.correo, datos.nombre, nuevoCodigo(), nuevoToken()],
      );
      const cliente = rows[0]!;
      return { estado: 'creado', cliente, correo_enviado: await enviarCorreoTarjeta(negocio.nombre, cliente) };
    } catch (error: any) {
      if (error.code !== '23505') throw error;
      if (error.constraint === 'clientes_telefono') {
        const { rows } = await pool.query('SELECT nombre, codigo FROM clientes WHERE negocio_id = $1 AND telefono = $2', [negocio.id, datos.telefono]);
        return { estado: 'ya_registrado', cliente: rows[0] };
      }
      if (error.constraint !== 'clientes_id_tarjeta') throw error;
    }
  }
  throw new Error('No se encontró un ID libre');
}
