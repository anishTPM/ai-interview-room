// Live mode: Agora RTC in the browser + the Conversational AI agent (and Anam avatar) on the server side.
//
// Events emitted:
//   transcript {role:'user'|'assistant', id, text, final}
//   state      'listening' | 'thinking' | 'speaking'
//   avatar     IAgoraRTCRemoteVideoTrack | null
//   stats      {...}  (once a second)
//   latency    {ms}   (user stops talking -> interviewer starts)
//   level      {agent, user} audio levels 0..1
import AgoraRTC from 'agora-rtc-sdk-ng';
import { Emitter } from './emitter.js';

AgoraRTC.setLogLevel(3);

export class LiveSession extends Emitter {
  constructor(join) {
    super();
    this.j = join; // {appId, channel, uid, token, agentUid, avatarUid}
    this.client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
    this.chunks = new Map();
    this.turns = new Map();
    this.netQuality = { up: 0, down: 0 };
    this.lastUserFinalAt = 0;
    this.awaitingReply = false;
    this.agentState = 'listening';
  }

  async start() {
    const c = this.client;
    c.on('user-published', async (user, type) => {
      await c.subscribe(user, type);
      if (type === 'audio') {
        user.audioTrack.play();
        this.agentAudio = user.audioTrack;
      }
      if (type === 'video') this.emit('avatar', user.videoTrack);
    });
    c.on('user-unpublished', (user, type) => {
      if (type === 'video') this.emit('avatar', null);
    });
    c.on('stream-message', (_uid, data) => this.#onData(data));
    c.on('network-quality', (q) => (this.netQuality = { up: q.uplinkNetworkQuality, down: q.downlinkNetworkQuality }));

    await c.join(this.j.appId, this.j.channel, this.j.token, this.j.uid);
    try {
      this.mic = await AgoraRTC.createMicrophoneAudioTrack({ AEC: true, ANS: true, AGC: true });
      await c.publish([this.mic]);
    } catch (e) {
      // Keep the call alive so the interviewer can still be seen and heard.
      this.mic = null;
      queueMicrotask(() => this.emit('warning', 'Microphone is blocked or unavailable, so the interviewer can\'t hear you. Allow mic access and rejoin.'));
    }
    try {
      this.cam = await AgoraRTC.createCameraVideoTrack({ encoderConfig: '480p_1' });
    } catch {
      this.cam = null; // no camera is fine, it's only a self-view
    }
    this.#pollStats();
    return this;
  }

  setMic(on) {
    this.mic?.setEnabled(on);
  }
  setCam(on) {
    this.cam?.setEnabled(on);
  }

  // ---- transcripts over the RTC data stream ----
  #onData(data) {
    let text = new TextDecoder().decode(data);
    const parts = text.split('|');
    if (parts.length === 4 && /^\d+$/.test(parts[1]) && /^\d+$/.test(parts[2])) {
      // messageId|partIndex|total|base64 chunk
      const [mid, idx, total, b64] = parts;
      const arr = this.chunks.get(mid) || [];
      arr[Number(idx) - 1] = b64;
      this.chunks.set(mid, arr);
      if (arr.filter(Boolean).length < Number(total)) return;
      this.chunks.delete(mid);
      try {
        const bin = atob(arr.join(''));
        text = new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
      } catch {
        return;
      }
    }
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    this.#onMessage(msg);
  }

  #onMessage(m) {
    const d = typeof m.data === 'object' && m.data ? m.data : {};
    const object = String(m.object || m.type || '').toLowerCase();

    if (object.includes('state') || object === 'agent_state') {
      const raw = String(m.state ?? d.state ?? m.status ?? d.status ?? '').toLowerCase();
      const st = raw.includes('speak') ? 'speaking' : raw.includes('think') ? 'thinking' : 'listening';
      this.#setState(st);
      return;
    }
    if (!object.includes('transcription')) return;
    const role = object.startsWith('user') ? 'user' : 'assistant';
    const txt = m.text ?? d.text ?? m.transcript ?? d.transcript ?? m.content ?? '';
    const turnId = m.turn_id ?? d.turn_id ?? m.message_id ?? Date.now();
    const status = m.turn_status ?? d.turn_status;
    const final = m.final === true || m.is_final === true || d.final === true || status === 1 || status === 2 || status === '1' || status === 'final';
    const id = `${role}-${turnId}`;
    if (!txt) return;

    if (role === 'user') {
      if (!this.turns.has(id)) this.emit('userStart');
      if (final) {
        this.lastUserFinalAt = performance.now();
        this.awaitingReply = true;
        this.#setState('thinking');
      }
    } else {
      if (this.awaitingReply) {
        this.emit('latency', { ms: Math.round(performance.now() - this.lastUserFinalAt) });
        this.awaitingReply = false;
      }
      if (!final) this.#setState('speaking');
    }
    this.turns.set(id, true);
    this.emit('transcript', { role, id, text: txt, final });
  }

  #setState(st) {
    if (st === this.agentState) return;
    if (st === 'speaking' && this.awaitingReply) {
      this.emit('latency', { ms: Math.round(performance.now() - this.lastUserFinalAt) });
      this.awaitingReply = false;
    }
    this.agentState = st;
    this.emit('state', st);
  }

  // ---- Agora call-quality analytics ----
  #pollStats() {
    const tick = () => {
      const c = this.client;
      const rtc = c.getRTCStats();
      const ra = c.getRemoteAudioStats();
      const rv = c.getRemoteVideoStats();
      const la = c.getLocalAudioStats();
      // Empty until the first stats arrive; every field below falls back to 0.
      const agentA = ra[this.j.agentUid] || Object.values(ra)[0] || /** @type {any} */ ({});
      const avatarV = rv[this.j.avatarUid] || Object.values(rv)[0] || /** @type {any} */ ({});
      const mine = Object.values(la)[0] || {};
      const agentLevel = this.agentAudio?.getVolumeLevel?.() ?? 0;
      const userLevel = this.mic?.getVolumeLevel?.() ?? 0;
      this.emit('level', { agent: agentLevel, user: userLevel });
      this.emit('stats', {
        t: Date.now(),
        rtt: rtc.RTT ?? 0,
        uplinkKbps: Math.round((rtc.SendBitrate ?? 0) / 1000),
        downlinkKbps: Math.round((rtc.RecvBitrate ?? 0) / 1000),
        bandwidthKbps: Math.round((rtc.OutgoingAvailableBandwidth ?? 0)),
        netUp: this.netQuality.up,
        netDown: this.netQuality.down,
        agentAudioDelay: agentA.end2EndDelay ?? 0,
        agentAudioLoss: agentA.packetLossRate ?? 0,
        agentAudioFreeze: agentA.freezeRate ?? 0,
        avatarFps: avatarV.renderFrameRate ?? avatarV.receiveFrameRate ?? 0,
        avatarRes: avatarV.receiveResolutionWidth ? `${avatarV.receiveResolutionWidth}×${avatarV.receiveResolutionHeight}` : '',
        avatarKbps: Math.round((avatarV.receiveBitrate ?? 0) / 1000),
        avatarLoss: avatarV.packetLossRate ?? 0,
        avatarDelay: avatarV.end2EndDelay ?? 0,
        micKbps: Math.round((mine.sendBitrate ?? 0) / 1000),
      });
    };
    this.levelTimer = setInterval(() => {
      this.emit('level', { agent: this.agentAudio?.getVolumeLevel?.() ?? 0, user: this.mic?.getVolumeLevel?.() ?? 0 });
    }, 90);
    this.statsTimer = setInterval(tick, 1000);
  }

  async stop() {
    clearInterval(this.statsTimer);
    clearInterval(this.levelTimer);
    this.mic?.close();
    this.cam?.close();
    await this.client.leave().catch(() => {});
  }
}
