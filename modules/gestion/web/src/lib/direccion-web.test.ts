import { describe, expect, it } from 'vitest'
import { direccionWeb } from './direccion-web'

describe('direccionWeb', () => {
  it('deja pasar la pasarela y cualquier página http o https', () => {
    expect(direccionWeb('https://www.flow.cl/app/web/pay.php?token=abc')).toBe('https://www.flow.cl/app/web/pay.php?token=abc')
    expect(direccionWeb('http://localhost:5173/pago-simulado?token=x')).toBe('http://localhost:5173/pago-simulado?token=x')
  })

  it('corta lo que correría código o no es una página', () => {
    for (const valor of [
      'javascript:alert(document.cookie)',
      ' JavaScript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'blob:https://higestio.com/123',
      '/configuracion',
      '',
      null,
      undefined,
      42,
    ]) {
      expect(direccionWeb(valor), String(valor)).toBeNull()
    }
  })
})
