import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getSpeechRate,
  isSlowSpeech,
  NORMAL_SPEECH_RATE,
  SLOW_SPEECH_RATE,
  subscribeSpeechRate,
  toggleSlowSpeech,
} from '../client/src/lib/speech.js';

test('slow playback preference toggles the speech rate and notifies subscribers', () => {
  const updates = [];
  const unsubscribe = subscribeSpeechRate(() => updates.push(isSlowSpeech()));

  try {
    toggleSlowSpeech();
    assert.equal(isSlowSpeech(), true);
    assert.equal(getSpeechRate(), SLOW_SPEECH_RATE);

    toggleSlowSpeech();
    assert.equal(isSlowSpeech(), false);
    assert.equal(getSpeechRate(), NORMAL_SPEECH_RATE);
    assert.deepEqual(updates, [true, false]);
  } finally {
    unsubscribe();
  }
});

test('changing speed during playback restarts the current card at the new rate', async () => {
  const utterances = [];
  let cancelCount = 0;
  const synth = {
    speaking: false,
    pending: false,
    paused: false,
    getVoices: () => [],
    addEventListener: () => {},
    speak(utterance) {
      utterances.push(utterance);
      this.speaking = true;
    },
    cancel() {
      cancelCount += 1;
      this.speaking = false;
      this.pending = false;
    },
  };
  const previousWindow = globalThis.window;
  globalThis.window = {
    speechSynthesis: synth,
    SpeechSynthesisUtterance: class {
      constructor(text) {
        this.text = text;
      }
    },
    addEventListener: () => {},
    localStorage: {
      getItem: () => null,
      setItem: () => {},
    },
  };

  try {
    const speech = await import('../client/src/lib/speech.js?live-speed-test');
    speech.speak({ key: 'card-1', text: 'Example answer', lang: 'en-US' });
    assert.equal(utterances[0].rate, NORMAL_SPEECH_RATE);

    speech.toggleSlowSpeech();

    assert.equal(cancelCount, 1);
    assert.equal(utterances[1].text, 'Example answer');
    assert.equal(utterances[1].rate, SLOW_SPEECH_RATE);
    assert.equal(speech.getSpeakingKey(), 'card-1');
    speech.stopSpeaking();
  } finally {
    globalThis.window = previousWindow;
  }
});
