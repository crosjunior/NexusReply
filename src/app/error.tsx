"use client";

import { FriendlyErrorView } from "@/components/ui/FriendlyErrorView";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <FriendlyErrorView error={error} reset={reset} feature="ui.root_error" />;
}
