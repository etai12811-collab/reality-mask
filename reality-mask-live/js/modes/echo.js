"use strict";
// מצב 3: ראיית הד. העולם חשוך. צליל שולח גל אור בצבע שלו, והוא עצמו חוזר כהד מתכתי ארוך
(() => {
  const MAX = 6;
  let program, out = null, W = 0, H = 0;
  let pulses = [], clock = 0, floor = 0.01, glow = 0, wait = 0, openGate = null;
  let lastColor = [0.2, 1, 0.85], glowX = 0.5;

  function setup() {
    program = GL.program(`
      uniform sampler2D img;
      uniform vec2 res;
      uniform vec4 p0, p1, p2, p3, p4, p5;      // (גיל, עוצמה, מקור אופקי, -)
      uniform vec3 c0, c1, c2, c3, c4, c5, glowColor;
      uniform float speed, memory, glow, focus, glowX;   // focus=1 כשיש כיוון (סטריאו)
      uniform int style;
      out vec4 color;
      float luma(vec2 uv) { return dot(texture(img, uv).rgb, vec3(0.3, 0.6, 0.1)); }
      vec2 grad(vec2 uv) {                      // Sobel
        vec2 d = 1.0 / res;
        float a = luma(uv + d * vec2(-1, -1)), b = luma(uv + d * vec2(0, -1)), c = luma(uv + d * vec2(1, -1));
        float l = luma(uv + d * vec2(-1, 0)),                                 r = luma(uv + d * vec2(1, 0));
        float e = luma(uv + d * vec2(-1, 1)),  f = luma(uv + d * vec2(0, 1)),  g = luma(uv + d * vec2(1, 1));
        return vec2(c + 2.0 * r + g - a - 2.0 * l - e, e + 2.0 * f + g - a - 2.0 * b - c) * 0.25;
      }
      void main() {
        vec2 uv = gl_FragCoord.xy / res;
        vec2 g = grad(uv);
        float m = length(g);
        // קווים דקים: משאירים רק את שיא השיפוע לרוחב הקו
        vec2 across = g / max(m, 0.0001) * 1.3 / res;
        float peak = step(length(grad(uv + across)), m) * step(length(grad(uv - across)), m);
        float edge = smoothstep(0.035, 0.14, m) * peak;

        vec4 list[6] = vec4[6](p0, p1, p2, p3, p4, p5);
        vec3 tints[6] = vec3[6](c0, c1, c2, c3, c4, c5);
        float aim = mix(1.0, 1.7 * exp(-pow((uv.x - glowX) / 0.3, 2.0)), focus);
        vec3 lit = glowColor * glow * aim, front = vec3(0.0), halo = vec3(0.0);
        float light = glow * aim;
        for (int i = 0; i < 6; i++) {
          vec4 p = list[i];
          if (p.y <= 0.0) continue;
          float d = length((uv - vec2(p.z, 0.5)) * vec2(res.x / res.y, 1.0));
          float r = p.x * speed;
          float f = exp(-pow((d - r) / 0.018, 2.0)) * p.y * exp(-p.x * 0.5);
          float after = d < r ? p.y * exp(-(r - d) / (speed * memory)) : 0.0;
          // הצד שממנו בא הקול מואר חזק, הצד הנגדי כמעט חשוך
          float dir = mix(1.0, 0.18 + 0.82 * exp(-pow((uv.x - p.z) / 0.42, 2.0)), focus);
          lit = max(lit, tints[i] * after * dir);
          front = max(front, tints[i] * f * dir);
          light = max(light, after * dir);
          halo = max(halo, tints[i] * p.y * exp(-p.x * 1.6) * exp(-pow(d / 0.2, 2.0)) * focus);
        }

        // זווית הקו מוסיפה גיוון קל לצבע
        float angle = atan(g.y, g.x);
        vec3 rainbow = 0.5 + 0.5 * cos(angle * 2.0 + vec3(0.0, 2.1, 4.2));
        vec3 o;
        if (style == 0)      o = edge * mix(lit, lit * (0.4 + 1.3 * rainbow), 0.35) * 1.35;
        else if (style == 1) o = texture(img, uv).rgb * min(light, 1.0) * 0.8 + edge * lit * 0.6;
        else                 o = edge * rainbow * min(light, 1.0) * 1.3;
        o += front * (0.1 + edge) + halo * 0.4;
        color = vec4(o, 1.0);
      }`);
  }

  const hsv = (h, s) => [0, 4, 2].map(n => {
    const k = (n + h / 60) % 6;
    return 1 - s * Math.max(0, Math.min(1, 2 - Math.abs(k - 3) + 0));
  });

  // צבע לפי סוג הצליל: נמוך=אדום, דיבור=צהוב-ירוק, גבוה=כחול-סגול, רעש חד (מחיאה)=ורוד-לבן
  function soundColor(tone) {
    if (tone.flatness > 0.28) return [1, 0.55, 0.9];
    const x = Math.min(1, Math.max(0, Math.log(tone.centroid / 200) / Math.log(5000 / 200)));
    return hsv(x * 280, 0.9);
  }

  function emit(strength, p) {
    const tone = Sound.tone();
    const side = tone.side * (p.swap ? -1 : 1);
    const color = p.colorBy === 0 ? soundColor(tone) : hsv(side < -0.15 ? 20 : side > 0.15 ? 220 : 130, 0.9);
    lastColor = color;
    pulses.unshift({ born: clock, strength, x: 0.5 + side * 0.45, color });
    glowX = pulses[0].x;
    pulses.length = Math.min(pulses.length, MAX);
    openGate?.();
  }

  let manual = false;

  App.registerMode({
    id: "echo",
    name: "ראיית הד",
    en: "ECHO VISION",
    params: [
      { id: "style", name: "מראה", options: ["צבעי צליל", "צבע אמיתי", "קשת"], value: 0 },
      { id: "colorBy", name: "צבע לפי", options: ["סוג צליל", "כיוון"], value: 0 },
      { id: "sens", name: "רגישות לקול", min: 0, max: 1, step: 0.05, value: 0.6 },
      { id: "speed", name: "מהירות הגל", min: 0.2, max: 2, step: 0.1, value: 0.7 },
      { id: "memory", name: "כמה האור נשאר", min: 0.3, max: 6, step: 0.3, value: 1.8 },
      { id: "volume", name: "עוצמת ההד", min: 0, max: 1, step: 0.05, value: 0.35 },
      { id: "tail", name: "אורך ההד", min: 0, max: 1, step: 0.1, value: 0.6 },
      { id: "swap", name: "שמאל/ימין", options: ["רגיל", "הפוך"], value: 0 }
    ],

    enter() {
      if (!program) setup();
      pulses = [];
      glow = 0;
    },

    leave() { GL.release(out); out = null; W = H = 0; },
    pulse() { manual = true; },

    status: () => Sound.stereo ? "מיקרופון: סטריאו" : "מיקרופון: מונו (הגל מהמרכז)",

    render(env, p) {
      const [w, h] = GL.fit(env.w, env.h, 1600);
      if (w !== W || h !== H) {
        GL.release(out);
        [W, H] = [w, h];
        out = GL.target(W, H);
      }
      clock += env.dt;
      wait -= env.dt;
      const level = env.level;
      const threshold = floor + 0.01 + (1 - p.sens) * 0.2;      // סף שמסתגל לרעש הרקע
      if (manual || (level > threshold && wait <= 0)) {
        emit(manual ? 1 : Math.min(1, 0.45 + (level - threshold) * 6), p);
        wait = 0.4;                                              // בלי הבהוב
        manual = false;
      }
      // בתחילת הצליל המדידה עדיין לא יציבה, ולכן ממשיכים לדייק את הכיוון לרגע
      const first = pulses[0];
      if (first && clock - first.born < 0.25 && level > threshold && Sound.stereo) {
        const side = Sound.tone().side * (p.swap ? -1 : 1);
        first.x += (0.5 + side * 0.45 - first.x) * Math.min(1, env.dt * 10);
        glowX = first.x;
      }
      floor += (level - floor) * Math.min(1, env.dt * (level < floor ? 3 : 0.3));
      const target = level > threshold ? 0.3 : 0;
      glow += (target - glow) * Math.min(1, env.dt * (target > glow ? 4 : 1.2 / p.memory));

      const uniforms = { img: env.camera, res: [W, H], speed: p.speed, memory: p.memory, glow, glowColor: lastColor, glowX, focus: Sound.stereo ? 1 : 0, style: { int: p.style } };
      for (let i = 0; i < MAX; i++) {
        const q = pulses[i];
        uniforms["p" + i] = q ? [clock - q.born, q.strength, q.x, 0] : [0, 0, 0.5, 0];
        uniforms["c" + i] = q ? q.color : [0, 0, 0];
      }
      GL.draw(program, uniforms, out);
      return out.tex;
    },

    audio(kit) {
      const { ctx, input, out: dest, node } = kit;
      // ההשהיה הקצרה לפני השער תופסת גם את תחילת הצליל שהפעיל אותו
      const pre = node("delay", { delayTime: 0.12 });
      const gate = node("gain", { gain: 0 });
      const bus = node("gain");
      const level = node("gain", { gain: 0 });
      input.connect(pre).connect(gate).connect(bus);

      // שלושה הדים ארוכים
      const feedbacks = [];
      for (const [time, side] of [[0.23, -0.7], [0.37, 0.7], [0.53, 0]]) {
        const d = node("delay", { delayTime: time });
        const damp = node("filter", { type: "lowpass", frequency: 4200 });
        const fb = node("gain", { gain: 0.5 });
        const pan = node("pan", { pan: side });
        bus.connect(d).connect(damp);
        damp.connect(fb).connect(d);
        damp.connect(pan).connect(level);
        feedbacks.push(fb);
      }
      // גוון מתכתי: מסנני מסרק קצרים על ההדים
      const metal = node("gain", { gain: 0.3 });
      for (const time of [0.0061, 0.0089]) {
        const d = node("delay", { delayTime: time });
        const fb = node("gain", { gain: 0.72 });
        level.connect(d);
        d.connect(fb).connect(d);
        d.connect(metal);
      }
      const direct = node("gain", { gain: 0.5 });
      level.connect(direct).connect(dest);
      metal.connect(dest);
      level.connect(kit.reverb(4.5)).connect(dest);     // זנב ארוך וחלק

      openGate = () => {
        const t = ctx.currentTime;
        gate.gain.cancelScheduledValues(t);
        gate.gain.setTargetAtTime(1, t, 0.01);
        gate.gain.setTargetAtTime(0, t + 0.45, 0.05);
      };
      return {
        update(env, p) {
          const t = ctx.currentTime;
          level.gain.setTargetAtTime(p.volume, t, 0.05);
          for (const fb of feedbacks) fb.gain.setTargetAtTime(0.3 + p.tail * 0.5, t, 0.1);
        }
      };
    }
  });
})();
