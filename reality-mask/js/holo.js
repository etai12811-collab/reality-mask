"use strict";
// כותרות בסגנון הולוגרמה: פתיח, מסך ההנהון, וכותרת בכל מעבר בין מצבים.
// מצוירות על קנבס שקוף, ומוצמדות לתמונה בתוספה (additive) כך שהמציאות נראית דרכן.

const Holo = {
  W: 1360, H: 960, INTRO: 6.8, BANNER: 2.8,

  clamp: (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)),

  // טקסט זוהר עם סטייה כרומטית קלה
  text(ctx, str, x, y, size, alpha, spacing = 0, weight = "700") {
    if (!str || alpha <= 0) return;
    ctx.font = `${weight} ${size}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
    if ("letterSpacing" in ctx) ctx.letterSpacing = spacing + "px";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    x += spacing / 2;
    ctx.save();
    ctx.shadowColor = "rgba(80,230,255,0.95)";
    ctx.shadowBlur = size * 0.4;
    ctx.fillStyle = `rgba(110,245,255,${alpha * 0.4})`;
    ctx.fillText(str, x, y);
    ctx.restore();
    ctx.fillStyle = `rgba(255,70,140,${alpha * 0.45})`;
    ctx.fillText(str, x - 3, y);
    ctx.fillStyle = `rgba(70,140,255,${alpha * 0.45})`;
    ctx.fillText(str, x + 3, y);
    ctx.fillStyle = `rgba(215,255,255,${alpha})`;
    ctx.fillText(str, x, y);
  },

  line(ctx, x0, y0, x1, y1, alpha, width = 3) {
    ctx.save();
    ctx.shadowColor = "rgba(80,230,255,0.9)";
    ctx.shadowBlur = 14;
    ctx.strokeStyle = `rgba(150,250,255,${alpha})`;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
  },

  brackets(ctx, x0, y0, x1, y1, len, alpha) {
    for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
      this.line(ctx, x, y, x + dx * len, y, alpha);
      this.line(ctx, x, y, x, y + dy * len, alpha);
    }
  },

  // פס סריקה ושורות דקות, כדי שייראה כמו הקרנה
  scan(ctx, time) {
    const { W, H } = this;
    const y = ((time * 0.32) % 1.3 - 0.15) * H;
    const g = ctx.createLinearGradient(0, y - 70, 0, y + 70);
    g.addColorStop(0, "rgba(120,255,255,0)");
    g.addColorStop(0.5, "rgba(120,255,255,0.12)");
    g.addColorStop(1, "rgba(120,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, y - 70, W, 140);
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    for (let yy = (time * 18) % 6; yy < H; yy += 6) ctx.fillRect(0, yy, W, 2);
    ctx.restore();
  },

  title(ctx, t, time) {
    const { W } = this, c = this.clamp;
    const fade = 1 - c((t - 5.6) / 1.1);
    const flick = 0.94 + 0.06 * Math.sin(time * 23);
    const a = flick * fade;
    this.brackets(ctx, 150, 250, W - 150, 730, 60, c(t / 0.7) * fade);

    const word = "STUDIO 7";
    const n1 = c(Math.floor((t - 0.5) / 0.17), 0, word.length);
    // גליץ' קצר מדי פעם: הזזה אופקית של הכותרת, בלי שינוי בהירות
    const jitter = Math.random() < 0.035 ? (Math.random() - 0.5) * 26 : 0;
    this.text(ctx, word.slice(0, n1), W / 2 + jitter, 395, 150, a, 22);

    const lineW = c((t - 1.5) / 0.7) * 760;
    if (lineW > 0) this.line(ctx, W / 2 - lineW / 2, 485, W / 2 + lineW / 2, 485, 0.8 * fade, 2);

    const word2 = "VISION · LAB";
    const n2 = c(Math.floor((t - 1.9) / 0.09), 0, word2.length);
    this.text(ctx, word2.slice(0, n2), W / 2 - jitter, 565, 84, a, 28);

    this.text(ctx, "REALITY MASK   //   PERCEPTION INSTRUMENT", W / 2, 665, 30, c((t - 3.4) / 0.8) * a, 8, "400");
  },

  // שני חצים שנדלקים עם כל הנהון של הראש
  arrows(ctx, time, x, y, alpha) {
    const cycle = time % 3.2, nod = cycle < 1.8 ? Math.max(0, Math.sin(2 * Math.PI * cycle / 0.9)) : 0;
    for (let i = 0; i < 2; i++) {
      const lit = nod > 0.25 && i === Math.floor(cycle / 0.9) ? 1 : 0.28, yy = y + i * 46;
      ctx.save();
      ctx.shadowColor = "rgba(80,230,255,0.95)";
      ctx.shadowBlur = 18 * lit;
      ctx.strokeStyle = `rgba(190,255,255,${alpha * lit})`;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(x - 36, yy); ctx.lineTo(x, yy + 26); ctx.lineTo(x + 36, yy);
      ctx.stroke();
      ctx.restore();
    }
  },
  // ספרות בינאריות צפות ברקע, כמו בהדמיה
  digits(ctx, time, alpha) {
    if (!this.bits) this.bits = Array.from({ length: 46 }, () => ({ x: Math.random() * this.W, y: Math.random() * this.H, v: Math.random() < 0.5 ? "0" : "1", s: 16 + Math.random() * 18, sp: 6 + Math.random() * 16, ph: Math.random() * 6 }));
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(80,230,255,0.9)";
    ctx.shadowBlur = 8;
    for (const b of this.bits) {
      const y = ((b.y - time * b.sp) % this.H + this.H) % this.H;
      if (Math.sin(time * 0.7 + b.ph) > 0.97) b.v = b.v === "0" ? "1" : "0";
      ctx.fillStyle = `rgba(110,245,255,${alpha * (0.2 + 0.35 * (0.5 + 0.5 * Math.sin(time + b.ph)))})`;
      ctx.font = `${b.s}px monospace`;
      ctx.fillText(b.v, b.x, y);
    }
    ctx.restore();
  },

  prompt(ctx, st) {
    const { W } = this, time = st.time;
    const a = (0.93 + 0.07 * Math.sin(time * 19)) * this.clamp(st.t / 0.8);
    this.brackets(ctx, 150, 60, W - 150, 930, 60, a);
    this.digits(ctx, time, a);
    HoloHead.draw(ctx, time, W / 2 - 20, 300, 1.55, a);
    this.arrows(ctx, time, W / 2 + 270, 290, a);
    if (st.phase === "wait") {
      this.text(ctx, "NOD DOWN TWICE", W / 2, 745, 92, a, 14);
      this.text(ctx, "TO ENTER THE MASK", W / 2, 835, 44, a, 12, "400");
    } else {
      const n = st.modes.length;
      this.text(ctx, `${n} MODES`, W / 2, 725, 80, a, 16);
      this.text(ctx, st.modes.map(m => m.en).join("   ·   "), W / 2, 795, 36, a * 0.95, 6, "600");
      this.text(ctx, "NOD DOWN TWICE TO SWITCH BETWEEN THEM", W / 2, 845, 30, a * 0.9, 6, "400");
      this.text(ctx, "NOD NOW TO BEGIN", W / 2, 895, 38, a * (0.6 + 0.4 * Math.sin(time * 4)), 10, "600");
    }
    if (st.soundLocked) this.text(ctx, "TAP SCREEN ONCE TO ENABLE SOUND", W / 2, 925, 22, a * 0.7 * (0.5 + 0.5 * Math.sin(time * 3)), 5, "400");
  },

  banner(ctx, b, time) {
    const { W } = this, c = this.clamp;
    const a = c(b.t / 0.3) * c((this.BANNER - b.t) / 0.6) * (0.95 + 0.05 * Math.sin(time * 21));
    const jitter = b.t < 0.5 && Math.random() < 0.3 ? (Math.random() - 0.5) * 24 : 0;
    this.text(ctx, `MODE ${String(b.index).padStart(2, "0")} / ${String(b.total).padStart(2, "0")}`, W / 2, 150, 32, a * 0.85, 12, "400");
    this.text(ctx, b.en, W / 2 + jitter, 235, 104, a, 16);
    const w = c(b.t / 0.6) * 620;
    this.line(ctx, W / 2 - w / 2, 305, W / 2 + w / 2, 305, 0.8 * a, 2);
  },

  // מצייר את מה שצריך עכשיו. מחזיר true אם יש משהו על הקנבס
  draw(ctx, st) {
    ctx.clearRect(0, 0, this.W, this.H);
    let drew = false;
    if (st.phase === "intro") { this.title(ctx, st.t, st.time); drew = true; }
    else if (st.phase === "wait" || st.phase === "ready") { this.prompt(ctx, st); drew = true; }
    if (st.banner) { this.banner(ctx, st.banner, st.time); drew = true; }
    if (drew) this.scan(ctx, st.time);
    return drew;
  }
};
