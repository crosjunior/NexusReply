"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ClipboardList, Loader2 } from "lucide-react";
import { getVisibleFields, type FormAnswersMap } from "@/lib/forms/engine";
import type { FormFieldDef } from "@/lib/forms/types";

interface PublicFormPayload {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  purpose: string;
  fields: FormFieldDef[];
  success_message: string | null;
}

export function PublicFormClient({
  slug,
  token,
  workspaceId,
}: {
  slug: string;
  token?: string;
  workspaceId?: string;
}) {
  const [form, setForm] = useState<PublicFormPayload | null>(null);
  const [brands, setBrands] = useState<string[]>([]);
  const [answers, setAnswers] = useState<FormAnswersMap>({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams();
    if (token) params.set("t", token);
    if (workspaceId) params.set("workspace_id", workspaceId);
    fetch(`/api/public/forms/${encodeURIComponent(slug)}?${params.toString()}`)
      .then((r) => r.json())
      .then(
        (json: {
          ok?: boolean;
          error?: string;
          form?: PublicFormPayload;
          prefilled?: FormAnswersMap;
          brands?: string[];
        }) => {
          if (!json.ok || !json.form) {
            setError(json.error || "Formulário não encontrado.");
            return;
          }
          setForm(json.form);
          setAnswers(json.prefilled ?? {});
          setBrands(json.brands ?? []);
        },
      )
      .catch(() => setError("Erro ao carregar formulário."))
      .finally(() => setLoading(false));
  }, [slug, token, workspaceId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/public/forms/${encodeURIComponent(slug)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          answers,
          token: token || null,
          workspace_id: workspaceId || null,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; message?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || "Não foi possível enviar o formulário.");
        return;
      }
      setSuccessMsg(json.message || form.success_message || "Respostas enviadas com sucesso!");
    } catch {
      setError("Erro de conexão ao enviar respostas.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-xs text-gray-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando formulário...
      </div>
    );
  }

  if (successMsg) {
    return (
      <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center dark:border-emerald-500/30 dark:bg-emerald-500/10">
        <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
        <h2 className="text-lg font-bold text-navy-900 dark:text-white">Confirmado!</h2>
        <p className="whitespace-pre-line text-sm text-gray-700 dark:text-gray-200">
          {successMsg}
        </p>
      </div>
    );
  }

  if (!form) {
    return (
      <div className="rounded-xl border border-error-200 bg-error-50 p-4 text-center text-xs text-error-700">
        {error || "Formulário indisponível."}
      </div>
    );
  }

  const visibleFields = getVisibleFields(form.fields, answers);

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          <ClipboardList className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-lg font-bold text-navy-900 dark:text-white">{form.title}</h1>
          {form.description && (
            <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{form.description}</p>
          )}
        </div>
      </div>

      <div className="space-y-3.5 text-xs">
        {visibleFields.map((field) => {
          const val = answers[field.key];
          return (
            <div key={field.id} className="space-y-1">
              <label className="block font-semibold text-gray-800 dark:text-gray-200">
                {field.label} {field.required && <span className="text-error-500">*</span>}
              </label>

              {field.type === "long_text" ? (
                <textarea
                  rows={3}
                  required={field.required}
                  value={String(val ?? "")}
                  onChange={(e) => setAnswers({ ...answers, [field.key]: e.target.value })}
                  placeholder={field.placeholder}
                  className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs text-navy-900"
                />
              ) : field.type === "boolean" ? (
                <div className="flex flex-wrap gap-3 pt-1">
                  {[
                    { v: true, lbl: field.options?.[0] || "Sim" },
                    { v: false, lbl: field.options?.[1] || "Não" },
                  ].map((opt) => (
                    <label
                      key={String(opt.v)}
                      className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-gray-200 px-3 py-2 font-medium"
                    >
                      <input
                        type="radio"
                        name={field.key}
                        required={field.required && val === undefined}
                        checked={val === opt.v}
                        onChange={() => setAnswers({ ...answers, [field.key]: opt.v })}
                      />
                      {opt.lbl}
                    </label>
                  ))}
                </div>
              ) : field.type === "single_choice" ? (
                <div className="space-y-1.5 pt-1">
                  {(field.options ?? []).map((opt) => (
                    <label key={opt} className="flex cursor-pointer items-center gap-2">
                      <input
                        type="radio"
                        name={field.key}
                        required={field.required && !val}
                        checked={val === opt}
                        onChange={() => setAnswers({ ...answers, [field.key]: opt })}
                      />
                      {opt}
                    </label>
                  ))}
                </div>
              ) : field.type === "multi_choice" ? (
                <div className="space-y-1.5 pt-1">
                  {(field.options ?? []).map((opt) => {
                    const arr = Array.isArray(val) ? val : [];
                    const checked = arr.includes(opt);
                    return (
                      <label key={opt} className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setAnswers({
                              ...answers,
                              [field.key]: checked
                                ? arr.filter((x) => x !== opt)
                                : [...arr, opt],
                            })
                          }
                        />
                        {opt}
                      </label>
                    );
                  })}
                </div>
              ) : field.type === "select" ? (
                <select
                  required={field.required}
                  value={String(val ?? "")}
                  onChange={(e) => setAnswers({ ...answers, [field.key]: e.target.value })}
                  className="h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-xs text-navy-900"
                >
                  <option value="">Selecione...</option>
                  {(field.options ?? []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : field.type === "brand_autocomplete" ? (
                <>
                  <input
                    type="text"
                    required={field.required}
                    list={`brands-${field.id}`}
                    value={String(val ?? "")}
                    onChange={(e) => setAnswers({ ...answers, [field.key]: e.target.value })}
                    placeholder={field.placeholder || "Digite ou selecione a marca..."}
                    className="h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-xs text-navy-900"
                  />
                  <datalist id={`brands-${field.id}`}>
                    {brands.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </>
              ) : (
                <input
                  type={
                    field.type === "email"
                      ? "email"
                      : field.type === "phone"
                        ? "tel"
                        : field.type === "number" || field.type === "scale"
                          ? "number"
                          : field.type === "date"
                            ? "date"
                            : field.type === "datetime"
                              ? "datetime-local"
                              : "text"
                  }
                  required={field.required}
                  min={field.type === "scale" ? (field.scale_min ?? 0) : undefined}
                  max={field.type === "scale" ? (field.scale_max ?? 10) : undefined}
                  value={String(val ?? "")}
                  onChange={(e) => setAnswers({ ...answers, [field.key]: e.target.value })}
                  placeholder={field.placeholder}
                  className="h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-xs text-navy-900"
                />
              )}
            </div>
          );
        })}
      </div>

      {error && (
        <div className="rounded-xl border border-error-200 bg-error-50 px-3 py-2 text-xs text-error-700">
          {error}
        </div>
      )}

      <button type="submit" disabled={submitting} className="btn-navy w-full justify-center py-2.5 text-xs">
        {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        Enviar Respostas
      </button>
    </form>
  );
}
