"use client";

import { useEffect, useRef } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  List,
  ListOrdered,
  RemoveFormatting,
  Strikethrough,
  Underline,
} from "lucide-react";

const FONT_FAMILIES = [
  { label: "Padrão (Sans)", value: "Inter, Arial, sans-serif" },
  { label: "Georgia (Serif)", value: "Georgia, serif" },
  { label: "Times New Roman", value: "'Times New Roman', serif" },
  { label: "Verdana", value: "Verdana, sans-serif" },
  { label: "Trebuchet MS", value: "'Trebuchet MS', sans-serif" },
  { label: "Monoespaçada", value: "'Courier New', monospace" },
];

const FONT_SIZES = [
  { label: "Pequena", value: "2" },
  { label: "Normal", value: "3" },
  { label: "Média", value: "4" },
  { label: "Grande", value: "5" },
  { label: "Título", value: "6" },
];

export function RichTextBioEditor({
  value,
  onChange,
  placeholder = "Escreva a apresentação profissional, trajetória, especialidades e responsabilidades…",
  minHeightClass = "min-h-[180px]",
}: {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeightClass?: string;
}) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastExternalValue = useRef<string>(value);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (value !== lastExternalValue.current && el.innerHTML !== value) {
      el.innerHTML = value || "";
      lastExternalValue.current = value;
    }
  }, [value]);

  function exec(command: string, arg?: string) {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand(command, false, arg);
    const html = el.innerHTML;
    lastExternalValue.current = html;
    onChange(html);
  }

  return (
    <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20">
      {/* Toolbar de formatação e estilo de fontes */}
      <div className="flex flex-wrap items-center gap-1 border-b border-zinc-200 bg-zinc-50/90 px-2 py-1.5">
        <select
          aria-label="Tipo de fonte"
          title="Tipo de fonte"
          defaultValue=""
          onChange={(e) => {
            if (e.target.value) exec("fontName", e.target.value);
          }}
          className="h-7 rounded-md border border-zinc-200 bg-white px-1.5 text-[11px] font-medium text-zinc-700 outline-none hover:border-zinc-300"
        >
          <option value="" disabled>
            Fonte
          </option>
          {FONT_FAMILIES.map((f) => (
            <option key={f.value} value={f.value} style={{ fontFamily: f.value }}>
              {f.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Tamanho da fonte"
          title="Tamanho da fonte"
          defaultValue="3"
          onChange={(e) => exec("fontSize", e.target.value)}
          className="h-7 rounded-md border border-zinc-200 bg-white px-1.5 text-[11px] font-medium text-zinc-700 outline-none hover:border-zinc-300"
        >
          {FONT_SIZES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>

        <div className="mx-1 h-4 w-px bg-zinc-300/70" />

        <ToolbarButton title="Negrito" onClick={() => exec("bold")}>
          <Bold className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton title="Itálico" onClick={() => exec("italic")}>
          <Italic className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton title="Sublinhado" onClick={() => exec("underline")}>
          <Underline className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton title="Tachado" onClick={() => exec("strikeThrough")}>
          <Strikethrough className="h-3.5 w-3.5" />
        </ToolbarButton>

        <label
          title="Cor do texto"
          className="flex h-7 cursor-pointer items-center gap-1 rounded-md border border-zinc-200 bg-white px-1.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100"
        >
          <span>A</span>
          <input
            type="color"
            defaultValue="#0f172a"
            onChange={(e) => exec("foreColor", e.target.value)}
            className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
          />
        </label>

        <div className="mx-1 h-4 w-px bg-zinc-300/70" />

        <ToolbarButton title="Lista com marcadores" onClick={() => exec("insertUnorderedList")}>
          <List className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton title="Lista numerada" onClick={() => exec("insertOrderedList")}>
          <ListOrdered className="h-3.5 w-3.5" />
        </ToolbarButton>

        <div className="mx-1 h-4 w-px bg-zinc-300/70" />

        <ToolbarButton title="Alinhar à esquerda" onClick={() => exec("justifyLeft")}>
          <AlignLeft className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton title="Centralizar" onClick={() => exec("justifyCenter")}>
          <AlignCenter className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton title="Alinhar à direita" onClick={() => exec("justifyRight")}>
          <AlignRight className="h-3.5 w-3.5" />
        </ToolbarButton>

        <div className="mx-1 h-4 w-px bg-zinc-300/70" />

        <ToolbarButton title="Limpar formatação" onClick={() => exec("removeFormat")}>
          <RemoveFormatting className="h-3.5 w-3.5" />
        </ToolbarButton>
      </div>

      {/* Área editável */}
      <div className="relative">
        {!value && (
          <div className="pointer-events-none absolute inset-x-3 top-2.5 text-xs text-zinc-400">
            {placeholder}
          </div>
        )}
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={(e) => {
            const html = e.currentTarget.innerHTML;
            const normalized = html === "<br>" ? "" : html;
            lastExternalValue.current = normalized;
            onChange(normalized);
          }}
          className={`${minHeightClass} max-h-80 overflow-y-auto px-3 py-2.5 text-sm leading-relaxed text-zinc-800 outline-none [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5`}
        />
      </div>
    </div>
  );
}

function ToolbarButton({
  title,
  onClick,
  children,
}: {
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onMouseDown={(e) => {
        e.preventDefault();
        onClick();
      }}
      className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-700 transition hover:bg-zinc-200/70 hover:text-zinc-900"
    >
      {children}
    </button>
  );
}
