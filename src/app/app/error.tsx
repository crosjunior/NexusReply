"use client";

import { FriendlyErrorView } from "@/components/ui/FriendlyErrorView";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <FriendlyErrorView error={error} reset={reset} feature="ui.app_error" />;
}
