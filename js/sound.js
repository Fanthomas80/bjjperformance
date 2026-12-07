// Generated beeps via Web Audio (no audio files). iOS requires a user gesture to unlock audio,
// and sounds only play while the app is in the foreground.

let audioContext = null;

export function unlockAudio() {
  try {
    if (!audioContext) {
      const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctor) return;
      audioContext = new Ctor();
    }
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
  } catch {
    audioContext = null;
  }
}

export function beep({ frequency = 880, duration = 0.18, count = 1, gap = 0.12, volume = 0.25 } = {}) {
  if (!audioContext || audioContext.state !== 'running') return;
  const start = audioContext.currentTime + 0.01;
  for (let i = 0; i < count; i++) {
    const t = start + i * (duration + gap);
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.type = 'sine';
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(audioContext.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }
}
