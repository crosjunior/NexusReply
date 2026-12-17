"use client";

import { Fragment, useState } from "react";
import { CalendarCheck2, Mail } from "lucide-react";
import { parseChatMessageBlocks, type InlineToken } from "./format-chat-parser";

function CalendarInviteCta({ label, email }: { label: string; email?: string }) {
  const [showGuide, setShowGuide] = useState(false);

  return (
    <div className="pt-1 space-y-2">
      <button
        type="button"
        onClick={() => setShowGuide((prev) => !prev)}
        className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 cursor-pointer"
      >
        <CalendarCheck2 className="h-4 w-4 shrink-0" />
        <span>{label}</span>
      </button>
      {showGuide && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-950 space-y-1.5">
          <p className="flex items-center gap-1.5 font-semibold text-blue-900">
            <Mail className="h-3.5 w-3.5 shrink-0" />
            Confirme o convite enviado no seu e-mail
          </p>
          <p className="leading-relaxed text-blue-900/90">
            {email ? (
              <>
                Enviamos o convite oficial da reunião para{" "}
                <strong className="font-semibold text-blue-950">{email}</strong>. Abra sua caixa de
                entrada (verifique também a pasta de spam) e clique em <strong>Sim</strong> ou{" "}
                <strong>Aceitar</strong> no convite para adicionar automaticamente à sua agenda.
              </>
            ) : (
              <>
                Enviamos o convite oficial da reunião para o seu e-mail. Abra sua caixa de entrada
                (verifique também a pasta de spam) e clique em <strong>Sim</strong> ou{" "}
                <strong>Aceitar</strong> no convite para adicionar automaticamente à sua agenda.
              </>
            )}
          </p>
        </div>
      )}
    </div>
  );
}

interface FormattedChatTextProps {
  text: string;
  contactName?: string | null;
  highlightKeywords?: string[];
  /** "light" para balões brancos (bot no widget/cliente no inbox) e "dark" para balões coloridos. */
  variant?: "light" | "dark";
}

function renderTokens(tokens: InlineToken[], variant: "light" | "dark") {
  const keywordClass =
    variant === "dark"
      ? "font-semibold text-sky-200"
      : "font-semibold text-blue-600";
  const nameClass =
    variant === "dark"
      ? "font-bold text-white"
      : "font-bold text-zinc-950";
  const linkClass =
    variant === "dark"
      ? "underline decoration-white/60 underline-offset-2 hover:text-sky-100 break-all"
      : "font-medium text-blue-600 underline decoration-blue-400/60 underline-offset-2 hover:text-blue-700 break-all";

  return tokens.map((tok, idx) => {
    if (tok.type === "keyword") {
      return (
        <span key={idx} className={keywordClass}>
          {tok.value}
        </span>
      );
    }
    if (tok.type === "lead_name") {
      return (
        <strong key={idx} className={nameClass}>
          {tok.value}
        </strong>
      );
    }
    if (tok.type === "link") {
      return (
        <a
          key={idx}
          href={tok.href}
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}
        >
          {tok.value}
        </a>
      );
    }
    return <Fragment key={idx}>{tok.value}</Fragment>;
  });
}

export function FormattedChatText({
  text,
  contactName,
  highlightKeywords,
  variant = "light",
}: FormattedChatTextProps) {
  const blocks = parseChatMessageBlocks(text, { contactName, highlightKeywords });
  if (blocks.length === 0) return null;

  const bulletDotClass =
    variant === "dark"
      ? "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-200"
      : "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600";

  return (
    <div className="space-y-2 leading-relaxed">
      {blocks.map((block, bIdx) => {
        if (block.type === "bullet_list") {
          return (
            <ul key={bIdx} className="space-y-1.5 pl-0.5">
              {block.items.map((itemTokens, iIdx) => (
                <li key={iIdx} className="flex items-start gap-2">
                  <span aria-hidden="true" className={bulletDotClass} />
                  <span className="min-w-0 flex-1">{renderTokens(itemTokens, variant)}</span>
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === "ordered_list") {
          return (
            <ol key={bIdx} className="list-decimal space-y-1.5 pl-4">
              {block.items.map((itemTokens, iIdx) => (
                <li key={iIdx} className="pl-0.5">
                  {renderTokens(itemTokens, variant)}
                </li>
              ))}
            </ol>
          );
        }

        if (block.type === "calendar_cta") {
          return <CalendarInviteCta key={bIdx} label={block.label} email={block.email} />;
        }

        return (
          <p key={bIdx} className="whitespace-pre-wrap break-words">
            {renderTokens(block.tokens, variant)}
          </p>
        );
      })}
    </div>
  );
}
