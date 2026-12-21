import { W } from './rules.js';

const effects = {
  horn: { clips: ['horn'], gain: .54, interval: .45 },
  boom: { clips: ['boom'], gain: .52, interval: .4 },
  clash: { clips: ['clash-1', 'clash-3', 'clash-9'], gain: .24, interval: .24 },
};

export function createSound(button) {
  let audio, music, startedAt, offset = 0;
  let active = false, muted = false;
  const buffers = new Map();
  const playing = new Set();
  const next = new Map();
  try { muted = localStorage.getItem('skirmish-muted') === 'true'; } catch { /* Storage is optional. */ }

  async function load(name) {
    try {
      const response = await fetch(new URL(`../audio/${name}.mp3`, import.meta.url));
      if (!response.ok) return;
      buffers.set(name, await audio.decodeAudioData(await response.arrayBuffer()));
      if (name === 'alpine-valley') startMusic();
    } catch {
      // An unavailable clip should not interrupt the match or the other sounds.
    }
  }

  function unlock() {
    if (muted || !window.AudioContext) return;
    if (!audio) {
      audio = new AudioContext();
      for (const effect of Object.values(effects)) effect.clips.forEach(load);
      load('alpine-valley');
    }
    if (audio.state !== 'running') audio.resume();
  }

  function startMusic() {
    const buffer = buffers.get('alpine-valley');
    if (!buffer || !active || muted || music) return;
    music = audio.createBufferSource();
    music.buffer = buffer;
    music.loop = true;
    const level = audio.createGain();
    level.gain.setValueAtTime(0, audio.currentTime);
    level.gain.linearRampToValueAtTime(.09, audio.currentTime + .6);
    music.connect(level).connect(audio.destination);
    startedAt = audio.currentTime - offset;
    music.start(0, offset);
  }

  function stopMusic() {
    if (!music) return;
    offset = (audio.currentTime - startedAt) % music.buffer.duration;
    music.stop();
    music = null;
  }

  function stop() {
    stopMusic();
    for (const source of playing) source.stop();
    playing.clear();
    next.clear();
  }

  function setActive(value) {
    active = value;
    if (active) startMusic();
    else stop();
  }

  function reset() {
    setActive(false);
    offset = 0;
  }

  function finish() {
    // Let the last tower collapse ring out over the recap.
    active = false;
    stopMusic();
  }

  function play(cue, x) {
    if (!active || !audio || muted || document.hidden || audio.currentTime < next.get(cue)) return;
    const { clips, gain, interval } = effects[cue];
    const buffer = buffers.get(clips[Math.floor(Math.random() * clips.length)]);
    if (!buffer) return;
    next.set(cue, audio.currentTime + interval);
    const source = audio.createBufferSource();
    source.buffer = buffer;
    if (cue === 'clash') source.playbackRate.value = .94 + Math.random() * .12;
    const level = audio.createGain();
    level.gain.value = gain;
    const pan = audio.createStereoPanner();
    pan.pan.value = (x / W - .5) * 1.2;
    source.connect(level).connect(pan).connect(audio.destination);
    playing.add(source);
    source.onended = () => playing.delete(source);
    source.start();
  }

  function label() {
    button.setAttribute('aria-pressed', String(!muted));
    button.title = muted ? 'Enable sound' : 'Mute sound';
  }
  button.hidden = !window.AudioContext;
  label();
  button.addEventListener('click', () => {
    muted = !muted;
    try { localStorage.setItem('skirmish-muted', String(muted)); } catch { /* Keep the in-memory preference. */ }
    label();
    if (muted) stop();
    else {
      unlock();
      startMusic();
    }
  });
  return { unlock, play, reset, setActive, finish };
}
