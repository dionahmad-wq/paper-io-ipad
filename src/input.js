/**
 * STEUERUNG: Touch (iPad zuerst), Apple Pencil, Maus und Tastatur.
 *
 * Alle Modi liefern nur eine Wunschrichtung in Radiant. Die Engine dreht den Kopf mit begrenzter
 * Drehrate dorthin; ein Zittern des Fingers wird dadurch automatisch weggefiltert.
 *
 *   stick   Relativer Joystick: Der erste Berührungspunkt ist die Mitte. Zieht der Finger weiter als
 *           RADIUS, wandert die Mitte hinterher. So genügt für eine Kehrtwende immer ein kurzer Weg,
 *           und man muss nie auf den Bildschirm schauen, um die Mitte wiederzufinden.
 *   swipe   Wischen: derselbe Mechanismus mit sehr kurzem Seil. Es zählt die Richtung, in die sich der
 *           Finger zuletzt bewegt hat; Loslassen behält die Richtung bei.
 *   point   Zeigen: Der Kopf fährt auf den Finger zu. Mit der Maus genügt es, sie zu bewegen.
 *
 * Es zählt immer nur ein Finger (der zuletzt aufgesetzte), aufliegende Handballen stören also nicht dauerhaft.
 * Solange ein Stift aufliegt, zählt nur er.
 */
const RADIUS = { stick: 58, swipe: 22 };
const DEAD = { stick: 9, swipe: 10 };
const KEYS = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };

export class Input {
  constructor(canvas, stickEl) {
    this.mode = 'stick'; this.active = false; this.angle = null; this.id = null;
    this.keys = new Set(); this.stickEl = stickEl; this.knob = stickEl.firstElementChild;
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    addEventListener('pointermove', (e) => this.moveTo(e));
    for (const t of ['pointerup', 'pointercancel']) addEventListener(t, (e) => { if (e.pointerId === this.id && !(this.mode === 'point' && e.pointerType === 'mouse')) this.release(); });
    addEventListener('keydown', (e) => {
      if (!KEYS[e.code] || e.target.tagName === 'INPUT') return;
      e.preventDefault(); // Pfeiltasten sollen nie die umgebende Seite scrollen
      if (!this.active) return;
      this.keys.add(e.code); this.release(); this.fromKeys();
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); if (this.active) this.fromKeys(); });
    addEventListener('blur', () => { this.keys.clear(); this.release(); });

    this.stylus(canvas);

    // iOS-Gesten abschalten: Pinch-Zoom, Gummiband-Scrollen und Doppeltipp-Zoom auf dem Spielfeld.
    // touch-action im CSS reicht in älteren Safari-Versionen allein nicht aus.
    for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
    canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || !e.target.closest?.('.scroll, .sheet, input[type=range]')) e.preventDefault(); }, { passive: false });
    document.addEventListener('dblclick', (e) => e.preventDefault());
    document.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /**
   * Apple Pencil: „Kritzeln“ in iPadOS verschluckt Pointer-Ereignisse und Klicks des Stifts. Touch-Ereignisse kommen
   * weiter an (touchType „stylus“ gibt es nur in Safari), deshalb laufen Lenken und Antippen dort über sie.
   */
  stylus(canvas) {
    const pen = (e) => [...e.changedTouches].find((t) => t.touchType === 'stylus'), as = (t) => ({ pointerId: 'stylus', pointerType: 'pen', clientX: t.clientX, clientY: t.clientY });
    let tap = null;
    document.addEventListener('touchstart', (e) => {
      const t = pen(e); if (!t) return;
      if (e.target === canvas) this.down(as(t)); else tap = { x: t.clientX, y: t.clientY, el: e.target.closest?.('button, label') };
    }, { passive: true });
    document.addEventListener('touchmove', (e) => { const t = pen(e); if (t) this.moveTo(as(t)); }, { passive: true });
    document.addEventListener('touchcancel', (e) => { if (pen(e)) { tap = null; if (this.id === 'stylus') this.release(); } });
    document.addEventListener('touchend', (e) => {
      const t = pen(e); if (!t) return;
      if (this.id === 'stylus') this.release();
      if (tap?.el && !tap.el.disabled && Math.hypot(t.clientX - tap.x, t.clientY - tap.y) < 24 && e.target.tagName !== 'INPUT') { e.preventDefault(); tap.el.click(); } // preventDefault: kein zweiter Klick
      else if (tap && e.target.type === 'checkbox') { e.preventDefault(); e.target.click(); }
      tap = null;
    }, { passive: false });
  }

  /** @param at Bildschirmposition des Kopfes, nur im Modus „Zeigen“ gebraucht */
  read(at) {
    if (this.mode === 'point' && this.id !== null) {
      const dx = this.x - at.x, dy = this.y - at.y;
      if (Math.hypot(dx, dy) > 14) this.angle = Math.atan2(dy, dx);
    }
    return this.angle;
  }

  setActive(v) { this.active = v; this.keys.clear(); if (!v) this.release(); }
  clear() { this.angle = null; this.release(); }

  down(e) {
    if (!this.active || (this.pen && e.pointerType === 'touch')) return; // Handballen neben dem Stift
    this.pen = e.pointerType === 'pen'; this.id = e.pointerId; this.x = this.ax = e.clientX; this.y = this.ay = e.clientY;
    if (this.mode === 'stick') { this.stickEl.classList.add('on'); this.showStick(); }
  }

  moveTo(e) {
    if (this.mode === 'point' && this.active && e.pointerType === 'mouse' && !this.keys.size) this.id = e.pointerId; // Maus lenkt ohne Klick
    if (e.pointerId !== this.id) return;
    this.x = e.clientX; this.y = e.clientY;
    if (this.mode === 'point') return;
    const dx = this.x - this.ax, dy = this.y - this.ay, d = Math.hypot(dx, dy), r = RADIUS[this.mode];
    if (d > DEAD[this.mode]) this.angle = Math.atan2(dy, dx);
    if (d > r) { this.ax = this.x - (dx / d) * r; this.ay = this.y - (dy / d) * r; } // Mitte am „Seil“ nachziehen
    if (this.mode === 'stick') this.showStick();
  }

  showStick() {
    this.stickEl.style.transform = `translate(${this.ax}px,${this.ay}px)`;
    this.knob.style.transform = `translate(${this.x - this.ax}px,${this.y - this.ay}px)`;
  }

  release() { this.id = null; this.pen = false; this.stickEl.classList.remove('on'); }

  fromKeys() {
    let x = 0, y = 0;
    for (const k of this.keys) { x += KEYS[k][0]; y += KEYS[k][1]; }
    if (x || y) this.angle = Math.atan2(y, x);
  }
}
