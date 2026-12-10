/**
 * Synthesized Web Audio API chess sound effects (zero external audio files).
 * Produces crisp wooden taps, capture snaps, double-tap castling, check alerts,
 * promotion chimes, and game-over cadences.
 */
(function (global) {
  'use strict';

  class ChessAudio {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.noiseBuffer = null;
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (!this.noiseBuffer && this.ctx) {
        const length = Math.floor(this.ctx.sampleRate * 0.12);
        const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        this.noiseBuffer = buffer;
      }
      return this.ctx;
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
    }

    isMuted() {
      return this.muted;
    }

    playWoodKnock(timeOffset = 0, pitchStart = 195, pitchEnd = 82, volume = 0.28, noiseFreq = 950) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const t = ctx.currentTime + timeOffset;

      // Body thump
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(pitchStart, t);
      osc.frequency.exponentialRampToValueAtTime(pitchEnd, t + 0.05);

      oscGain.gain.setValueAtTime(volume, t);
      oscGain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);

      osc.connect(oscGain);
      oscGain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.07);

      // Tactile wooden transient click
      if (this.noiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(noiseFreq, t);
        filter.Q.setValueAtTime(2.2, t);

        const noiseGain = ctx.createGain();
        noiseGain.gain.setValueAtTime(volume * 0.55, t);
        noiseGain.gain.exponentialRampToValueAtTime(0.001, t + 0.025);

        noise.connect(filter);
        filter.connect(noiseGain);
        noiseGain.connect(ctx.destination);
        noise.start(t);
        noise.stop(t + 0.03);
      }
    }

    playMove() {
      this.playWoodKnock(0, 195, 85, 0.26, 900);
    }

    playCapture() {
      this.playWoodKnock(0, 250, 95, 0.34, 1450);
      this.playWoodKnock(0.014, 140, 65, 0.2, 650);
    }

    playCastle() {
      this.playWoodKnock(0, 190, 82, 0.24, 880);
      this.playWoodKnock(0.085, 220, 95, 0.26, 1020);
    }

    playCheck() {
      this.playWoodKnock(0, 220, 90, 0.22, 1100);
      const ctx = this.ensureContext();
      if (!ctx) return;

      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, t);
      osc.frequency.exponentialRampToValueAtTime(520, t + 0.16);

      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.19);
    }

    playPromote() {
      this.playWoodKnock(0, 210, 90, 0.22, 950);
      const ctx = this.ensureContext();
      if (!ctx) return;

      const notes = [523.25, 659.25, 783.99];
      notes.forEach((freq, idx) => {
        const t = ctx.currentTime + idx * 0.055;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.11, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.19);
      });
    }

    playGameEnd(outcome = 'win') {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const seq =
        outcome === 'win'
          ? [523.25, 659.25, 783.99, 1046.5]
          : outcome === 'draw'
          ? [440, 392, 440]
          : [392, 349.23, 293.66];

      seq.forEach((freq, i) => {
        const t = ctx.currentTime + i * 0.095;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.13, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.35);
      });
    }

    playLowTime() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, t);
      gain.gain.setValueAtTime(0.05, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.04);
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ChessAudio };
  } else {
    global.ChessAudio = ChessAudio;
  }
})(typeof window !== 'undefined' ? window : globalThis);
