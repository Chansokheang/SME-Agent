"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/* The browser's own speech-to-text (Web Speech API), for the message box's microphone. Chrome and
 * Edge have it; where it's missing the microphone isn't shown. Chrome sends the audio to its own
 * speech service to turn it into text. */

interface Result {
  isFinal: boolean;
  0: { transcript: string };
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<Result> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noSubscribe = () => () => undefined;

/** Dictation into a text box: each finished phrase goes to `onText`. */
export function useDictation(onText: (spoken: string) => void) {
  const supported = useSyncExternalStore(noSubscribe, () => recognitionClass() !== null, () => false);
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const deliver = useRef(onText);
  useEffect(() => {
    deliver.current = onText;
  });
  useEffect(() => () => rec.current?.abort(), []);

  const toggle = () => {
    if (rec.current) {
      rec.current.stop();
      return;
    }
    const Speech = recognitionClass();
    if (!Speech) return;
    const r = new Speech();
    r.lang = navigator.language || "en-US";
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const said = e.results[i][0].transcript.trim();
        if (e.results[i].isFinal && said) deliver.current(said);
      }
    };
    const done = () => {
      rec.current = null;
      setListening(false);
    };
    r.onend = done;
    r.onerror = done;
    rec.current = r;
    setListening(true);
    r.start();
  };

  return { supported, listening, toggle };
}
