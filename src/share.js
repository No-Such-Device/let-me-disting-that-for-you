export function shareURL(text, product) {
  const url = new URL(location.pathname, location.origin)
  url.searchParams.set('q', text)
  url.searchParams.set('product', product)
  return url.href
}

// Record the opening before the first frame, including skips and reduced motion.
export function firstOpening(text, product) {
  const key = 'opened:' + shareURL(text, product)
  try {
    if (sessionStorage.getItem(key)) return false
    sessionStorage.setItem(key, '1')
  } catch {
    // Storage can be disabled. Keep reload and back working for this entry.
    if (history.state?.opened === key) return false
    history.replaceState({ opened: key }, '')
  }
  return true
}

export function replay(input, product, text, render) {
  const pointer = document.querySelector('#pointer')
  const skip = document.querySelector('#skip')
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const letters = Array.from(text)
  const duration = Math.min(1500, letters.length * 110)
  let frame
  let start

  function onKey(event) {
    if (event.key === 'Escape') {
      event.preventDefault()
      finish()
    }
  }

  function finish() {
    const skipFocused = document.activeElement === skip
    cancelAnimationFrame(frame)
    document.removeEventListener('keydown', onKey)
    motion.removeEventListener('change', finish)
    pointer.setAttribute('hidden', '')
    skip.hidden = true
    skip.onclick = null
    input.readOnly = product.disabled = false
    input.value = text
    render(skipFocused)
  }

  function type(now) {
    start ??= now
    const elapsed = now - start - 510
    if (elapsed >= duration) return finish()
    if (elapsed >= 0) {
      const count = Math.floor(elapsed / duration * letters.length) + 1
      input.value = letters.slice(0, count).join('')
    }
    frame = requestAnimationFrame(type)
  }

  if (motion.matches) return finish()
  input.value = ''
  input.readOnly = product.disabled = true
  skip.hidden = false
  skip.onclick = finish
  document.addEventListener('keydown', onKey)
  motion.addEventListener('change', finish)
  pointer.removeAttribute('hidden')
  pointer.animate([{ transform: 'translate(155px, 90px)' }, { transform: 'translate(0, 0)' }],
    { duration: 460, easing: 'ease-out' })
  frame = requestAnimationFrame(type)
}
