"use client";

import { RouteErrorState } from "@/components/states/RouteErrorState";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <RouteErrorState
        actionLabel="Tekrar dene"
        description="Bağlantınızı kontrol edip tekrar deneyin."
        onAction={reset}
        title="Sayfa yüklenemedi"
      />
    </main>
  );
}
