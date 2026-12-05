// Servidor MCP por stdio: lo que usa Claude Code en local (ver .mcp.json en la raíz del kit).
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { crearServidor } from './herramientas.ts';

serveStdio(crearServidor);
