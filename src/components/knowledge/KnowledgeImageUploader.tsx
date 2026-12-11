"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Loader2, CheckCircle } from "lucide-react";
import { uploadKnowledgeImageAction } from "@/app/app/knowledge/actions";

export function KnowledgeImageUploader({ baseId, limitReached }: { baseId: string; limitReached: boolean }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setMessage(null);
    const fd = new FormData(e.currentTarget);
    fd.set("baseId", baseId);

    const res = await uploadKnowledgeImageAction(fd).catch(() => ({
      ok: false,
      error: "Não foi possível enviar a foto. Tente novamente.",
    }));
    setLoading(false);

    if (res.ok) {
      formRef.current?.reset();
      setMessage({ ok: true, text: "Foto adicionada! A IA já pode enviá-la no WhatsApp quando solicitada." });
      router.refresh();
    } else {
      setMessage({ ok: false, text: res.error || "Erro ao enviar foto." });
    }
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="card p-5 space-y-4 border-brand-100">
      <div className="flex items-center gap-2">
        <ImagePlus className="h-4 w-4 text-brand-600" />
        <h3 className="text-sm font-bold text-zinc-900">
          Fotos e Imagens para o Agente Enviar no WhatsApp
        </h3>
      </div>
      <p className="text-xs text-zinc-500">
        Adicione fotos de empreendimentos, fachadas, plantas ou produtos. Quando o cliente pedir fotos, o agente envia automaticamente pelo WhatsApp.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label className="text-xs font-medium text-zinc-700">Título da Foto *</label>
          <input
            name="title"
            required
            placeholder="Ex: Fachada Shopping Villamar"
            className="input w-full text-sm"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-zinc-700">Arquivo de Imagem (JPG, PNG, WEBP)</label>
          <input
            name="file"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="input w-full text-xs py-1.5"
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label className="text-xs font-medium text-zinc-700">Ou cole uma URL pública da imagem</label>
          <input
            name="imageUrl"
            type="url"
            placeholder="https://..."
            className="input w-full text-sm"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-zinc-700">Descrição / Legenda (ajuda a IA a escolher)</label>
          <input
            name="description"
            placeholder="Ex: Perspectiva externa e área de lazer do Shopping Villamar em Praia Grande"
            className="input w-full text-sm"
          />
        </div>
      </div>

      {message && (
        <div
          className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs ${
            message.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"
          }`}
        >
          {message.ok && <CheckCircle className="h-3.5 w-3.5 shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={loading || limitReached}
          title={limitReached ? "Limite de fontes desta base atingido" : undefined}
          className="btn-primary text-xs flex items-center gap-1.5 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
          Adicionar Foto à Base
        </button>
      </div>
    </form>
  );
}
