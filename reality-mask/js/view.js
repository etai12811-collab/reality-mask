"use strict";
// התצוגה: מסך אחד או שתי עיניים למשקפת, תיקון עדשות, ותפריט שנראה בתוך המשקפת

const View = {
  canvas: null, program: null, hud: null, hudCtx: null, hudTex: null, hudAlpha: 0,

  init(canvas) {
    this.canvas = canvas;
    this.program = GL.program(`
      uniform sampler2D img, hud;
      uniform vec2 res;
      uniform float vr, sep, size, lens, zoom, mirror, hudAlpha, imgAspect;
      out vec4 color;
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
        if (all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)))) c = texture(img, uv).rgb;
        if (vr > 0.5 && (px.x < eyeW) != (side < 0.0)) c = vec3(0.0);

        vec2 h = p / vec2(1.7, 1.2) + 0.5;                // אזור התפריט במרכז
        if (all(greaterThanEqual(h, vec2(0.0))) && all(lessThanEqual(h, vec2(1.0)))) {
          vec4 m = texture(hud, h);
          c = mix(c, m.rgb, m.a * hudAlpha);
        }
        color = vec4(c, 1.0);
      }`);
    this.hud = Object.assign(document.createElement("canvas"), { width: 680, height: 480 });
    this.hudCtx = this.hud.getContext("2d");
    this.hudTex = GL.texture(680, 480);
  },

  resize() {
    const scale = Math.min(devicePixelRatio || 1, 2200 / Math.max(innerWidth, 1));
    const w = Math.round(innerWidth * scale), h = Math.round(innerHeight * scale);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  },

  // title, rows = [{label, value, selected}], footer
  drawHud(title, rows, footer) {
    const c = this.hudCtx;
    c.clearRect(0, 0, 680, 480);
    c.direction = "rtl";
    c.textBaseline = "middle";
    const visible = Math.min(rows.length, 6);
    const height = 70 + visible * 52 + (footer ? 46 : 0);
    const top = (480 - height) / 2;
    c.fillStyle = "rgba(0,0,0,0.72)";
    c.fillRect(40, top, 600, height);
    c.textAlign = "center";
    c.fillStyle = "#9fe0ff";
    c.font = "bold 40px system-ui, Arial";
    c.fillText(title, 340, top + 38);

    const selected = Math.max(0, rows.findIndex(r => r.selected));
    const first = Math.max(0, Math.min(selected - 2, rows.length - visible));
    c.font = "30px system-ui, Arial";
    rows.slice(first, first + visible).forEach((row, i) => {
      const y = top + 96 + i * 52;
      if (row.selected) {
        c.fillStyle = "rgba(255,255,255,0.2)";
        c.fillRect(52, y - 24, 576, 48);
      }
      c.fillStyle = "#fff";
      c.textAlign = "right";
      c.fillText(row.label, 610, y);
      c.textAlign = "left";
      c.fillText(row.value, 70, y);
    });
    if (footer) {
      c.textAlign = "center";
      c.fillStyle = "#bbb";
      c.font = "22px system-ui, Arial";
      c.fillText(footer, 340, top + height - 26);
    }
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
      mirror: o.mirror, hudAlpha: this.hudAlpha, imgAspect: o.aspect
    }, null, this.canvas.width, this.canvas.height);
  }
};
