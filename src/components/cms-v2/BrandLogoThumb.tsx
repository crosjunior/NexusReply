"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { Item } from "@/lib/cms-v2/types";
import { getItemLogoCandidates, isLogoCollection } from "./brand-logos";
import { cn } from "./ui";

export function BrandLogoThumb({
  item,
  siteSlug,
  fallback,
  className,
}: {
  item: Item & { image_url?: string | null };
  siteSlug?: string | null;
  fallback: ReactNode;
  className?: string;
}) {
  const candidates = useMemo(
    () => getItemLogoCandidates(item, siteSlug),
    [item, siteSlug],
  );
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    setIdx(0);
  }, [candidates]);

  const logoMode = isLogoCollection(item.collection);
  const currentSrc = candidates[idx] || "";

  if (!currentSrc) {
    return (
      <span
        className={cn(
          "grid h-10 w-12 flex-none place-items-center overflow-hidden rounded-lg border border-gray-200 bg-gray-100 text-lg dark:border-gray-700 dark:bg-gray-800",
          className,
        )}
      >
        {fallback}
      </span>
    );
  }

  return (
    <span
      className={cn(
        "grid flex-none place-items-center overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700",
        logoMode
          ? "h-10 w-14 bg-white p-1"
          : "h-11 w-14 bg-gray-100 dark:bg-gray-800",
        className,
      )}
    >
      <img
        src={currentSrc}
        alt={item.title || ""}
        className={cn("h-full w-full", logoMode ? "object-contain" : "object-cover")}
        loading="lazy"
        onError={() => setIdx((prev) => prev + 1)}
      />
    </span>
  );
}
