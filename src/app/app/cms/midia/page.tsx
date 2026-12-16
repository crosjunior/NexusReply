"use client";

import { useEffect, useRef, useState } from "react";
import { useConfirm } from "@/context/ConfirmContext";
import { Btn, Card, Empty, PageHeader, Spinner } from "@/components/cms-v2/ui";
import { cmsApi } from "@/lib/cms-v2/api-client";
import { toast } from "@/lib/cms-v2/store";
import type { MediaFile } from "@/lib/cms-v2/types";

export default function CmsMediaPage() {
  const askConfirm = useConfirm();
  const [files, setFiles] = useState<MediaFile[] | null>(null);
  const [busy, setBusy] = useState(false);
  const inp = useRef<HTMLInputElement>(null);

  const load = () =>
    cmsApi
      .media("uploads")
      .then(setFiles)
      .catch((e) => {
        toast(e instanceof Error ? e.message : String(e), "error");
        setFiles([]);
      });

  useEffect(() => {
    load();
  }, []);

  const up = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    let n = 0;
    for (const f of Array.from(list)) {
      try {
        await cmsApi.upload(f);
        n++;
      } catch (e: any) {
        toast(`${f.name}: ${e?.message || String(e)}`, "error");
      }
    }
    setBusy(false);
    if (n) toast(`${n} arquivo(s) enviado(s)`);
    load();
  };

  const copy = async (u: string) => {
    try {
      await navigator.clipboard.writeText(u);
      toast("Endereço copiado");
    } catch {
      prompt("Copie o endereço:", u);
    }
  };

  return (
    <>
      <PageHeader
        title="Biblioteca de mídia"
        desc="Imagens enviadas para o CMS, disponíveis para todas as páginas. As imagens originais das landing pages continuam nas pastas de cada página."
        actions={
          <>
            <input
              ref={inp}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => up(e.target.files)}
            />
            <Btn onClick={() => inp.current?.click()} disabled={busy}>
              {busy ? "Enviando…" : "＋ Enviar imagens"}
            </Btn>
          </>
        }
      />

      <Card>
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            up(e.dataTransfer.files);
          }}
          className="mb-5 rounded-xl border-2 border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-700"
        >
          Arraste imagens para cá para enviar várias de uma vez.
        </div>

        {!files ? (
          <Spinner />
        ) : files.length === 0 ? (
          <Empty icon="🖼️">Nenhuma imagem enviada ainda.</Empty>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {files.map((f) => (
              <figure
                key={f.path || f.name}
                className="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-800"
              >
                <img
                  src={f.url}
                  alt=""
                  className="aspect-square w-full object-cover"
                  loading="lazy"
                />
                <figcaption className="space-y-2 p-2">
                  <p className="truncate text-xs text-gray-500" title={f.name}>
                    {f.name} · {Math.round((f.metadata?.size || 0) / 1024)} KB
                  </p>
                  <div className="flex gap-1">
                    <Btn size="sm" variant="outline" className="flex-1" onClick={() => copy(f.url)}>
                      Copiar link
                    </Btn>
                    <Btn
                      size="sm"
                      variant="ghost"
                      title="Excluir"
                      onClick={async () => {
                        const ok = await askConfirm({
                          title: "Excluir imagem",
                          description: `Excluir ${f.name}? Páginas que usam esta imagem vão ficar sem ela.`,
                          confirmLabel: "Excluir",
                          danger: true,
                        });
                        if (ok) {
                          cmsApi
                            .removeMedia([f.path || `uploads/${f.name}`])
                            .then(() => {
                              toast("Imagem excluída");
                              load();
                            })
                            .catch((e) =>
                              toast(e instanceof Error ? e.message : String(e), "error"),
                            );
                        }
                      }}
                    >
                      🗑
                    </Btn>
                  </div>
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}
