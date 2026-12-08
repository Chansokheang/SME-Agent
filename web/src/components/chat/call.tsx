"use client";

/**
 * A hands-free call with the lead or the Chief, in the browser alone (Web Speech API: Chrome and Edge,
 * which send the audio to their own speech service to turn it into text). You talk; once you pause,
 * what you said is sent as a chat message. Their new replies are read out in a short spoken version
 * (the full text stays in the chat). The microphone rests while the voice speaks, so it doesn't hear
 * itself. The call is in English or Korean (switched on its bar), and ends when you say so, press End,
 * or after two quiet minutes.
 */

import { Microphone, MicrophoneSlash, PhoneDisconnect, SkipForward } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useT, useTText } from "@/lib/i18n";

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
  onerror: ((e: { error?: string }) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noSubscribe = () => () => undefined;
/** Calls are off for now (the owner's call): no call button shows anywhere. Set to true to bring them back. */
const CALLS_ON = false;
/** How long a pause ends what you're saying. */
const PAUSE_MS = 1300;
/** A call nobody speaks in ends by itself. */
const QUIET_MS = 120_000;
const HANGUL = /[가-힣]/;

/** The languages a call can be in: what it listens for and the voice it speaks in. */
export type CallLang = "en" | "ko";
const LANGS: Record<CallLang, { code: string; label: string; short: string }> = {
  en: { code: "en-US", label: "English", short: "EN" },
  ko: { code: "ko-KR", label: "한국어", short: "한" },
};
const KO_NAMES: Record<string, string> = { "the lead": "리드", "the Chief": "치프" };
const SAY: Record<
  CallLang,
  {
    hello: (who: string) => string;
    acks: string[];
    ending: string;
    failed: string;
    quiet: string;
    switched: string;
    question: (n: number) => string;
    or: string;
  }
> = {
  en: {
    hello: (who) => `You're on a call with ${who}. Talk whenever you like.`,
    acks: ["Got it.", "Okay, passing that on.", "Okay."],
    ending: "Okay, ending the call.",
    failed: "Sorry, that didn't go through. Please say it again.",
    quiet: "It's gone quiet, so I'll end the call. Press call to talk again.",
    switched: "Okay, I'll speak English now.",
    question: (n) => `Question ${n}:`,
    or: "or",
  },
  ko: {
    hello: (who) => `${KO_NAMES[who] ?? who}와 통화 중입니다. 편하게 말씀하세요.`,
    acks: ["알겠습니다.", "네, 전달할게요.", "네."],
    ending: "네, 통화를 끝낼게요.",
    failed: "죄송해요, 전달되지 않았어요. 다시 말씀해 주세요.",
    quiet: "조용해서 통화를 끝낼게요. 다시 이야기하려면 통화 버튼을 누르세요.",
    switched: "네, 이제 한국어로 말할게요.",
    question: (n) => `질문 ${n}:`,
    or: "아니면",
  },
};
/** Saying one of these ends the call. */
const ENDING =
  /^(please\s+)?(end|stop|hang up|finish)\s+(the\s+)?call\b|^(bye|goodbye)\.?$|^\s*(통화\s*(끝|종료|그만)|끊어|안녕히\s*계세요)/i;
const STORED = "stackee:call-lang";

/** The language a call starts in: the last one picked, else the browser's. */
function firstLang(): CallLang {
  if (typeof window === "undefined") return "en";
  const kept = window.localStorage.getItem(STORED);
  if (kept === "en" || kept === "ko") return kept;
  return navigator.language.toLowerCase().startsWith("ko") ? "ko" : "en";
}

/** A voice for the language: the browser's own for it, if it has one. */
function voiceFor(code: string): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  const base = code.slice(0, 2);
  return voices.find((v) => v.lang === code) ?? voices.find((v) => v.lang.toLowerCase().startsWith(base)) ?? null;
}

export type CallState = "listening" | "hearing" | "speaking" | "muted";

export function useCall({ send, who }: { send: (text: string) => Promise<boolean>; who: string }) {
  const supported = useSyncExternalStore(
    noSubscribe,
    () => CALLS_ON && recognitionClass() !== null && "speechSynthesis" in window,
    () => false,
  );
  const [active, setActive] = useState(false);
  const [state, setState] = useState<CallState>("listening");
  const [heard, setHeard] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [since, setSince] = useState(0);
  const [lang, setLangState] = useState<CallLang>("en");

  const rec = useRef<Recognition | null>(null);
  const on = useRef(false); // the call is going
  const muted = useRef(false);
  const speaking = useRef(false);
  const langRef = useRef<CallLang>("en");
  const queue = useRef<string[]>([]);
  const buffer = useRef("");
  const pause = useRef<number | undefined>(undefined);
  const lastActivity = useRef(0);
  const deliver = useRef(send);
  useEffect(() => {
    deliver.current = send;
  });

  const listen = useCallback(() => {
    if (!on.current || muted.current || speaking.current || rec.current) return;
    const Speech = recognitionClass();
    if (!Speech) return;
    const r = new Speech();
    r.lang = LANGS[langRef.current].code;
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const said = e.results[i][0].transcript;
        if (e.results[i].isFinal) buffer.current = `${buffer.current} ${said}`.trim();
        else interim += said;
      }
      lastActivity.current = Date.now();
      setHeard(`${buffer.current} ${interim}`.trim());
      setState("hearing");
      window.clearTimeout(pause.current);
      pause.current = window.setTimeout(() => commit(), PAUSE_MS);
    };
    r.onend = () => {
      if (rec.current !== r) return; // put to rest on purpose
      rec.current = null;
      // The browser stops listening now and then (a long silence, the network): carry on.
      if (on.current && !muted.current && !speaking.current) window.setTimeout(listen, 250);
    };
    r.onerror = (e) => {
      if (e?.error === "not-allowed" || e?.error === "service-not-allowed") {
        // No microphone permission: the call can't hear anything.
        on.current = false;
        setActive(false);
      }
    };
    rec.current = r;
    setState("listening");
    try {
      r.start();
    } catch {
      rec.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- commit is stable for the call's life
  }, []);

  const rest = () => {
    const r = rec.current;
    rec.current = null;
    r?.abort();
  };

  const say = useCallback(
    (text: string) => {
      if (!on.current || !text.trim()) return;
      queue.current.push(text);
      if (speaking.current) return;
      const next = () => {
        const words = queue.current.shift();
        if (!words || !on.current) {
          speaking.current = false;
          if (on.current) {
            setState(muted.current ? "muted" : "listening");
            listen();
          }
          return;
        }
        speaking.current = true;
        rest(); // the microphone rests while the voice speaks
        setState("speaking");
        lastActivity.current = Date.now();
        const u = new SpeechSynthesisUtterance(words);
        // Korean words get the Korean voice, the rest the English one, whatever the call's language.
        u.lang = HANGUL.test(words) ? LANGS.ko.code : LANGS.en.code;
        const voice = voiceFor(u.lang);
        if (voice) u.voice = voice;
        u.onend = next;
        u.onerror = next;
        window.speechSynthesis.speak(u);
      };
      next();
    },
    [listen],
  );

  const end = useCallback(() => {
    on.current = false;
    window.clearTimeout(pause.current);
    queue.current = [];
    speaking.current = false;
    window.speechSynthesis?.cancel();
    rest();
    buffer.current = "";
    setHeard("");
    setWaiting(false);
    setActive(false);
  }, []);

  const commit = async () => {
    const text = buffer.current.trim();
    buffer.current = "";
    setHeard("");
    if (!text || !on.current) return;
    const words = SAY[langRef.current];
    if (ENDING.test(text)) {
      say(words.ending);
      window.setTimeout(end, 1800);
      return;
    }
    say(words.acks[Math.floor(Math.random() * words.acks.length)]);
    setWaiting(true);
    const ok = await deliver.current(text);
    if (!ok) {
      setWaiting(false);
      say(words.failed);
    }
  };

  const start = () => {
    if (!supported || on.current) return;
    const first = firstLang();
    langRef.current = first;
    setLangState(first);
    on.current = true;
    muted.current = false;
    lastActivity.current = Date.now();
    setSince(Date.now());
    setActive(true);
    say(SAY[first].hello(who));
  };

  /** Switches what the call listens for and speaks in, and says so in the new language. */
  const setLang = (next: CallLang) => {
    if (next === langRef.current) return;
    langRef.current = next;
    setLangState(next);
    window.localStorage.setItem(STORED, next);
    window.clearTimeout(pause.current);
    buffer.current = "";
    setHeard("");
    rest(); // listening starts again, in the new language, once the voice has spoken
    if (!on.current) return;
    queue.current = [];
    speaking.current = false;
    window.speechSynthesis.cancel();
    say(SAY[next].switched);
  };

  /** Reads out a new reply, in its spoken version. */
  const reply = useCallback(
    (text: string) => {
      setWaiting(false);
      say(spokenVersion(text, langRef.current));
    },
    [say],
  );

  const toggleMute = () => {
    muted.current = !muted.current;
    if (muted.current) {
      rest();
      setState("muted");
    } else {
      setState("listening");
      listen();
    }
  };

  const skip = () => {
    queue.current = [];
    window.speechSynthesis.cancel(); // its onend carries on to listening
  };

  // Two quiet minutes end the call.
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      if (!speaking.current && Date.now() - lastActivity.current > QUIET_MS) {
        say(SAY[langRef.current].quiet);
        window.setTimeout(end, 4500);
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [active, say, end]);

  useEffect(() => () => end(), [end]);

  return { supported, active, state, heard, waiting, since, lang, setLang, start, end, reply, toggleMute, skip };
}

export type Call = ReturnType<typeof useCall>;

const OWNER_ONLY = "Only you can answer these:";

/** A reply as it's said on a call: its first sentence or two, then the questions with their choices. */
export function spokenVersion(text: string, lang: CallLang = "en"): string {
  const words = SAY[lang];
  const plain = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>]/g, "")
    .replace(/“|”/g, '"')
    // Marks meant for the eye, not the ear.
    .replace(/\s*\((simplest|recommended|추천|가장 간단)\)/gi, "");
  const [head, asked = ""] = plain.split(OWNER_ONLY);
  const sentences = head
    .split(/\n+/)
    .filter((l) => !/^\s*[-\d]/.test(l))
    .join(" ")
    .match(/[^.?!]+[.?!]+/g) ?? [head];
  const note = sentences.slice(0, 2).join(" ").replace(/\s+/g, " ").trim();
  const questions = asked
    .split("\n\n")[0]
    .split("\n")
    .map((l) => l.match(/^\s*\d+[.)]\s+(.*)/)?.[1])
    .filter((q): q is string => !!q)
    .map((q) => {
      const marks = [...q.matchAll(/(?:^|[\s(:;,])([A-D])\)\s+/g)];
      if (marks.length < 2) return q.split("?")[0] + "?";
      const ask = q.slice(0, marks[0].index).replace(/[\s(]*(for example|e\.g\.)?[\s:,(]*$/i, "").trim();
      const options = marks.map((m, n) =>
        q.slice((m.index ?? 0) + m[0].length, n + 1 < marks.length ? marks[n + 1].index : undefined).replace(/[\s,;.]*(or|또는)?[\s,;.]*$/i, ""),
      );
      return `${ask.endsWith("?") ? ask : `${ask}?`} ${options.slice(0, -1).join(", ")}, ${words.or} ${options[options.length - 1]}.`;
    });
  const spoken =
    questions.length === 0
      ? note
      : `${note} ${questions.length === 1 ? questions[0] : questions.map((q, n) => `${words.question(n + 1)} ${q}`).join(" ")}`;
  return spoken.split(/\s+/).slice(0, 90).join(" ");
}

/** The call's strip over the message box: what it hears, whose turn it is, the language and its controls. */
export function CallBar({ call, who }: { call: Call; who: string }) {
  const t = useT();
  const tText = useTText();
  if (!call.active) return null;
  const name = tText(who);
  const status =
    call.state === "speaking"
      ? t("{who} is speaking", { who: name })
      : call.state === "muted"
        ? t("Your microphone is off")
        : call.heard
          ? call.heard
          : call.waiting
            ? t("Listening. {who} is working on it", { who: name })
            : t("Listening");
  return (
    <div className="anim-in mb-2 flex items-center gap-2.5 rounded-2xl border border-line bg-surface px-3 py-2 shadow-[0_8px_24px_-16px_rgba(15,23,42,0.35)]" role="status" aria-live="polite">
      <span className="relative grid size-8 shrink-0 place-items-center rounded-full bg-[#e8f6ee] text-[#1c9b62]">
        {call.state !== "muted" && <span className="absolute inset-0 animate-ping rounded-full bg-[#1c9b62]/15" aria-hidden />}
        {call.state === "muted" ? <MicrophoneSlash size={16} weight="bold" /> : <Microphone size={16} weight="fill" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-medium text-muted-foreground">{t("On a call with {who}", { who: name === who ? who.replace(/^The /, "the ") : name })}</span>
        <span className={`block truncate text-[13px] text-ink ${call.heard ? "italic" : ""}`}>{status}</span>
      </span>
      <div role="group" aria-label={t("Call language")} className="flex shrink-0 rounded-full bg-surface-2 p-0.5">
        {(Object.keys(LANGS) as CallLang[]).map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => call.setLang(l)}
            aria-pressed={call.lang === l}
            aria-label={t("Talk in {language}", { language: LANGS[l].label })}
            title={t("Talk in {language}", { language: LANGS[l].label })}
            className={`h-7 min-w-8 rounded-full px-2 text-[11.5px] font-semibold transition ${
              call.lang === l ? "bg-surface text-ink shadow-sm" : "text-muted-foreground hover:text-ink"
            }`}
          >
            {LANGS[l].short}
          </button>
        ))}
      </div>
      {call.state === "speaking" && (
        <button
          type="button"
          onClick={call.skip}
          title={t("Stop reading out")}
          aria-label={t("Stop reading out")}
          className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
        >
          <SkipForward size={16} weight="bold" />
        </button>
      )}
      <button
        type="button"
        onClick={call.toggleMute}
        aria-pressed={call.state === "muted"}
        title={call.state === "muted" ? t("Turn your microphone on") : t("Turn your microphone off")}
        aria-label={call.state === "muted" ? t("Turn your microphone on") : t("Turn your microphone off")}
        className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
      >
        {call.state === "muted" ? <Microphone size={16} /> : <MicrophoneSlash size={16} />}
      </button>
      <button
        type="button"
        onClick={call.end}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-danger px-3 text-[12px] font-semibold text-white transition hover:bg-danger/85 active:scale-95"
      >
        <PhoneDisconnect size={14} weight="fill" /> {t("End")}
      </button>
    </div>
  );
}
