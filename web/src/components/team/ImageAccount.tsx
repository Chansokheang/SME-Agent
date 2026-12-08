"use client";

import { WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type OpenAIAccount, runsOn as accountOf } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** OpenAI's image models, newest first (backend image_tool.MODELS). */
export const IMAGE_MODELS = ["gpt-image-2.5-flare", "gpt-image-2", "gpt-image-1.5", "gpt-image-1-mini"] as const;

/**
 * Under a bot's "Generate images" switch: how it makes images, and why it can't when it can't. Mirrors
 * backend image_tool.choose: an API key picked here; else, for a bot running on an OpenAI account, Codex's
 * own image tool on that account (a ChatGPT plan's allowance); else the first API key saved.
 */
export default function ImageAccount({
  projectId,
  bot,
  value,
  onChange,
  model = "",
  onModel,
}: {
  projectId: string;
  bot: string;
  /** "openai:<id>", or "" to let Stackee choose. */
  value: string;
  onChange: (id: string) => void;
  /** The image model picked (one of IMAGE_MODELS), or "" for the newest open to the account. */
  model?: string;
  onModel?: (model: string) => void;
}) {
  const t = useT();
  const [accounts, setAccounts] = useState<OpenAIAccount[] | null>(null);
  const [runsOn, setRunsOn] = useState("");

  useEffect(() => {
    let live = true;
    const load = () =>
      Promise.all([api.getOpenAIAccounts().catch(() => null), api.getBotAccounts(projectId).catch(() => null)]).then(([o, b]) => {
        if (!live) return;
        setAccounts(o?.accounts ?? []);
        setRunsOn(accountOf(b, bot));
      });
    load();
    // The bot's own account changed in these settings: it may be the one that pays for images.
    const heard = (e: MessageEvent) => e.origin === window.location.origin && e.data?.type === "gagesite:stage-changed" && load();
    window.addEventListener("message", heard);
    return () => {
      live = false;
      window.removeEventListener("message", heard);
    };
  }, [projectId, bot]);

  if (!accounts) return <div className="ml-11 basis-full text-xs text-faint">{t("Loading OpenAI accounts…")}</div>;

  const keys = accounts.filter((a) => a.kind === "api_key");
  const byId = (id: string) => accounts.find((a) => `openai:${a.id}` === id);
  const picked = value ? byId(value) : undefined;
  const own = byId(runsOn);
  // A bot running on OpenAI makes images with Codex's own tool, on that account, unless a model is picked:
  // a picked model always goes through OpenAI's API.
  const picks = IMAGE_MODELS.includes(model as (typeof IMAGE_MODELS)[number]) ? model : "";
  const codex = runsOn.startsWith("openai:") && !picks ? (own?.name ?? t("this computer's Codex login")) : null;
  const auto = keys[0];
  let using: OpenAIAccount | undefined;
  let problem: string | null = null;
  if (value) {
    if (!picked) problem = t("The account picked for images was removed. Pick another one.");
    else if (picked.kind !== "api_key") problem = t("\"{name}\" is a ChatGPT sign-in, which can't make images through OpenAI's API. Pick an API key.", { name: picked.name });
    else using = picked;
  } else if (!codex && auto) using = auto;
  else if (!codex && picks)
    problem = t("Its image model, {model}, works through OpenAI's API, and no OpenAI API key is saved. Add an API key, or set the model to Automatic.", { model: picks });
  else if (!codex)
    problem = t("This bot runs on Claude, which can't make images itself, and no OpenAI API key is saved. Run it on your ChatGPT/Codex sign-in (Account, below) to use your ChatGPT plan, or add an API key.");

  return (
    <div className="ml-11 basis-full space-y-1.5">
      {onModel && (
        <select
          value={picks}
          onChange={(e) => onModel(e.target.value)}
          aria-label={t("Image model")}
          className="h-8 w-full rounded-lg border border-line bg-surface px-2 text-[11.5px] outline-none focus:border-primary"
        >
          <option value="">{t("Image model: automatic")}</option>
          {IMAGE_MODELS.map((m) => (
            <option key={m} value={m}>
              {t("Image model: {model}", { model: m })}
            </option>
          ))}
        </select>
      )}
      {keys.length > 0 && (
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={t("OpenAI account for images")}
          className="h-8 w-full rounded-lg border border-line bg-surface px-2 text-[11.5px] outline-none focus:border-primary"
        >
          <option value="">{codex ? t("Codex's own image tool (on the account it runs on)") : auto ? t("Automatic ({name})", { name: auto.name }) : t("Automatic")}</option>
          {value && !picked && <option value={value}>{t("Removed account")}</option>}
          {picked && picked.kind !== "api_key" && <option value={value}>{t("{name} (ChatGPT sign-in)", { name: picked.name })}</option>}
          {keys.map((a) => (
            <option key={a.id} value={`openai:${a.id}`}>
              {t("{name} (API key …{hint})", { name: a.name, hint: a.hint })}
            </option>
          ))}
        </select>
      )}
      {problem ? null : !value && codex ? (
        <p className="text-[10px] text-faint">
          {t(
            "Images use Codex's own image tool on {account}: with a ChatGPT sign-in they count against your ChatGPT plan's limits, with an API key they are billed to it. They are saved in the bot's folder and show in its work.",
            { account: codex },
          )}
        </p>
      ) : null}
      {problem ? (
        <p className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-2 text-xs leading-snug text-amber-900">
          <WarningCircle size={14} weight="fill" className="mt-px shrink-0" />
          <span>
            {problem} {t("It can't make images until then.")}{" "}
            <Link href="/settings" className="font-medium underline">
              {t("Add a key in Settings")}
            </Link>
          </span>
        </p>
      ) : using ? (
        <p className="text-[10px] text-faint">
          {picks
            ? t("Images use {name} (key …{hint}) with OpenAI's {model}, billed to that account. They are saved in the bot's folder and show in its work.", {
                name: using.name,
                hint: using.hint,
                model: picks,
              })
            : t("Images use {name} (key …{hint}) with OpenAI's newest image model open to it, billed to that account. They are saved in the bot's folder and show in its work.", {
                name: using.name,
                hint: using.hint,
              })}
        </p>
      ) : null}
    </div>
  );
}
