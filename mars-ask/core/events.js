// The one event bus shared by the scene and the terminal. Names are listed in
// tools/faq-bot/intro-design.md ("Events"). Owner: integrator.

export function createEvents() {
  const target = new EventTarget();
  return {
    on(name, fn) {
      const handler = (e) => fn(e.detail);
      target.addEventListener(name, handler);
      return () => target.removeEventListener(name, handler);
    },
    emit(name, detail = {}) {
      target.dispatchEvent(new CustomEvent(name, { detail }));
      // Mirrored onto window so tests and the console can watch the sequence.
      window.dispatchEvent(new CustomEvent('mars:' + name, { detail }));
    },
  };
}
