"use strict";
// מנוע השמע: מיקרופון -> גרף של המצב הנוכחי -> עוצמה -> מגביל -> אוזניות

// מעבדי שמע שרצים בתהליכון נפרד
const WORKLETS = `
class Stretch extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(sampleRate * 45);
    this.w = 0; this.read = 0; this.lag = 0; this.rate = 1; this.grain = false;
    this.size = Math.floor(sampleRate * 0.12);
    // ארבעה גרגירים חופפים, כדי שלא יישמע רטט
    this.grains = [0, 1, 2, 3].map(n => ({ start: 0, i: Math.floor(this.size * n / 4) }));
    this.port.onmessage = e => Object.assign(this, e.data);
  }
  sample(pos) {
    const n = this.buf.length;
    const p = ((pos % n) + n) % n, i = Math.floor(p), f = p - i;
    // אינטרפולציה חלקה (Hermite), פחות עיוות בהאטה
    const b = this.buf, a = b[(i - 1 + n) % n], c = b[i], d = b[(i + 1) % n], e = b[(i + 2) % n];
    return c + 0.5 * f * (d - a + f * (2 * a - 5 * c + 4 * d - e + f * (3 * (c - d) + e - a)));
  }
  process(inputs, outputs) {
    const input = inputs[0][0], out = outputs[0][0];
    for (let k = 0; k < out.length; k++) {
      this.buf[this.w % this.buf.length] = input ? input[k] : 0;
      this.w++;
      const target = this.w - Math.max(this.lag * sampleRate, 256);
      if (this.grain) {                 // מתיחה בגרגירים: גובה הקול נשמר
        let v = 0;
        for (const g of this.grains) {
          if (g.i >= this.size) {
            g.i = 0;
            g.start = Math.min(target - Math.random() * sampleRate * 0.012, this.w - this.size - 3);
          }
          v += this.sample(g.start + g.i) * Math.sin(Math.PI * g.i / this.size) ** 2;
          g.i++;
        }
        out[k] = v * 0.5;
        this.read = target;
      } else {                          // כמו סרט: האטה מנמיכה את הקול
        if (Math.abs(this.read - target) > sampleRate * 0.4) this.read = target;
        this.read += this.rate + (target - this.read) * 0.00002;
        this.read = Math.min(this.read, this.w - 2);
        out[k] = this.sample(this.read);
      }
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    return true;
  }
}

class Shatter extends AudioWorkletProcessor {   // רסיסים: חתיכות קול שמתפזרות לצדדים
  constructor() {
    super();
    this.buf = new Float32Array(sampleRate * 2);
    this.w = 0; this.amount = 0; this.grains = [];
    this.port.onmessage = e => Object.assign(this, e.data);
  }
  process(inputs, outputs) {
    const input = inputs[0][0], L = outputs[0][0], R = outputs[0][1] || outputs[0][0];
    const n = this.buf.length;
    for (let k = 0; k < L.length; k++) {
      this.buf[this.w % n] = input ? input[k] : 0;
      this.w++;
      if (this.grains.length < 14 && Math.random() < this.amount * 40 / sampleRate) {
        const size = Math.floor(sampleRate * (0.03 + Math.random() * 0.09));
        const speed = [0.5, 1, 1, 1.5, 2][Math.floor(Math.random() * 5)];
        this.grains.push({ pos: this.w - size * 2 - Math.random() * sampleRate * 0.8, i: 0, size, speed, pan: Math.random() });
      }
      let l = 0, r = 0;
      for (const g of this.grains) {
        const p = Math.floor(g.pos + g.i * g.speed);
        const v = this.buf[((p % n) + n) % n] * Math.sin(Math.PI * g.i / g.size);
        l += v * (1 - g.pan); r += v * g.pan;
        g.i++;
      }
      if (this.grains.length && this.grains.some(g => g.i >= g.size)) this.grains = this.grains.filter(g => g.i < g.size);
      L[k] = l; R[k] = r;
    }
    return true;
  }
}
class Clean extends AudioWorkletProcessor {   // מחליש בעדינות את רחש הרקע
  constructor() {
    super();
    this.env = 0; this.gain = 1; this.amount = 0.5;
    this.port.onmessage = e => Object.assign(this, e.data);
  }
  process(inputs, outputs) {
    const input = inputs[0], output = outputs[0];
    if (!input.length) return true;
    const threshold = this.amount * 0.025;
    for (let k = 0; k < output[0].length; k++) {
      const level = Math.abs(input[0][k]);
      this.env += (level - this.env) * (level > this.env ? 0.02 : 0.0004);
      const target = threshold > 0 ? Math.min(1, Math.pow(this.env / threshold, 2)) : 1;
      this.gain += (target - this.gain) * 0.003;
      for (let c = 0; c < output.length; c++) output[c][k] = (input[c] || input[0])[k] * this.gain;
    }
    return true;
  }
}

class Shards extends AudioWorkletProcessor {  // רסיסי זמן: קולות מרגעים שונים, מפוזרים במרחב
  constructor() {
    super();
    this.buf = new Float32Array(sampleRate * 6);
    this.w = 0; this.broken = 0;
    this.voices = Array.from({ length: 6 }, () => ({ i: 0, size: 0, start: 0, speed: 1, pan: 0.5, wait: Math.random() * sampleRate }));
    this.port.onmessage = e => Object.assign(this, e.data);
  }
  process(inputs, outputs) {
    const input = inputs[0][0], L = outputs[0][0], R = outputs[0][1] || outputs[0][0];
    const n = this.buf.length;
    for (let k = 0; k < L.length; k++) {
      this.buf[this.w % n] = input ? input[k] : 0;
      this.w++;
      let l = 0, r = 0;
      for (const v of this.voices) {
        if (v.wait > 0) { v.wait--; continue; }
        if (v.i >= v.size) {
          v.i = 0;
          v.size = Math.floor(sampleRate * (0.15 + Math.random() * 0.35));
          v.speed = [0.5, 0.75, 1, 1, 1, 1.5][Math.floor(Math.random() * 6)];
          const delay = (0.1 + Math.random() * 4 * this.broken) * sampleRate;
          v.start = this.w - delay - v.size * v.speed;
          v.pan = Math.random();
          v.wait = Math.floor(Math.random() * sampleRate * 0.5 * (1 - this.broken));
          continue;
        }
        const p = v.start + v.i * v.speed, i = Math.floor(p), f = p - i;
        const a = this.buf[((i % n) + n) % n], b = this.buf[(((i + 1) % n) + n) % n];
        const s = (a + (b - a) * f) * Math.sin(Math.PI * v.i / v.size) ** 2;
        l += s * (1 - v.pan); r += s * v.pan;
        v.i++;
      }
      L[k] = l * 0.8; R[k] = r * 0.8;
    }
    return true;
  }
}
registerProcessor("clean", Clean);
registerProcessor("shards", Shards);
registerProcessor("stretch", Stretch);
registerProcessor("shatter", Shatter);
`;

const Sound = {
  ctx: null, mic: null, master: null, analyser: null, worklets: false, current: null,

  async init(stream) {
    // מרווח קטן (40 אלפיות) כדי למנוע קטיעות כשהמסך עמוס
    const ctx = this.ctx = new AudioContext({ latencyHint: 0.04 });
    ctx.resume().catch(() => {});     // בלי לחיצה קודמת הדפדפן עשוי להשאיר אותו מושהה, ולכן לא ממתינים
    const limiter = ctx.createDynamicsCompressor();   // מגן על האוזניים מפיצוצים
    limiter.threshold.value = -8;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    this.master = ctx.createGain();
    this.master.connect(limiter).connect(ctx.destination);
    this.mic = ctx.createGain();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0;    // הצבע נקבע לפי הצליל הנוכחי, לא הקודם
    this.data = new Float32Array(this.analyser.fftSize);
    this.mic.connect(this.analyser);
    // שני מדים נפרדים לשמאל ולימין, אם המיקרופון נותן סטריאו
    this.splitter = ctx.createChannelSplitter(2);
    this.sides = [0, 1].map(i => {
      const a = ctx.createAnalyser();
      a.fftSize = 1024;
      this.splitter.connect(a, i);
      return a;
    });
    this.mic.connect(this.splitter);
    this.spectrum = new Float32Array(this.analyser.frequencyBinCount);

    // בקובץ מקומי חלק מהדפדפנים חוסמים blob, ולכן יש גם ניסיון שני
    const urls = [
      () => URL.createObjectURL(new Blob([WORKLETS], { type: "application/javascript" })),
      () => "data:application/javascript;charset=utf-8," + encodeURIComponent(WORKLETS)
    ];
    for (const url of urls) {
      try { await ctx.audioWorklet.addModule(url()); this.worklets = true; break; }
      catch (e) { console.warn("worklet", e); }
    }

    // שרשרת הכניסה: מסנן רעמים נמוכים, ואז ניקוי רחש
    this.entry = ctx.createBiquadFilter();
    this.entry.type = "highpass";
    this.entry.frequency.value = 90;
    if (this.worklets) {
      this.clean = new AudioWorkletNode(ctx, "clean");
      this.entry.connect(this.clean).connect(this.mic);
    } else this.entry.connect(this.mic);
    this.setStream(stream);
  },

  source: null,
  setStream(stream) {
    this.source?.disconnect();
    this.source = null;
    this.stereo = false;
    if (stream && stream.getAudioTracks().length) {
      this.source = this.ctx.createMediaStreamSource(stream);
      this.source.connect(this.entry);
    }
  },

  // צלילי ממשק קצרים, בעוצמה נמוכה: tick (פתיח), enter (כניסה), switch (מעבר מצב)
  cue(kind) {
    if (!this.ctx || this.ctx.state !== "running") return;
    const t = this.ctx.currentTime;
    const blip = (from, to, start, length, volume) => {
      const osc = this.ctx.createOscillator(), env = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(from, t + start);
      osc.frequency.exponentialRampToValueAtTime(to, t + start + length);
      env.gain.setValueAtTime(0.0001, t + start);
      env.gain.exponentialRampToValueAtTime(volume, t + start + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, t + start + length);
      osc.connect(env).connect(this.master);
      osc.onended = () => env.disconnect();
      osc.start(t + start);
      osc.stop(t + start + length + 0.05);
    };
    if (kind === "tick") { blip(220, 1400, 0, 1.2, 0.05); }
    else if (kind === "enter") { blip(300, 1200, 0, 0.6, 0.07); blip(600, 2400, 0.1, 0.5, 0.04); }
    else if (kind === "switch") { blip(900, 500, 0, 0.18, 0.06); blip(500, 1300, 0.16, 0.3, 0.06); }
  },

  setClean(amount) { this.clean?.port.postMessage({ amount }); },

  // חלל (reverb) שנבנה בקוד: רעש דועך, שהולך ונעשה עמום
  impulses: {},
  impulse(seconds) {
    if (!this.impulses[seconds]) {
      const rate = this.ctx.sampleRate, length = Math.floor(rate * seconds);
      const buffer = this.ctx.createBuffer(2, length, rate);
      for (let c = 0; c < 2; c++) {
        const data = buffer.getChannelData(c);
        let smooth = 0;
        for (let i = 0; i < length; i++) {
          const t = i / length;
          smooth += (Math.random() * 2 - 1 - smooth) * (0.9 - 0.75 * t);
          data[i] = smooth * Math.pow(1 - t, 3) * Math.min(1, i / (rate * 0.012));
        }
      }
      this.impulses[seconds] = buffer;
    }
    return this.impulses[seconds];
  },

  // עוצמת המיקרופון הרגעית
  level() {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.data);
    let sum = 0;
    for (const v of this.data) sum += v * v;
    return Math.sqrt(sum / this.data.length);
  },

  stereo: false,

  // אופי הצליל ברגע זה: מרכז התדרים, כמה הוא "רעשי", ומאיזה צד (-1 שמאל, 1 ימין)
  tone() {
    const result = { centroid: 800, flatness: 0, side: 0 };
    if (!this.analyser) return result;
    this.analyser.getFloatFrequencyData(this.spectrum);
    const hz = this.ctx.sampleRate / this.analyser.fftSize;
    let sum = 0, weighted = 0, logs = 0, n = 0;
    for (let i = Math.ceil(100 / hz); i < Math.min(this.spectrum.length, 8000 / hz); i++) {
      const power = Math.pow(10, Math.max(-120, this.spectrum[i]) / 10);
      sum += power;
      weighted += power * i * hz;
      logs += Math.log(power);
      n++;
    }
    if (sum > 0 && n) {
      result.centroid = weighted / sum;
      result.flatness = Math.exp(logs / n) / (sum / n);
    }
    // כיוון לפי שני דברים: איזה מיקרופון שומע חזק יותר, ואיזה שומע קודם
    this.pair ??= [new Float32Array(1024), new Float32Array(1024)];
    const [L, R] = this.pair;
    this.sides[0].getFloatTimeDomainData(L);
    this.sides[1].getFloatTimeDomainData(R);
    const power = a => a.reduce((s, v) => s + v * v, 0);
    const pl = power(L), pr = power(R);
    const left = Math.sqrt(pl / L.length), right = Math.sqrt(pr / R.length);

    // ההשהיה המרבית בין המיקרופונים: כ-16 ס״מ חלקי מהירות הקול
    const max = Math.round(this.ctx.sampleRate * 0.16 / 343);
    let lag = 0, best = 0;
    if (pl > 0 && pr > 0) {
      for (let d = -max; d <= max; d++) {
        let sum = 0;
        for (let i = max; i < L.length - max; i++) sum += L[i] * R[i - d];
        if (sum > best) { best = sum; lag = d; }
      }
    }
    const match = best / (Math.sqrt(pl * pr) || 1);      // כמה שני הערוצים דומים אחרי ההזזה

    // סטריאו אמיתי: שני הערוצים פעילים ולא זהים
    if (right > 0.002 && (Math.abs(left - right) > (left + right) * 0.01 || (lag !== 0 && match > 0.4))) this.stereo = true;
    if (this.stereo && left + right > 0) {
      const byLevel = Math.max(-1, Math.min(1, (right - left) / (left + right) * 3));
      const byTime = lag / max;                          // חיובי: הימני שמע קודם
      result.side = match > 0.4 ? Math.max(-1, Math.min(1, byTime * 0.8 + byLevel * 0.4)) : byLevel;
      this.side = result.side;
    }
    return result;
  },

  side: 0,

  setVolume(v) {
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  },

  // מחליף את גרף השמע לזה של המצב החדש
  use(mode) {
    if (!this.ctx) return;
    if (this.current) {
      this.current.dispose();
      this.current = null;
    }
    if (!mode.audio) return;
    const nodes = [], sources = [];
    const out = this.ctx.createGain();
    out.connect(this.master);
    nodes.push(out);
    const kit = {
      ctx: this.ctx, input: this.mic, out, worklets: this.worklets,
      reverb: seconds => {
        const n = this.ctx.createConvolver();
        n.buffer = this.impulse(seconds);
        nodes.push(n);
        return n;
      },
      // יוצר צומת וזוכר אותו כדי לנתק אחר כך
      node: (type, settings = {}) => {
        const n = type === "gain" ? this.ctx.createGain()
          : type === "delay" ? this.ctx.createDelay(2)
          : type === "filter" ? this.ctx.createBiquadFilter()
          : type === "pan" ? this.ctx.createStereoPanner()
          : type === "osc" ? this.ctx.createOscillator()
          : new AudioWorkletNode(this.ctx, type, { outputChannelCount: [2] });
        for (const [key, value] of Object.entries(settings)) {
          if (n[key] instanceof AudioParam) n[key].value = value; else n[key] = value;
        }
        nodes.push(n);
        if (type === "osc") { n.start(); sources.push(n); }
        return n;
      }
    };
    const graph = mode.audio(kit);
    this.current = {
      update: graph.update,
      dispose: () => {
        sources.forEach(s => s.stop());
        nodes.forEach(n => n.disconnect());
        // מנתקים את המיקרופון מהגרף הישן, ומחברים מחדש רק את המד
        this.mic.disconnect();
        this.mic.connect(this.analyser);
        this.mic.connect(this.splitter);
      }
    };
  }
};
