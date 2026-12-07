"use strict";
// קלט: כל מקור (כפתור, מקלדת, שלט, תנועת ראש) מתורגם לאותן פקודות
const Input = {
  act: () => {},
  options: { gestures: true, flip: false, strength: 16 },
  menuOpen: () => false,

  init(act, menuOpen) {
    this.act = act;
    this.menuOpen = menuOpen;

    for (const button of document.querySelectorAll("#pad button")) {
      button.addEventListener("click", () => this.act(button.dataset.action));
    }
    const keys = {
      ArrowRight: "nextMode", ArrowLeft: "prevMode", ArrowUp: "up", ArrowDown: "down",
      KeyM: "menu", Enter: "menu", Tab: "nextItem", KeyN: "nextItem", Space: "pulse", KeyV: "view", KeyH: "pad"
    };
    addEventListener("keydown", e => {
      if (!keys[e.code]) return;
      e.preventDefault();
      this.act(keys[e.code]);
    });
  },

  // ---------- שלט Bluetooth (גיימפד) ----------
  held: [],
  pollGamepad() {
    const pad = [...(navigator.getGamepads?.() || [])].find(Boolean);
    if (!pad) return;
    const map = { 0: "nextItem", 1: "menu", 2: "pulse", 3: "view", 4: "prevMode", 5: "nextMode",
                  9: "menu", 12: "up", 13: "down", 14: "prevMode", 15: "nextMode" };
    const down = pad.buttons.map(b => b.pressed);
    // חלק מהשלטים הקטנים שולחים את החיצים כצירים
    const [x = 0, y = 0] = pad.axes;
    down[14] = down[14] || x < -0.6;
    down[15] = down[15] || x > 0.6;
    down[12] = down[12] || y < -0.6;
    down[13] = down[13] || y > 0.6;
    for (const [i, action] of Object.entries(map)) if (down[i] && !this.held[i]) this.act(action);
    this.held = down;
  },

  // ---------- תנועות ראש ----------
  // משתמשים בכיוון כוח הכבידה. תנועה מהירה מתרחקת מ"קו הבסיס", ותנועה איטית לא
  axes: { roll: null, pitch: null },
  nodTimer: null,
  lastTime: 0,

  async startMotion() {
    if (typeof DeviceMotionEvent === "undefined") return;
    if (DeviceMotionEvent.requestPermission) {
      try { await DeviceMotionEvent.requestPermission(); } catch (e) { return; }
    }
    addEventListener("devicemotion", e => this.motion(e));
  },

  rotation: 0,       // מהירות סיבוב הראש, במעלות לשנייה

  motion(event) {
    const r = event.rotationRate;
    if (r) this.rotation = Math.hypot(r.alpha || 0, r.beta || 0, r.gamma || 0);
    const g = event.accelerationIncludingGravity;
    if (!g || g.x === null || !this.options.gestures) return;
    const now = performance.now() / 1000;
    const dt = Math.min(now - this.lastTime, 0.1);
    this.lastTime = now;

    // מתקנים לפי סיבוב המסך, כך ש-x ימינה ו-y למעלה
    const angle = (screen.orientation?.angle || 0) * Math.PI / 180;
    const x = g.x * Math.cos(angle) - g.y * Math.sin(angle);
    const y = g.x * Math.sin(angle) + g.y * Math.cos(angle);
    const deg = 180 / Math.PI;
    const roll = Math.atan2(x, y) * deg;
    const pitch = Math.atan2(g.z, Math.hypot(x, y)) * deg;

    const side = this.flick("roll", roll, dt, now);
    const nod = this.flick("pitch", pitch, dt, now);

    if (side && Math.abs(this.axes.pitch.dev) < this.options.strength) {
      const right = (side < 0) !== this.options.flip;     // הטיה ימינה
      if (this.menuOpen()) this.act(right ? "up" : "down");
      else this.act(right ? "nextMode" : "prevMode");
    } else if (nod > 0) {
      if (this.nodTimer) {                                  // שני הנהונים = תפריט
        clearTimeout(this.nodTimer);
        this.nodTimer = null;
        this.act("menu");
      } else {
        this.nodTimer = setTimeout(() => {
          this.nodTimer = null;
          if (this.menuOpen()) this.act("nextItem");        // הנהון בודד בתפריט
        }, 900);
      }
    }
  },

  flick(name, value, dt, now) {
    let a = this.axes[name];
    if (!a) a = this.axes[name] = { base: value, fast: value, dev: 0, armed: true, fired: 0 };
    const wrap = d => ((d + 540) % 360) - 180;
    a.fast += wrap(value - a.fast) * Math.min(1, dt / 0.05);
    a.base += wrap(a.fast - a.base) * Math.min(1, dt / 0.7);
    a.dev = wrap(a.fast - a.base);
    if (a.armed && Math.abs(a.dev) > this.options.strength) {
      a.armed = false;
      a.fired = now;
      return Math.sign(a.dev);
    }
    // מוכנים שוב רק אחרי שהראש חזר ועבר זמן קצר, כדי שהחזרה לא תיספר
    if (!a.armed && now - a.fired > 0.55 && Math.abs(a.dev) < this.options.strength * 0.4) a.armed = true;
    return 0;
  }
};
