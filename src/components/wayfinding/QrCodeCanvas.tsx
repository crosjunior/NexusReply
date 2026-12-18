"use client";

import { useEffect, useState } from "react";
import { generateQrDataUrl } from "@/lib/wayfinding/qr-export";

export function QrCodePreview({
  url,
  size = 160,
  className = "",
  alt = "QR Code",
}: {
  url: string;
  size?: number;
  className?: string;
  alt?: string;
}) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!url) {
      setDataUrl(null);
      return;
    }
    generateQrDataUrl(url, Math.max(256, size * 2))
      .then((res) => {
        if (active) setDataUrl(res);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [url, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`flex items-center justify-center rounded-xl border border-dashed border-gray-300 bg-gray-50 text-xs text-gray-400 ${className}`}
      >
        QR...
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt={alt}
      width={size}
      height={size}
      className={`rounded-xl border border-gray-200 bg-white p-1.5 shadow-2xs ${className}`}
    />
  );
}
