"use client";

import { useState } from "react";
import { useConfirm } from "@/context/ConfirmContext";
import { Badge, Btn, Card, inputCls, Label, Modal, PageHeader, Spinner } from "@/components/cms-v2/ui";
import { cmsApi } from "@/lib/cms-v2/api-client";
import { reloadMeta, toast, useMeta } from "@/lib/cms-v2/store";
import { slugify, type Collection, type FieldDef, type FieldType } from "@/lib/cms-v2/types";

const TYPES: Record<FieldType, string> = {
  text: "Texto curto",
  textarea: "Texto longo",
  richtext: "Texto formatado",
  number: "Número",
  date: "Data",
  datetime: "Data e hora",
  boolean: "Sim/Não",
  select: "Lista de opções",
  multiselect: "Múltipla escolha",
  url: "Link",
  color: "Cor",
  emoji: "Ícone (emoji)",
  image: "Imagem",
  gallery: "Galeria de imagens",
  relation: "Vínculo com outra coleção",
  repeater: "Lista de itens (repetidor)",
  section_target: "Página e seção (onde aparece)",
};

function CollectionEditorModal({ c, onClose }: { c: Collection; onClose: () => void }) {
  const { collections } = useMeta();
  const [d, setD] = useState<Collection>(c);

  const setF = (i: number, p: Partial<FieldDef>) =>
    setD({ ...d, fields: d.fields.map((f, j) => (j === i ? { ...f, ...p } : f)) });

  const move = (i: number, k: number) => {
    const n = [...d.fields];
    const j = i + k;
    if (j < 0 || j >= n.length) return;
    [n[i], n[j]] = [n[j], n[i]];
    setD({ ...d, fields: n });
  };

  const save = async () => {
    if (!d.name.trim()) return toast("Dê um nome à coleção.", "error");
    const key = d.key || slugify(d.name).replace(/-/g, "_");
    try {
      await cmsApi.saveCollection({
        ...d,
        key,
        fields: d.fields.map((f) => ({
          ...f,
          key: f.key || slugify(f.label).replace(/-/g, "_"),
        })),
      });
      toast("Coleção salva");
      await reloadMeta();
      onClose();
    } catch (e: any) {
      toast(e?.message || String(e), "error");
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={c.key ? `Campos de ${c.name}` : "Nova coleção"}
      footer={
        <>
          <Btn variant="outline" onClick={onClose}>
            Cancelar
          </Btn>
          <Btn onClick={save}>Salvar coleção</Btn>
        </>
      }
    >
      <div className="mb-5 grid gap-4 md:grid-cols-3">
        <div>
          <Label htmlFor="cn">Nome</Label>
          <input
            id="cn"
            className={inputCls}
            value={d.name}
            onChange={(e) => setD({ ...d, name: e.target.value })}
          />
        </div>
        <div>
          <Label htmlFor="cs">Nome no singular</Label>
          <input
            id="cs"
            className={inputCls}
            value={d.singular || ""}
            onChange={(e) => setD({ ...d, singular: e.target.value })}
          />
        </div>
        <div>
          <Label htmlFor="ci">Ícone</Label>
          <input
            id="ci"
            className={inputCls}
            value={d.icon || ""}
            onChange={(e) => setD({ ...d, icon: e.target.value })}
          />
        </div>
        <div className="md:col-span-3">
          <Label htmlFor="cd">Descrição</Label>
          <input
            id="cd"
            className={inputCls}
            value={d.description || ""}
            onChange={(e) => setD({ ...d, description: e.target.value })}
          />
        </div>
      </div>

      <h4 className="mb-3 font-semibold text-gray-800 dark:text-white/90">Campos</h4>
      <div className="space-y-3">
        {d.fields.map((f, i) => (
          <div
            key={i}
            className="grid gap-3 rounded-xl border border-gray-200 p-3 md:grid-cols-[1fr_1fr_1fr_auto] dark:border-gray-800"
          >
            <input
              className={inputCls}
              aria-label="Rótulo"
              placeholder="Rótulo (ex.: Telefone)"
              value={f.label}
              onChange={(e) => setF(i, { label: e.target.value })}
            />
            <input
              className={inputCls}
              aria-label="Chave"
              placeholder="chave (gerada)"
              value={f.key}
              disabled={c.system && !!c.fields.find((x) => x.key === f.key)}
              onChange={(e) => setF(i, { key: slugify(e.target.value).replace(/-/g, "_") })}
            />
            <select
              className={inputCls}
              aria-label="Tipo"
              value={f.type}
              onChange={(e) => setF(i, { type: e.target.value as FieldType })}
            >
              {Object.entries(TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1">
              <Btn size="sm" variant="ghost" onClick={() => move(i, -1)} title="Subir">
                ↑
              </Btn>
              <Btn size="sm" variant="ghost" onClick={() => move(i, 1)} title="Descer">
                ↓
              </Btn>
              <Btn
                size="sm"
                variant="ghost"
                onClick={() => setD({ ...d, fields: d.fields.filter((_, j) => j !== i) })}
                title="Remover"
              >
                ✕
              </Btn>
            </div>
            {(f.type === "select" || f.type === "multiselect" || f.type === "text") && (
              <input
                className={`${inputCls} md:col-span-2`}
                placeholder={
                  f.type === "text"
                    ? "Sugestões (opcional), separadas por vírgula"
                    : "Opções separadas por vírgula"
                }
                value={(f.options || []).join(", ")}
                onChange={(e) =>
                  setF(i, {
                    options: e.target.value
                      .split(",")
                      .map((x) => x.trim())
                      .filter(Boolean),
                  })
                }
              />
            )}
            {f.type === "relation" && (
              <select
                className={`${inputCls} md:col-span-2`}
                value={f.collection || ""}
                onChange={(e) => setF(i, { collection: e.target.value })}
                aria-label="Coleção vinculada"
              >
                <option value="">Coleção vinculada…</option>
                {collections.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.name}
                  </option>
                ))}
              </select>
            )}
            <input
              className={`${inputCls} md:col-span-1`}
              placeholder="Texto de ajuda"
              value={f.help || ""}
              onChange={(e) => setF(i, { help: e.target.value })}
            />
            <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
              <input
                type="checkbox"
                checked={!!f.required}
                onChange={(e) => setF(i, { required: e.target.checked })}
              />
              Obrigatório
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
              <input
                type="checkbox"
                checked={f.width === "half"}
                onChange={(e) => setF(i, { width: e.target.checked ? "half" : "full" })}
              />
              Meia largura
            </label>
          </div>
        ))}
      </div>

      <Btn
        className="mt-3"
        size="sm"
        variant="outline"
        onClick={() => setD({ ...d, fields: [...d.fields, { key: "", label: "", type: "text" }] })}
      >
        ＋ Adicionar campo
      </Btn>
    </Modal>
  );
}

export default function CmsCollectionsPage() {
  const askConfirm = useConfirm();
  const { collections, loaded } = useMeta();
  const [edit, setEdit] = useState<Collection | null>(null);

  if (!loaded) return <Spinner />;

  return (
    <>
      <PageHeader
        title="Coleções e campos"
        desc="Defina os tipos de conteúdo e os campos de cada um. Os formulários do CMS são montados a partir daqui. Coleções novas podem ser exibidas nas páginas com uma seção do tipo “Lista de coleção”."
        actions={
          <Btn
            onClick={() =>
              setEdit({
                key: "",
                name: "",
                singular: "",
                icon: "📄",
                description: "",
                fields: [
                  { key: "descricao", label: "Descrição", type: "textarea" },
                  { key: "imagem", label: "Imagem", type: "image" },
                ],
                sort: 200,
                system: false,
              })
            }
          >
            ＋ Nova coleção
          </Btn>
        }
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {collections.map((c) => (
          <Card key={c.key}>
            <div className="flex items-start gap-3">
              <span className="text-3xl" aria-hidden>
                {c.icon}
              </span>
              <div className="min-w-0 flex-1">
                <b className="block text-gray-800 dark:text-white/90">{c.name}</b>
                <p className="mb-2 text-sm text-gray-500">{c.description}</p>
                <div className="mb-3 flex flex-wrap gap-1">
                  {c.fields.slice(0, 8).map((f) => (
                    <Badge key={f.key}>{f.label}</Badge>
                  ))}
                  {c.fields.length > 8 && <Badge>+{c.fields.length - 8}</Badge>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Btn size="sm" variant="outline" onClick={() => setEdit(c)}>
                    Editar campos
                  </Btn>
                  <Btn size="sm" variant="ghost" to={`/c/${c.key}`}>
                    Ver itens
                  </Btn>
                  {!c.system && (
                    <Btn
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        const ok = await askConfirm({
                          title: "Excluir coleção",
                          description: `Excluir a coleção ${c.name} e TODOS os seus itens?`,
                          confirmLabel: "Excluir",
                          danger: true,
                        });
                        if (ok) {
                          cmsApi
                            .deleteCollection(c.key)
                            .then(() => {
                              toast("Coleção excluída");
                              reloadMeta();
                            })
                            .catch((e) =>
                              toast(e instanceof Error ? e.message : String(e), "error"),
                            );
                        }
                      }}
                    >
                      Excluir
                    </Btn>
                  )}
                </div>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {edit && <CollectionEditorModal c={edit} onClose={() => setEdit(null)} />}
    </>
  );
}
