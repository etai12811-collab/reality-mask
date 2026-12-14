"use strict";
// התצוגה: מסך אחד או שתי עיניים למשקפת, תיקון עדשות, חידוד, וכותרות הולוגרמה מעל התמונה

const View = {
  canvas: null, program: null, hud: null, hudCtx: null, hudTex: null, hudAlpha: 0,

  init(canvas) {
    this.canvas = canvas;
    this.program = GL.program(`
      uniform sampler2D img, hud;
      uniform vec2 res;
      uniform float vr, sep, size, lens, zoom, mirror, hudAlpha, imgAspect, sharp;
      out vec4 color;

      vec3 sampleImage(vec2 uv) { return texture(img, uv).rgb; }

      void main() {
        vec2 s = gl_FragCoord.xy / res;
        s.y = 1.0 - s.y;                                  // מכאן y=0 למעלה
        float eyeW = vr > 0.5 ? res.x * 0.5 : res.x;
        vec2 px = vec2(s.x * res.x, s.y * res.y);
        float side = 0.0;
        if (vr > 0.5) side = px.x < eyeW ? -1.0 : 1.0;
        vec2 center = vec2(vr > 0.5 ? eyeW * (side < 0.0 ? 0.5 : 1.5) : eyeW * 0.5, res.y * 0.5);
        center.x += side * sep * eyeW * 0.5;
        vec2 p = (px - center) / (res.y * 0.5);           // 1 = חצי גובה המסך
        float k = vr > 0.5 ? lens : 0.0;
        p *= 1.0 + k * dot(p, p);                         // תיקון חבית לעדשות
        if (vr > 0.5) p /= size;

        // ממלאים את שטח העין בתמונה, בלי למתוח אותה
        float fit = vr > 0.5 ? 1.0 : max(1.0, (res.x / res.y) / imgAspect);
        vec2 uv = vec2(p.x / (2.0 * imgAspect), p.y / 2.0) / (fit * zoom) + 0.5;
        if (mirror > 0.5) uv.x = 1.0 - uv.x;
        vec3 c = vec3(0.0);
        if (all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)))) {
          c = sampleImage(uv);
          if (sharp > 0.0) {                              // חידוד עדין (unsharp mask)
            vec2 d = 1.0 / vec2(textureSize(img, 0));
            vec3 blur = (sampleImage(uv + vec2(d.x, 0.0)) + sampleImage(uv - vec2(d.x, 0.0))
                       + sampleImage(uv + vec2(0.0, d.y)) + sampleImage(uv - vec2(0.0, d.y))) * 0.25;
            c = clamp(c + (c - blur) * sharp, 0.0, 1.0);
          }
        }
        if (vr > 0.5 && (px.x < eyeW) != (side < 0.0)) c = vec3(0.0);

        vec2 h = p / vec2(1.7, 1.2) + 0.5;                // אזור הכותרות במרכז
        if (all(greaterThanEqual(h, vec2(0.0))) && all(lessThanEqual(h, vec2(1.0)))) {
          vec4 m = texture(hud, h);
          // הולוגרמה: מוסיפים אור, והרקע מוחשך מעט מאחורי האותיות כדי שיהיו קריאות
          c = c * (1.0 - m.a * hudAlpha * 0.4) + m.rgb * m.a * hudAlpha;
        }
        color = vec4(c, 1.0);
      }`);
    this.hud = Object.assign(document.createElement("canvas"), { width: Holo.W, height: Holo.H });
    this.hudCtx = this.hud.getContext("2d");
    this.hudTex = GL.texture(Holo.W, Holo.H);
  },

  resize() {
    const scale = Math.min(devicePixelRatio || 1, 3200 / Math.max(innerWidth, 1));
    const w = Math.round(innerWidth * scale), h = Math.round(innerHeight * scale);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  },

  uploadHud() {
    const gl = GL.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.hudTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.hud);
  },

  show(texture, o) {
    this.resize();
    GL.draw(this.program, {
      img: texture, hud: this.hudTex,
      res: [this.canvas.width, this.canvas.height],
      vr: o.vr, sep: o.sep, size: o.size, lens: o.lens, zoom: o.zoom,
      mirror: o.mirror, hudAlpha: this.hudAlpha, imgAspect: o.aspect, sharp: o.sharp
    }, null, this.canvas.width, this.canvas.height);
  }
};
