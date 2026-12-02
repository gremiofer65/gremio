// Protección global de los campos numéricos (<input type="number">):
// el valor solo cambia por lo que se escribe con el teclado.
//  - Flechas ↑ / ↓ del teclado: no suman ni restan.
//  - Ruedita del mouse sobre un campo con foco: no cambia el número (se saca el foco y la página
//    sigue desplazándose normalmente).
//  - Las flechitas (spinners) del campo se ocultan por CSS (ver index.css).
//  - Al entrar a un campo que vale 0, se selecciona ese 0: lo que se escriba lo reemplaza
//    (evita que quede "05000" en vez de "5000").
const esCampoNumero = (el) => el && el.tagName === 'INPUT' && el.type === 'number'

export function instalarProteccionNumeros() {
  document.addEventListener(
    'keydown',
    (e) => {
      if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && esCampoNumero(e.target)) {
        e.preventDefault()
      }
    },
    true
  )

  document.addEventListener(
    'focusin',
    (e) => {
      const el = e.target
      if (esCampoNumero(el) && /^0+([.,]0*)?$/.test(el.value)) {
        // Se espera un instante: algunos navegadores ubican el cursor después del foco
        setTimeout(() => {
          if (document.activeElement === el) el.select()
        }, 0)
      }
    },
    true
  )

  document.addEventListener(
    'wheel',
    (e) => {
      const el = document.activeElement
      if (esCampoNumero(el) && (e.target === el || el.contains(e.target))) {
        el.blur()
      }
    },
    { capture: true, passive: true }
  )
}
