// Rehearsal mode: no Agora keys needed. Browser speech recognition + speech synthesis,
// the server plays the interviewer with the same prompts. Same events as LiveSession.
import { Emitter } from './emitter.js';
import { api } from './api.js';

const SR = typeof window !== 'undefined' && (/** @type {any} */ (window).SpeechRecognition || /** @type {any} */ (window).webkitSpeechRecognition);

export class RehearsalSession extends Emitter {
  constructor(sessionId) {
    super();
    this.sessionId = sessionId;
    this.history = [];
    this.agentState = 'listening';
    this.buffer = '';
    this.turnN = 0;
    this.speechSupported = Boolean(SR);
    this.micOn = true;
  }

  async start() {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: 640, height: 480 } });
    } catch {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
    }
    if (this.stream) {
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(this.stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      this.levelTimer = setInterval(() => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        const user = Math.min(1, Math.sqrt(sum / buf.length) * 4);
        const agent = this.agentState === 'speaking' ? 0.25 + Math.random() * 0.6 * this.pulse : 0;
        this.pulse = Math.max(0.3, (this.pulse || 1) * 0.92);
        this.emit('level', { agent, user: this.micOn ? user : 0 });
      }, 90);
    }
    this.voice = pickVoice();
    if (SR) this.#startRecognition();
    return this;
  }

  attachSelfView(el) {
    if (this.stream && el) {
      el.srcObject = this.stream;
      el.play().catch(() => {});
    }
  }

  setMic(on) {
    this.micOn = on;
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = on));
  }
  setCam(on) {
    this.stream?.getVideoTracks().forEach((t) => (t.enabled = on));
  }

  /** Interviewer says a line (also recorded in the LLM history). */
  say(text) {
    const id = `assistant-${++this.turnN}`;
    this.history.push({ role: 'assistant', content: text });
    this.#setState('speaking');
    this.emit('transcript', { role: 'assistant', id, text, final: false });
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      if (this.voice) u.voice = this.voice;
      u.rate = 1.02;
      u.pitch = 1.05;
      u.onboundary = () => (this.pulse = 1);
      const done = () => {
        this.emit('transcript', { role: 'assistant', id, text, final: true });
        this.#setState('listening');
        resolve(undefined);
      };
      u.onend = done;
      u.onerror = done;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
      // Some browsers never fire onend for long text; safety net.
      setTimeout(() => this.agentState === 'speaking' && speechSynthesis.speaking === false && done(), text.length * 90 + 3000);
    });
  }

  /** Candidate turn from typing or speech. */
  async sendText(text) {
    text = text.trim();
    if (!text) return;
    const id = `user-${++this.turnN}`;
    this.emit('userStart');
    this.emit('transcript', { role: 'user', id, text, final: true });
    this.history.push({ role: 'user', content: text });
    this.#setState('thinking');
    const t0 = performance.now();
    try {
      const { text: reply } = await api.reply(this.sessionId, this.history);
      this.emit('latency', { ms: Math.round(performance.now() - t0) });
      await this.say(reply);
    } catch (e) {
      await this.say("Sorry, I lost my train of thought there for a second. Could you say that again?");
    }
  }

  #setState(st) {
    this.agentState = st;
    this.emit('state', st);
    // Don't let the interviewer's own voice be transcribed.
    if (this.rec) {
      if (st === 'listening' && this.micOn) this.#resumeRec();
      else this.#pauseRec();
    }
  }

  #startRecognition() {
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    this.rec = rec;
    this.recActive = false;
    let interimId = null;
    rec.onresult = (e) => {
      let finalText = '';
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      if (!interimId) {
        interimId = `user-live-${Date.now()}`;
        this.emit('userStart');
      }
      if (finalText) this.buffer += ' ' + finalText;
      const shown = (this.buffer + ' ' + interim).trim();
      if (shown) this.emit('transcript', { role: 'user', id: interimId, text: shown, final: false, interim: true });
      clearTimeout(this.silence);
      // Wait for a natural pause before treating the answer as finished.
      this.silence = setTimeout(() => {
        const full = (this.buffer + ' ' + interim).trim();
        this.buffer = '';
        if (full) this.emit('transcript', { role: 'user', id: interimId, text: full, final: true, drop: true });
        interimId = null;
        if (full) this.#submitSpoken(full);
      }, 2200);
    };
    rec.onend = () => {
      this.recActive = false;
      if (this.wantRec) this.#resumeRec();
    };
    rec.onerror = () => {};
    this.wantRec = true;
    this.#resumeRec();
  }
  #resumeRec() {
    this.wantRec = true;
    if (!this.recActive && this.rec) {
      try {
        this.rec.start();
        this.recActive = true;
      } catch {}
    }
  }
  #pauseRec() {
    this.wantRec = false;
    if (this.recActive) this.rec.stop();
  }
  async #submitSpoken(text) {
    // The interim bubble was already finalised; send without re-emitting a second bubble.
    this.history.push({ role: 'user', content: text });
    this.#setState('thinking');
    const t0 = performance.now();
    try {
      const { text: reply } = await api.reply(this.sessionId, this.history);
      this.emit('latency', { ms: Math.round(performance.now() - t0) });
      await this.say(reply);
    } catch {
      await this.say("Sorry, could you say that again?");
    }
  }

  async stop() {
    this.wantRec = false;
    this.rec?.abort();
    clearInterval(this.levelTimer);
    clearTimeout(this.silence);
    speechSynthesis.cancel();
    this.stream?.getTracks().forEach((t) => t.stop());
  }
}

function pickVoice() {
  const vs = speechSynthesis.getVoices();
  const prefs = [/Google UK English Female/i, /Samantha/i, /Microsoft (Aria|Jenny|Zira)/i, /en-GB/i, /en-US/i];
  for (const p of prefs) {
    const v = vs.find((x) => p.test(x.name) || p.test(x.lang));
    if (v) return v;
  }
  return vs[0];
}
if (typeof window !== 'undefined') speechSynthesis.onvoiceschanged = () => {};
