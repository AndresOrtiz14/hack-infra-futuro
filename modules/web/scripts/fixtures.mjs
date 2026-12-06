// PLANTILLA: pendiente de validación de Danilo.
// Corre scripts/generar_fixtures.py con python3 o python, el que exista.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'

const script = new URL('./generar_fixtures.py', import.meta.url)
for (const py of ['python3', 'python', 'py']) {
  const r = spawnSync(py, [script.pathname.replace(/^\/([A-Za-z]:)/, '$1')], { stdio: 'inherit', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
  if (r.status === 0) process.exit(0)
  if (r.error?.code !== 'ENOENT' && r.status !== 9009) {
    // Python existe pero el modelo falló: si ya hay fixtures, se sigue con esos.
    if (existsSync(new URL('../src/fixtures/modelo/m15-p24-primera.json', import.meta.url))) {
      console.warn('No se pudo regenerar la salida del modelo; se usan los fixtures que ya estaban.')
      process.exit(0)
    }
    process.exit(r.status ?? 1)
  }
}
console.error('No encontré Python 3. Instálalo o pídele a Marco los fixtures del modelo.')
process.exit(1)
