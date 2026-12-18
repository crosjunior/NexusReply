"use client";

import { useEffect, useState } from "react";
import { MessageSquare, X } from "lucide-react";

export function WhatsAppIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M16.004 3.2c-7.058 0-12.8 5.742-12.8 12.8 0 2.256.59 4.458 1.71 6.394L3.2 28.8l6.586-1.726a12.75 12.75 0 0 0 6.218 1.61h.006c7.056 0 12.796-5.744 12.796-12.804 0-3.42-1.332-6.634-3.75-9.052A12.716 12.716 0 0 0 16.004 3.2Zm0 23.324h-.005a10.6 10.6 0 0 1-5.402-1.48l-.388-.23-3.908 1.024 1.044-3.81-.252-.402a10.576 10.576 0 0 1-1.625-5.616c0-5.858 4.766-10.624 10.63-10.624 2.838 0 5.506 1.106 7.512 3.114a10.557 10.557 0 0 1 3.112 7.514c0 5.858-4.768 10.62-10.624 10.62Zm5.826-7.958c-.318-.16-1.886-.93-2.178-1.036-.292-.106-.504-.16-.716.16-.212.318-.822 1.036-1.008 1.248-.186.212-.372.238-.69.08-.318-.16-1.346-.496-2.562-1.582-.948-.846-1.588-1.89-1.774-2.208-.186-.318-.02-.49.14-.648.144-.144.318-.372.478-.558.16-.186.212-.318.318-.53.106-.212.054-.398-.026-.558-.08-.16-.716-1.726-.982-2.364-.258-.622-.522-.538-.716-.548-.186-.01-.398-.012-.61-.012s-.558.08-.85.398c-.292.318-1.114 1.088-1.114 2.654s1.14 3.078 1.3 3.29c.16.212 2.244 3.428 5.436 4.806.76.328 1.352.524 1.814.67.762.242 1.456.208 2.004.126.612-.092 1.886-.77 2.152-1.514.266-.744.266-1.382.186-1.514-.08-.132-.292-.212-.61-.372Z" />
    </svg>
  );
}

interface StarRatingBarProps {
  selectedRating?: number | null;
  disabled?: boolean;
  onSelect: (rating: number) => void;
}

export function StarRatingBar({ selectedRating, disabled, onSelect }: StarRatingBarProps) {
  const [hovered, setHovered] = useState(0);
  const locked = typeof selectedRating === "number" && selectedRating >= 1 && selectedRating <= 5;
  const activeUpTo = locked ? selectedRating : hovered;

  return (
    <div
      className="mt-2 flex items-center gap-1 rounded-xl border border-amber-200/80 bg-amber-50/70 px-2.5 py-1.5"
      role="group"
      aria-label="Avaliação de 1 a 5 estrelas"
      onMouseLeave={() => {
        if (!locked) setHovered(0);
      }}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= activeUpTo;
        const label = star === 1 ? "1 estrela" : `${star} estrelas`;
        return (
          <button
            key={star}
            type="button"
            disabled={locked || disabled}
            title={label}
            aria-label={`Avaliar com ${label}`}
            onMouseEnter={() => {
              if (!locked && !disabled) setHovered(star);
            }}
            onFocus={() => {
              if (!locked && !disabled) setHovered(star);
            }}
            onBlur={() => {
              if (!locked) setHovered(0);
            }}
            onClick={() => {
              if (!locked && !disabled) onSelect(star);
            }}
            className={`rounded-md p-1 transition-transform focus:outline-none focus:ring-2 focus:ring-amber-400 ${
              locked || disabled
                ? "cursor-default"
                : "cursor-pointer hover:scale-115 active:scale-95"
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5 transition-colors"
              fill={filled ? "#f59e0b" : "none"}
              stroke={filled ? "#d97706" : "#a1a1aa"}
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>
          </button>
        );
      })}
      <span className="ml-1.5 text-[11px] font-medium text-amber-900/80">
        {locked
          ? `Nota ${selectedRating}/5 enviada`
          : hovered > 0
            ? `${hovered} de 5`
            : "Toque para avaliar"}
      </span>
    </div>
  );
}

interface AgentAvatarLightboxProps {
  open: boolean;
  onClose: () => void;
  avatarUrl: string | null;
  avatarBroken: boolean;
  title: string;
  subtitle?: string | null;
  primaryColor: string;
}

export function AgentAvatarLightbox({
  open,
  onClose,
  avatarUrl,
  avatarBroken,
  title,
  subtitle,
  primaryColor,
}: AgentAvatarLightboxProps) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Foto de ${title}`}
      onClick={onClose}
    >
      <div
        className="relative flex w-full max-w-[270px] flex-col items-center rounded-2xl bg-white p-5 text-center shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar visualização da foto"
          className="absolute top-2.5 right-2.5 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 focus:outline-none focus:ring-2 focus:ring-zinc-300"
        >
          <X className="h-4 w-4" />
        </button>

        {avatarUrl && !avatarBroken ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={avatarUrl}
            alt={title}
            className="h-48 w-48 rounded-full bg-zinc-100 object-cover shadow-md ring-4 ring-zinc-100"
          />
        ) : (
          <div
            className="flex h-44 w-44 items-center justify-center rounded-full text-white shadow-md ring-4 ring-zinc-100"
            style={{ backgroundColor: primaryColor }}
          >
            <MessageSquare className="h-16 w-16" />
          </div>
        )}

        <h2 className="mt-3.5 text-base font-bold text-zinc-900">{title}</h2>
        {subtitle && (
          <p className="mt-0.5 text-xs text-zinc-500">{subtitle}</p>
        )}
      </div>
    </div>
  );
}
