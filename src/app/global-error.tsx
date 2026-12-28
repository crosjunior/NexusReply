"use client";

import { FriendlyErrorView } from "@/components/ui/FriendlyErrorView";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="pt-BR">
      <body className="bg-zinc-50 text-zinc-900 antialiased">
        <FriendlyErrorView error={error} reset={reset} feature="ui.global_error" />
      </body>
    </html>
  );
}
