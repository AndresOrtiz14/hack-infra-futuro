import { describe, expect, it } from 'vitest'
import { esRutaDeLaApp } from './rutas-publicas.js'

describe('esRutaDeLaApp', () => {
  it('deja pasar las rutas de la aplicacion', () => {
    for (const ruta of ['/', '/login', '/ventas', '/ventas/123', '/inventario/movimientos']) {
      expect(esRutaDeLaApp(ruta), ruta).toBe(true)
    }
  })

  // Los caminos exactos que pidio el escaneo del 6 de septiembre de 2026.
  it('corta lo que empieza con punto', () => {
    for (const ruta of [
      '/.env', '/.env.prod', '/backend/.env', '/.git/config',
      '/.aws/credentials', '/.s3cfg', '/.htpasswd',
    ]) {
      expect(esRutaDeLaApp(ruta), ruta).toBe(false)
    }
  })

  it('corta lo que parece un archivo', () => {
    for (const ruta of [
      '/wp-config.php', '/phpinfo.php', '/secrets.json', '/appsettings.json',
      '/docker-compose.yml', '/web.config', '/ServiceAccountKey.json',
    ]) {
      expect(esRutaDeLaApp(ruta), ruta).toBe(false)
    }
  })

  it('corta los intentos de salir del directorio', () => {
    expect(esRutaDeLaApp('/../package.json')).toBe(false)
    expect(esRutaDeLaApp('/assets/../../.env')).toBe(false)
  })
})
