"use client";

/* eslint-disable @next/next/no-img-element -- the owner's uploads, served by our backend */

import { ChatCircleText, Cube, Image as ImageIcon, Images, Palette, Prohibit, Sparkle, type Icon } from "@phosphor-icons/react";
import { api, type DesignKit, type PhotoTag } from "@/lib/api";
import { useT } from "@/lib/i18n";

const TAG_LABEL: Record<PhotoTag, string> = {
  hero: "Top of home page",
  menu: "Menu / products",
  about: "About us",
  gallery: "Gallery",
  other: "Stackee decides",
};

/** What the owner gave Stage 3 at the start, read-only, so they can check it while choosing. */
export default function KitSummary({ projectId, kit }: { projectId: string; kit: DesignKit | null }) {
  const t = useT();
  if (!kit) return <div className="h-80 animate-pulse rounded-2xl bg-surface-2" aria-label={t("Loading your input")} />;
  const nothing =
    !kit.logo && !kit.colors.length && !kit.photos.length && !kit.references.length && !kit.style_notes && !kit.avoid && !kit.model;

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {t("What you gave Stackee before it designed. Every style follows it.")}
        {nothing && ` ${t("You left everything empty, so Stackee chose the look itself.")}`}
      </p>

      <div className="grid gap-3 @2xl:grid-cols-2">
        <Row icon={Palette} title={t("Colours")} empty={t("None: Stackee picked a palette")}>
          {kit.colors.length > 0 && (
            <div className="flex flex-wrap gap-3">
              {kit.colors.map((color) => (
                <span key={color} className="flex items-center gap-2 text-xs">
                  <span className="size-8 rounded-lg border border-line shadow-sm" style={{ background: color }} />
                  <span className="font-mono uppercase text-muted-foreground">{color}</span>
                </span>
              ))}
            </div>
          )}
        </Row>
        <Row icon={ImageIcon} title={t("Logo")} empty={t("None: Stackee uses a wordmark of your name")}>
          {kit.logo && (
            <img
              src={api.previewUrl(projectId, `brand/${kit.logo}`)}
              alt={t("Your logo")}
              className="h-12 max-w-[200px] rounded-md bg-white object-contain p-1 ring-1 ring-line"
            />
          )}
        </Row>
      </div>

      <Row icon={Sparkle} title={t("Describe it")} empty={t("Nothing written")}>
        {kit.style_notes && <p className="whitespace-pre-wrap text-sm leading-relaxed">{kit.style_notes}</p>}
      </Row>
      <Row icon={Prohibit} title={t("Things to avoid")} empty={t("Nothing listed")}>
        {kit.avoid && <p className="whitespace-pre-wrap text-sm leading-relaxed">{kit.avoid}</p>}
      </Row>

      <Row icon={Images} title={t("Photos")} empty={t("None: Stackee uses openly licensed photos and labelled placeholders")}>
        {kit.photos.length > 0 && (
          <ul className="grid grid-cols-3 gap-2 @2xl:grid-cols-5">
            {kit.photos.map((photo) => (
              <li key={photo.file} className="overflow-hidden rounded-lg border border-line">
                <img src={api.previewUrl(projectId, `brand/${photo.file}`)} alt="" className="aspect-[4/3] w-full object-cover" />
                <p className="truncate px-2 py-1 text-[10px] text-muted-foreground">{TAG_LABEL[photo.tag] ? t(TAG_LABEL[photo.tag]) : photo.tag}</p>
              </li>
            ))}
          </ul>
        )}
      </Row>

      {kit.references.length > 0 && (
        <Row icon={ImageIcon} title={t("Sites you like")} empty="">
          <ul className="flex flex-wrap gap-2">
            {kit.references.map((ref) => (
              <li key={ref}>
                <img
                  src={api.previewUrl(projectId, `.design-refs/${ref}`)}
                  alt=""
                  className="h-16 w-24 rounded-md border border-line object-cover object-top"
                />
              </li>
            ))}
          </ul>
        </Row>
      )}

      {kit.model && (
        <Row icon={Cube} title={t("3D model")} empty="">
          <p className="text-sm">
            {kit.model} · {t("3D showcase on the home page:")} <span className="font-medium">{kit.showcase_3d ? t("on") : t("off")}</span>
          </p>
        </Row>
      )}

      <p className="flex items-start gap-2 rounded-xl bg-surface-2 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
        <ChatCircleText size={15} className="mt-px shrink-0 text-primary" />
        {t("To change any of this, tell Stackee in the chat, for example “use #1f3a5f as the main colour” or “avoid dark backgrounds”.")}
      </p>
    </div>
  );
}

function Row({ icon: RowIcon, title, empty, children }: { icon: Icon; title: string; empty: string; children?: React.ReactNode }) {
  const hasContent = Array.isArray(children) ? children.some(Boolean) : Boolean(children);
  return (
    <section className="rounded-2xl border border-line bg-surface p-4">
      <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <RowIcon size={14} className="text-primary" />
        {title}
      </h3>
      <div className="mt-2.5">{hasContent ? children : <p className="text-sm text-faint">{empty}</p>}</div>
    </section>
  );
}
