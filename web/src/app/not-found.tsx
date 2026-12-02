import Link from "next/link";
import { btn } from "@/components/ui/table";

export default function NotFound() {
  return (
    <main className="grid min-h-[70vh] place-items-center bg-canvas px-4">
      <div className="max-w-[420px] text-center">
        <p className="font-mono text-xs text-faint">404</p>
        <h1 className="mt-2 text-base font-semibold">There&apos;s no page here</h1>
        <p className="mt-1.5 text-[13px] text-muted">The link may be old, or the project was removed.</p>
        <Link href="/projects" className={`${btn.primary} mt-5`}>
          Your projects
        </Link>
      </div>
    </main>
  );
}
