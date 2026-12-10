// Synthesized sound effects only — no audio files, no network. A tiny WebAudio
// helper: short oscillator blips with different pitch shapes per event.

export function createAudio() {
  let context = null;
  let muted = false;

  function ensure() {
    if (!context) {
      try {
        const AC = window.AudioContext ?? window.webkitAudioContext;
        if (!AC) return null;
        context = new AC();
      } catch {
        return null;
      }
    }
    if (context.state === 'suspended') context.resume().catch(() => {});
    return context;
  }

  function blip(freqFrom, freqTo, duration, type = 'sine', gain = 0.08) {
    if (muted) return;
    const ac = ensure();
    if (!ac) return;
    try {
      const osc = ac.createOscillator();
      const amp = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqFrom, ac.currentTime);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqTo), ac.currentTime + duration);
      amp.gain.setValueAtTime(gain, ac.currentTime);
      amp.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + duration);
      osc.connect(amp);
      amp.connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + duration);
    } catch {
      // Audio is decoration; a failure never stops the game.
    }
  }

  return {
    move() { blip(220, 180, 0.05, 'triangle', 0.03); },
    bump() { blip(140, 90, 0.08, 'square', 0.05); },
    hit() { blip(320, 140, 0.12, 'sawtooth', 0.06); },
    pickup() { blip(520, 780, 0.12, 'sine', 0.07); },
    clue() { blip(440, 660, 0.25, 'sine', 0.07); },
    quest() { blip(392, 392, 0.15, 'sine', 0.07); setTimeout(() => blip(523, 523, 0.15, 'sine', 0.07), 140); setTimeout(() => blip(659, 659, 0.3, 'sine', 0.07), 280); },
    win() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => blip(f, f, 0.25, 'sine', 0.07), i * 160)); },
    over() { blip(220, 55, 0.8, 'sawtooth', 0.06); },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    isMuted() { return muted; },
  };
}
