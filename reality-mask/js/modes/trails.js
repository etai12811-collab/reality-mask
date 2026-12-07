"use strict";
// מצב 2: שובלים. הדומם נקי, והנע משאיר עקבה, גם בתמונה וגם בקול
(() => {
  const W = 960, H = 540;
  let update, show, state, prev, copy, out;
  let flip = 0, fresh = true, since = 0, vanish = 0, lastStyle = -1;

  function setup() {
    if (!GL.floatOk) throw new Error("כרטיס המסך לא תומך בזיכרון הדרוש לשובלים.");
    copy = GL.program(`
      uniform sampler2D img; uniform vec2 res; out vec4 color;
      void main() { color = texture(img, gl_FragCoord.xy / res); }`);
    update = GL.program(`
      uniform sampler2D cur, prev, trail, bg;
      uniform float th, dt, len, stamp, init;
      uniform int style;
      uniform vec2 res;
      layout(location=0) out vec4 outTrail;
      layout(location=1) out vec4 outBg;
      vec3 soft(sampler2D t, vec2 uv) {          // טשטוש קל נגד רעש מצלמה
        vec2 px = 1.5 / res;
        vec3 c = texture(t, uv).rgb * 2.0;
        c += texture(t, uv + vec2(px.x, 0)).rgb + texture(t, uv - vec2(px.x, 0)).rgb;
        c += texture(t, uv + vec2(0, px.y)).rgb + texture(t, uv - vec2(0, px.y)).rgb;
        return c / 6.0;
      }
      void main() {
        vec2 uv = gl_FragCoord.xy / res;
        vec3 c = texture(cur, uv).rgb;
        if (init > 0.5) { outTrail = vec4(c, 0.0); outBg = vec4(c, 1.0); return; }
        vec3 s = soft(cur, uv);
        float move = smoothstep(th, th * 2.0, length(s - soft(prev, uv)));
        vec3 back = texture(bg, uv).rgb;
        float fg = smoothstep(th * 2.0, th * 4.0, length(s - back));
        vec4 t = texture(trail, uv);
        float keep = exp(-dt * 3.0 / len);
        float age = t.a * keep;
        if (style == 1) {
          outTrail = (stamp > 0.5 && fg > 0.5) ? vec4(c, 1.0) : vec4(t.rgb, age);
        } else {
          float a = max(move, age);
          if (style == 3) a = max(a, fg);
          outTrail = vec4(mix(c, t.rgb, a * keep), a);
        }
        float learn = 1.0 - exp(-dt * mix(0.6, 0.02, max(move, fg)));
        // עיר נעלמת: הרקע זז בצעדים קטנים אל מה שרואים רוב הזמן (קירוב לחציון),
        // ולכן מה שרק עובר כמעט לא משאיר בו סימן
        if (style == 4) outBg = vec4(back + clamp(c - back, vec3(-dt * 0.12), vec3(dt * 0.12)), 1.0);
        else outBg = vec4(mix(back, c, learn), 1.0);
      }`);
    show = GL.program(`
      uniform sampler2D cur, trail, bg;
      uniform int style;
      uniform vec2 res;
      uniform float vanish;
      out vec4 color;
      void main() {
        vec2 uv = gl_FragCoord.xy / res;
        vec3 c = texture(cur, uv).rgb;
        vec4 t = texture(trail, uv);
        vec3 o;
        if (style == 0) o = mix(t.rgb, c, 0.35);
        else if (style == 1) o = mix(c, t.rgb, smoothstep(0.03, 0.9, t.a) * 0.75);
        else if (style == 2) {
          vec3 tint = mix(vec3(0.1, 0.3, 1.0), vec3(1.0, 0.2, 0.1), smoothstep(0.1, 0.8, t.a));
          float w = smoothstep(0.03, 0.2, t.a) * (1.0 - smoothstep(0.85, 1.0, t.a));
          o = mix(c, tint * (0.35 + dot(t.rgb, vec3(0.5))), w * 0.85);
        } else if (style == 3) o = mix(c, texture(bg, uv).rgb, smoothstep(0.05, 0.4, t.a));
        // בהתחלה שובלים, ועם הזמן הם דועכים אל העיר הריקה
        else o = mix(mix(t.rgb, c, 0.35), texture(bg, uv).rgb, vanish);
        color = vec4(o, 1.0);
      }`);
    state = [GL.target(W, H, true, 2), GL.target(W, H, true, 2)];
    prev = GL.target(W, H);
    out = GL.target(W, H);
  }

  App.registerMode({
    id: "trails",
    name: "שובלים",
    params: [
      { id: "style", name: "סגנון", options: ["מריחה", "הכפלה", "צבע לפי גיל", "היעלמות", "עיר נעלמת"], value: 0 },
      { id: "fadeTime", name: "זמן עד שהעיר ריקה", min: 5, max: 90, step: 5, value: 25 },
      { id: "len", name: "אורך הזיכרון", min: 0.5, max: 15, step: 0.5, value: 3 },
      { id: "sens", name: "רגישות לתנועה", min: 0, max: 1, step: 0.05, value: 0.6 },
      { id: "echo", name: "הד", min: 0, max: 1, step: 0.1, value: 0.7 },
      { id: "shatter", name: "רסיסי קול", min: 0, max: 1, step: 0.1, value: 0.5 }
    ],

    enter() {
      if (!state) setup();
      fresh = true;
    },

    pulse() { fresh = true; },       // כפתור ◎: מתחילים מחדש

    status: () => lastStyle === 4 ? "נעלמת: " + Math.round(vanish * 100) + "%" : "",

    render(env, p) {
      // החלפת סגנון, או הזזת המבט בסגנון "עיר נעלמת", מתחילות מחדש
      if (p.style !== lastStyle) fresh = true;
      lastStyle = p.style;
      if (p.style === 4 && (env.motion.spread > 0.4 || env.rotation > 25)) fresh = true;
      vanish = fresh ? 0 : Math.min(1, vanish + env.dt / p.fadeTime);
      since += env.dt;
      const stamp = since >= 0.4 ? 1 : 0;
      if (stamp) since = 0;
      if (fresh) GL.draw(copy, { img: env.camera, res: [W, H] }, prev);
      const from = state[flip], to = state[1 - flip];
      const style = { int: p.style };
      GL.draw(update, {
        cur: env.camera, prev: prev.tex, trail: from.textures[0], bg: from.textures[1],
        th: 0.2 - 0.18 * p.sens, dt: env.dt, len: p.len, stamp, init: fresh ? 1 : 0, style, res: [W, H]
      }, to);
      GL.draw(show, { cur: env.camera, trail: to.textures[0], bg: to.textures[1], style, vanish, res: [W, H] }, out);
      if (env.newFrame) GL.draw(copy, { img: env.camera, res: [W, H] }, prev);
      flip = 1 - flip;
      fresh = false;
      return out.tex;
    },

    audio(kit) {
      const { ctx, input, out: dest, node, worklets } = kit;
      const dry = node("gain", { gain: 0.8 });
      input.connect(dry).connect(dest);

      // הד: ככל שיש יותר תנועה, הוא ארוך וחזק יותר, ונוטה לצד שבו זזים
      const send = node("gain", { gain: 0 });
      const delay = node("delay", { delayTime: 0.28 });
      const feedback = node("gain", { gain: 0 });
      const damp = node("filter", { type: "lowpass", frequency: 3200 });
      const pan = node("pan");
      input.connect(send).connect(delay).connect(damp);
      damp.connect(feedback).connect(delay);
      damp.connect(pan).connect(dest);

      const shatter = worklets ? node("shatter") : null;
      if (shatter) {
        const g = node("gain", { gain: 0.8 });
        input.connect(shatter).connect(g).connect(dest);
      }

      return {
        update(env, p) {
          const t = ctx.currentTime;
          const m = env.motion.amount;
          send.gain.setTargetAtTime(p.echo * Math.min(1, m * 1.5), t, 0.1);
          feedback.gain.setTargetAtTime(p.echo * Math.min(0.78, 0.25 + m), t, 0.3);
          pan.pan.setTargetAtTime(env.motion.side, t, 0.15);
          if (shatter) shatter.port.postMessage({ amount: p.shatter * Math.max(0, m - 0.25) * 1.4 });
        }
      };
    }
  });
})();
