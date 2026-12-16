export class Emitter {
  #h = {};
  on(evt, fn) {
    (this.#h[evt] ||= new Set()).add(fn);
    return () => this.#h[evt].delete(fn);
  }
  emit(evt, ...args) {
    this.#h[evt]?.forEach((fn) => fn(...args));
  }
}
