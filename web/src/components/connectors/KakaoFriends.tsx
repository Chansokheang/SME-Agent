"use client";

import { Check, Copy } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api, type KakaoFriends as Friends } from "@/lib/api";
import { useT } from "@/lib/i18n";

const pill =
  "inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-surface-2 px-3.5 text-[11.5px] font-medium text-ink transition hover:bg-[#e8e8e8] active:scale-[0.97] disabled:opacity-60";

function CopyButton({ text, label }: { text: string; label: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      disabled={!text}
      className={pill}
      onClick={async () => {
        await navigator.clipboard.writeText(text).catch(() => undefined);
        setDone(true);
        setTimeout(() => setDone(false), 1600);
      }}
    >
      {done ? <Check size={12} weight="bold" /> : <Copy size={12} />} {done ? t("Copied") : label}
    </button>
  );
}

/**
 * KakaoTalk's friends: who can get messages from Stackee now, and the link a friend opens once to allow
 * it (Kakao's rule: they sign in to the owner's Kakao app themselves).
 */
export default function KakaoFriends({ id, signedIn }: { id: string; signedIn: boolean }) {
  const t = useT();
  const [data, setData] = useState<Friends | null>(null);
  useEffect(() => {
    let live = true;
    api
      .kakaoFriends(id)
      .then((d) => live && setData(d))
      .catch(() => live && setData({ invite: "", friends: [], problem: t("Couldn't load your Kakao friends."), redirect: "" }));
    return () => {
      live = false;
    };
  }, [id, signedIn, t]);

  return (
    <section className="mt-5">
      <h3 className="text-[11.5px] font-semibold">{t("Friends who can get messages")}</h3>
      <div className="mt-2 rounded-lg border border-line px-3 py-2.5 text-[11.5px]">
        {data === null ? (
          <div className="h-5 animate-pulse rounded bg-surface-2" aria-hidden />
        ) : data.friends.length ? (
          <p>{data.friends.join(", ")}</p>
        ) : (
          <p className="text-muted-foreground">{data.problem || t("None yet. Send a friend the invite link below.")}</p>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <CopyButton text={data?.invite ?? ""} label={t("Copy invite link")} />
        <CopyButton text={data?.redirect ?? ""} label={t("Copy Redirect URI")} />
      </div>
      <p className="mt-1.5 text-[10px] leading-relaxed text-faint">
        {t(
          "A friend opens the invite link once and allows messages; Stackee keeps nothing of theirs. Until Kakao approves your app for friend messages, add them to your Kakao app's team first (Kakao Developers, App, Members). If their browser can't open the last page, that's fine: Kakao already has their OK.",
        )}
      </p>
    </section>
  );
}
