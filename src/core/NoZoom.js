// ─────────────────────────────────────────────────────────────────────────────
//  SIN ZOOM EN CELULARES Y TABLETS
//
//  iOS ignora `user-scalable=no`, así que un pellizco o un doble toque agranda
//  la página, desarma el juego y cuesta volver. Acá se bloquean esos gestos y,
//  si igual queda con zoom (por ejemplo, al escribir el apodo), se vuelve a
//  escala 1 apenas el usuario suelta la pantalla.
// ─────────────────────────────────────────────────────────────────────────────
export function blockZoom() {
  const stop = (e) => e.preventDefault();

  // Safari: gestos de pellizco.
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, stop, { passive: false });

  // Dos dedos moviéndose = pellizco. Los controles usan eventos de puntero,
  // que llegan igual aunque se cancele el touchmove.
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1 || (e.scale !== undefined && e.scale !== 1)) e.preventDefault();
    },
    { passive: false },
  );

  // Ctrl + rueda en trackpads de iPad con teclado.
  window.addEventListener('wheel', (e) => e.ctrlKey && e.preventDefault(), { passive: false });

  // Si quedó con zoom, se reescribe el viewport para volver a escala 1.
  const meta = document.querySelector('meta[name="viewport"]');
  const base = meta?.getAttribute('content') || '';
  const reset = () => {
    const vv = window.visualViewport;
    if (!meta || !vv || vv.scale <= 1.01) return;
    meta.setAttribute('content', `${base}, minimum-scale=1`);
    requestAnimationFrame(() => meta.setAttribute('content', base));
  };
  document.addEventListener('touchend', () => setTimeout(reset, 60), { passive: true });
  document.addEventListener('focusout', () => setTimeout(reset, 120));
  window.visualViewport?.addEventListener('resize', () => {
    if (document.activeElement?.tagName !== 'INPUT') reset();
  });
}
