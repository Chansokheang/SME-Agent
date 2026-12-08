"use client";

import Link from "next/link";
import Logo from "@/components/Logo";
import { useT } from "@/lib/i18n";

export default function BrandMark({ compact = false }: { compact?: boolean }) {
  const t = useT();
  return (
    <Link href="/" aria-label={t("Stackee home")} className="flex items-center gap-2">
      <Logo size={34} className="shrink-0" />
      {!compact && (
        <span className="whitespace-nowrap font-display text-[15.5px] font-bold tracking-tight">
          Stack<span className="text-primary">ee</span>
        </span>
      )}
    </Link>
  );
}
