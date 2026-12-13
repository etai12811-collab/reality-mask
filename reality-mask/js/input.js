"use strict";
// קלט: מקלדת, שלט Bluetooth, והנהונים. בהופעה רק הנהון כפול (מעבר בין מצבים).
// כל מקור מתורגם לפקודות: nod2, nextMode, prevMode, pulse, view, panel
const Input = {
  act: () => {},
  options: { enabled: true, tilt: false, flip: false, strength: 16, nod: 11 },

  init(act) {
    this.act = act;
    const keys = {
      Enter: "nod2",            // מדמה הנהון כפול (לבדיקה בלי משקפת)
      ArrowRight: "nextMode", ArrowLeft: "prevMode", Space: "pulse",
      KeyV: "view", KeyP: "panel", KeyM: "panel"
    };
    addEventListener("keydown", e => {
      if (!keys[e.code] || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      e.preventDefault();
      this.act(keys[e.code]);
    });
  },

  // ---------- שלט Bluetooth (גיימפד) ----------
  held: [],
  pollGamepad() {
    const pad = [...(navigator.getGamepads?.() || [])].find(Boolean);
    if (!pad) return;
    const map = { 0: "nod2", 1: "pulse", 3: "view", 4: "prevMode", 5: "nextMode", 9: "panel", 14: "prevMode", 15: "nextMode" };
    const down = pad.buttons.map(b => b.pressed);
    const [x = 0] = pad.axes;                       // חלק מהשלטים שולחים את החיצים כצירים
    down[14] = down[14] || x < -0.6;
    down[15] = down[15] || x > 0.6;
    for (const [i, action] of Object.entries(map)) if (down[i] && !this.held[i]) this.act(action);
    this.held = down;
  },

  // ---------- תנועות ראש ----------
  // משתמשים בכיוון כוח הכבידה. תנועה מהירה מתרחקת מ"קו הבסיס", ותנועה איטית לא
  axes: {},
  rotation: 0,           // מהירות סיבוב הראש, במעלות לשנייה
  lastTime: 0,
  lastNod: 0,
  lockUntil: 0,

  async startMotion() {
    if (typeof DeviceMotionEvent === "undefined") return;
    if (DeviceMotionEvent.requestPermission) {
      try { await DeviceMotionEvent.requestPermission(); } catch (e) { return; }
    }
    addEventListener("devicemotion", e => this.motion(e));
  },

  motion(event) {
    const r = event.rotationRate;
    if (r) this.rotation = Math.hypot(r.alpha || 0, r.beta || 0, r.gamma || 0);
    const g = event.accelerationIncludingGravity;
    if (!g || g.x === null) return;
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

    // תמיד מעדכנים את קווי הבסיס, כדי שהכול יהיה מוכן כשמפעילים
    const side = this.flick("roll", roll, dt, now, this.options.strength);
    const nod = this.flick("pitch", pitch, dt, now, this.options.nod);
    if (!this.options.enabled || now < this.lockUntil) return;

    // הנהון בכל כיוון נספר (כך לא תלוי בציר של המכשיר), ושני הנהונים תוך 1.6 שניות = פקודה
    if (nod) {
      if (this.lastNod && now - this.lastNod < 1.6) {
        this.lastNod = 0;
        this.lockUntil = now + 1.5;
        this.act("nod2", "head");
      } else this.lastNod = now;
    } else if (side && this.options.tilt) {
      const right = (side < 0) !== this.options.flip;
      this.act(right ? "nextMode" : "prevMode");
    }
  },

  flick(name, value, dt, now, threshold) {
    let a = this.axes[name];
    if (!a) a = this.axes[name] = { base: value, fast: value, dev: 0, armed: true, fired: 0 };
    const wrap = d => ((d + 540) % 360) - 180;
    a.fast += wrap(value - a.fast) * Math.min(1, dt / 0.05);
    a.base += wrap(a.fast - a.base) * Math.min(1, dt / 0.7);
    a.dev = wrap(a.fast - a.base);
    if (a.armed && Math.abs(a.dev) > threshold) {
      a.armed = false;
      a.fired = now;
      return Math.sign(a.dev);
    }
    // מוכנים שוב רק אחרי שהראש חזר ועבר זמן קצר, כדי שהחזרה לא תיספר
    if (!a.armed && now - a.fired > 0.4 && Math.abs(a.dev) < threshold * 0.4) a.armed = true;
    return 0;
  }
};
