/**
 * Web Audio API Silly Buzzer & Spelling Bee Sound Synthesizer
 * 100% offline, zero external MP3/WAV dependencies.
 */
(function (global) {
  'use strict';

  const BUZZER_PRESETS = [
    { id: 'laser', label: 'Space Laser', emoji: '🔫' },
    { id: 'alien', label: 'UFO Wobble', emoji: '🛸' },
    { id: 'quack', label: 'Space Duck', emoji: '🦆' },
    { id: 'toot', label: 'Rocket Toot', emoji: '💨' },
    { id: 'boing', label: 'Moon Boing', emoji: '🌀' },
    { id: 'honk', label: 'Cosmic Horn', emoji: '🤡' },
    { id: 'ribbit', label: 'Astro Frog', emoji: '🐸' },
    { id: 'airhorn', label: 'Victory Horn', emoji: '📯' }
  ];

  let ctx = null;
  let muted = false;

  function getCtx() {
    if (muted) return null;
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) ctx = new AudioCtx();
    }
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function unlock() {
    getCtx();
  }

  function playBuzzer(soundId = 'laser') {
    const audio = getCtx();
    if (!audio) return;
    const now = audio.currentTime;

    switch (soundId) {
      case 'quack': {
        [0, 0.18].forEach(offset => {
          const osc = audio.createOscillator();
          const filter = audio.createBiquadFilter();
          const gain = audio.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(340, now + offset);
          osc.frequency.exponentialRampToValueAtTime(210, now + offset + 0.13);

          filter.type = 'bandpass';
          filter.frequency.setValueAtTime(950, now + offset);
          filter.frequency.linearRampToValueAtTime(500, now + offset + 0.13);
          filter.Q.value = 4;

          gain.gain.setValueAtTime(0.01, now + offset);
          gain.gain.linearRampToValueAtTime(0.45, now + offset + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.14);

          osc.connect(filter).connect(gain).connect(audio.destination);
          osc.start(now + offset);
          osc.stop(now + offset + 0.15);
        });
        break;
      }

      case 'toot': {
        const osc = audio.createOscillator();
        const lfo = audio.createOscillator();
        const lfoGain = audio.createGain();
        const gain = audio.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(115, now);
        osc.frequency.linearRampToValueAtTime(62, now + 0.48);

        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(28, now);
        lfoGain.gain.setValueAtTime(35, now);
        lfo.connect(lfoGain).connect(osc.frequency);

        gain.gain.setValueAtTime(0.35, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.5);

        osc.connect(gain).connect(audio.destination);
        osc.start(now);
        lfo.start(now);
        osc.stop(now + 0.52);
        lfo.stop(now + 0.52);
        break;
      }

      case 'boing': {
        const osc = audio.createOscillator();
        const lfo = audio.createOscillator();
        const lfoGain = audio.createGain();
        const gain = audio.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(160, now);
        osc.frequency.exponentialRampToValueAtTime(520, now + 0.42);

        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(18, now);
        lfoGain.gain.setValueAtTime(55, now);
        lfo.connect(lfoGain).connect(osc.frequency);

        gain.gain.setValueAtTime(0.42, now);
        gain.gain.exponentialRampToValueAtTime(0.005, now + 0.45);

        osc.connect(gain).connect(audio.destination);
        osc.start(now);
        lfo.start(now);
        osc.stop(now + 0.46);
        lfo.stop(now + 0.46);
        break;
      }

      case 'laser': {
        [0, 0.14, 0.28].forEach(offset => {
          const osc = audio.createOscillator();
          const gain = audio.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(1300, now + offset);
          osc.frequency.exponentialRampToValueAtTime(130, now + offset + 0.12);

          gain.gain.setValueAtTime(0.32, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.01, now + offset + 0.12);

          osc.connect(gain).connect(audio.destination);
          osc.start(now + offset);
          osc.stop(now + offset + 0.13);
        });
        break;
      }

      case 'honk': {
        [
          { freq: 440, start: 0, dur: 0.16 },
          { freq: 554.37, start: 0.17, dur: 0.24 }
        ].forEach(note => {
          const osc1 = audio.createOscillator();
          const osc2 = audio.createOscillator();
          const gain = audio.createGain();

          osc1.type = 'triangle';
          osc2.type = 'sawtooth';
          osc1.frequency.setValueAtTime(note.freq, now + note.start);
          osc2.frequency.setValueAtTime(note.freq * 1.015, now + note.start);

          gain.gain.setValueAtTime(0.28, now + note.start);
          gain.gain.exponentialRampToValueAtTime(0.01, now + note.start + note.dur);

          osc1.connect(gain);
          osc2.connect(gain);
          gain.connect(audio.destination);

          osc1.start(now + note.start);
          osc2.start(now + note.start);
          osc1.stop(now + note.start + note.dur + 0.01);
          osc2.stop(now + note.start + note.dur + 0.01);
        });
        break;
      }

      case 'ribbit': {
        [0, 0.22].forEach(offset => {
          const osc = audio.createOscillator();
          const gain = audio.createGain();
          osc.type = 'square';
          osc.frequency.setValueAtTime(95, now + offset);
          osc.frequency.exponentialRampToValueAtTime(290, now + offset + 0.12);

          gain.gain.setValueAtTime(0.26, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.01, now + offset + 0.13);

          osc.connect(gain).connect(audio.destination);
          osc.start(now + offset);
          osc.stop(now + offset + 0.14);
        });
        break;
      }

      case 'alien': {
        const osc = audio.createOscillator();
        const lfo = audio.createOscillator();
        const lfoGain = audio.createGain();
        const gain = audio.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(680, now);
        osc.frequency.linearRampToValueAtTime(980, now + 0.5);

        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(14, now);
        lfoGain.gain.setValueAtTime(160, now);

        lfo.connect(lfoGain).connect(osc.frequency);
        gain.gain.setValueAtTime(0.36, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.52);

        osc.connect(gain).connect(audio.destination);
        osc.start(now);
        lfo.start(now);
        osc.stop(now + 0.53);
        lfo.stop(now + 0.53);
        break;
      }

      case 'airhorn':
      default: {
        const freqs = [392, 493.88, 587.33];
        freqs.forEach(f => {
          const osc = audio.createOscillator();
          const gain = audio.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(f, now);
          gain.gain.setValueAtTime(0.18, now);
          gain.gain.exponentialRampToValueAtTime(0.01, now + 0.48);
          osc.connect(gain).connect(audio.destination);
          osc.start(now);
          osc.stop(now + 0.5);
        });
        break;
      }
    }
  }

  function playGameEffect(type) {
    const audio = getCtx();
    if (!audio) return;
    const now = audio.currentTime;

    if (type === 'key') {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.05);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.005, now + 0.06);
      osc.connect(gain).connect(audio.destination);
      osc.start(now);
      osc.stop(now + 0.065);
      return;
    }

    if (type === 'reveal') {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + i * 0.055);
        gain.gain.setValueAtTime(0.22, now + i * 0.055);
        gain.gain.exponentialRampToValueAtTime(0.005, now + i * 0.055 + 0.22);
        osc.connect(gain).connect(audio.destination);
        osc.start(now + i * 0.055);
        osc.stop(now + i * 0.055 + 0.24);
      });
      return;
    }

    if (type === 'warp') {
      // Cosmic warp boost ascending synth sweep
      [0, 0.09, 0.18, 0.27].forEach((offset, i) => {
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(330 + i * 220, now + offset);
        osc.frequency.exponentialRampToValueAtTime(880 + i * 330, now + offset + 0.22);
        gain.gain.setValueAtTime(0.22, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.005, now + offset + 0.24);
        osc.connect(gain).connect(audio.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.25);
      });
      return;
    }

    if (type === 'correct') {
      // Rocket thruster launch + celebratory sparkle chord
      const duration = 1.25;
      const sampleRate = audio.sampleRate;
      const bufferSize = Math.floor(sampleRate * duration);
      const noiseBuffer = audio.createBuffer(1, bufferSize, sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // 1. Ascending rocket whistle
      const whistle = audio.createOscillator();
      const whistleGain = audio.createGain();
      whistle.type = 'sine';
      whistle.frequency.setValueAtTime(420, now);
      whistle.frequency.exponentialRampToValueAtTime(1680, now + 0.36);
      whistleGain.gain.setValueAtTime(0.02, now);
      whistleGain.gain.linearRampToValueAtTime(0.22, now + 0.08);
      whistleGain.gain.exponentialRampToValueAtTime(0.005, now + 0.38);
      whistle.connect(whistleGain).connect(audio.destination);
      whistle.start(now);
      whistle.stop(now + 0.4);

      // 2. Thruster rumble
      const blast = audio.createBufferSource();
      blast.buffer = noiseBuffer;
      const blastFilter = audio.createBiquadFilter();
      blastFilter.type = 'bandpass';
      blastFilter.frequency.setValueAtTime(900, now);
      blastFilter.frequency.exponentialRampToValueAtTime(2400, now + 0.45);
      const blastGain = audio.createGain();
      blastGain.gain.setValueAtTime(0.32, now);
      blastGain.gain.exponentialRampToValueAtTime(0.005, now + 0.5);
      blast.connect(blastFilter).connect(blastGain).connect(audio.destination);
      blast.start(now, 0, 0.52);

      // 3. Victory chime notes
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = 'triangle';
        const t = now + 0.18 + i * 0.07;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.24, t);
        gain.gain.exponentialRampToValueAtTime(0.005, t + 0.28);
        osc.connect(gain).connect(audio.destination);
        osc.start(t);
        osc.stop(t + 0.3);
      });
      return;
    }

    if (type === 'wrong') {
      const womps = [
        { startFreq: 233.08, endFreq: 207.65, t: 0, d: 0.28 },
        { startFreq: 196.0, endFreq: 138.59, t: 0.3, d: 0.55 }
      ];
      womps.forEach(w => {
        const osc = audio.createOscillator();
        const filter = audio.createBiquadFilter();
        const gain = audio.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(w.startFreq, now + w.t);
        osc.frequency.exponentialRampToValueAtTime(w.endFreq, now + w.t + w.d);

        filter.type = 'lowpass';
        filter.Q.value = 3.0;
        filter.frequency.setValueAtTime(1000, now + w.t);
        filter.frequency.exponentialRampToValueAtTime(240, now + w.t + w.d);

        gain.gain.setValueAtTime(0.01, now + w.t);
        gain.gain.linearRampToValueAtTime(0.26, now + w.t + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.005, now + w.t + w.d);

        osc.connect(filter).connect(gain).connect(audio.destination);
        osc.start(now + w.t);
        osc.stop(now + w.t + w.d + 0.02);
      });
      return;
    }

    if (type === 'fanfare') {
      const seq = [
        { f: 523.25, t: 0, d: 0.12 },
        { f: 523.25, t: 0.14, d: 0.12 },
        { f: 523.25, t: 0.28, d: 0.12 },
        { f: 659.25, t: 0.42, d: 0.32 },
        { f: 587.33, t: 0.76, d: 0.22 },
        { f: 659.25, t: 1.0, d: 0.22 },
        { f: 783.99, t: 1.24, d: 0.6 }
      ];
      seq.forEach(n => {
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(n.f, now + n.t);
        gain.gain.setValueAtTime(0.28, now + n.t);
        gain.gain.exponentialRampToValueAtTime(0.005, now + n.t + n.d);
        osc.connect(gain).connect(audio.destination);
        osc.start(now + n.t);
        osc.stop(now + n.t + n.d + 0.02);
      });
    }
  }

  function toggleMute() {
    muted = !muted;
    return muted;
  }

  function isMuted() {
    return muted;
  }

  global.SoundEngine = {
    BUZZER_PRESETS,
    unlock,
    playBuzzer,
    playGameEffect,
    toggleMute,
    isMuted
  };
})(window);
