"use client";

import { useEffect } from "react";
import ErrorScene from "@/components/ErrorScene";

/** A part of the page broke: say so plainly and offer a way back, instead of a blank screen. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const detail = error.message ? `${error.message}${error.digest ? ` (ref ${error.digest})` : ""}` : error.digest;
  return <ErrorScene variant="error" onRetry={reset} detail={detail} />;
}
