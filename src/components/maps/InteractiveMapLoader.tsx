"use client";

import dynamic from "next/dynamic";
import type { PublicMapPayload } from "@/lib/maps/types";

const InteractiveMapViewer = dynamic(() => import("./InteractiveMapViewer"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[460px] items-center justify-center rounded-2xl border border-zinc-200 bg-white text-sm text-zinc-500">
      Carregando mapa interativo 3D/2.5D...
    </div>
  ),
});

export function InteractiveMapLoader({ payload }: { payload: PublicMapPayload }) {
  return <InteractiveMapViewer payload={payload} />;
}
