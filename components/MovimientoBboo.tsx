'use client'

import { useEffect, useRef } from 'react'

// El formulario muestra valores sugeridos (plan contratado, SIM, etc.) que
// todavía pueden estar vacíos en la gestión. No persistirlos al guardar solo PIN.
export default function MovimientoBboo() {
  const indicador = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const input = indicador.current
    const form = input?.form
    if (!form || !input) return
    const campos = () => JSON.stringify(Array.from(new FormData(form).entries())
      .filter(([k]) => k !== input.name && k !== 'pin_lnva_nro' && !k.startsWith('$ACTION')))
    const inicial = campos()
    const comparar = () => { input.value = campos() === inicial ? 'si' : 'no' }
    form.addEventListener('submit', comparar, true)
    return () => form.removeEventListener('submit', comparar, true)
  }, [])
  return <input ref={indicador} type="hidden" name="solo_pin" defaultValue="no" />
}
