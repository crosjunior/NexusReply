"use client";

import { useEffect, useState, useTransition } from "react";
import { NexusCRMLogo } from "@/components/brand/NexusCRMLogo";
import { KICKOFF_QUESTIONS, KICKOFF_SECTIONS } from "@/lib/kickoff/questions";
import { DEFAULT_KICKOFF_PROJECT_SLUG, type KickoffQuestion } from "@/lib/kickoff/types";
import { submitKickoffResponseAction } from "./actions";

const TOTAL_SECTIONS = KICKOFF_SECTIONS.length;

export function KickoffFormClient({
  projectSlug = DEFAULT_KICKOFF_PROJECT_SLUG,
  projectLabel = "",
  platformName = "NexusCRM",
  platformLogoUrl = null,
}: {
  projectSlug?: string;
  projectLabel?: string;
  platformName?: string;
  platformLogoUrl?: string | null;
}) {
  const storageKey = `nx_kickoff_form_v2_${projectSlug}`;
  const headingSuffix = projectLabel ? ` — ${projectLabel}` : "";
  const brandLine = projectLabel ? `${projectLabel} • ${platformName}` : platformName;
  const [currentSection, setCurrentSection] = useState(1);
  const [showAllMode, setShowAllMode] = useState(false);

  // Identificação obrigatória (armazenada em colunas dedicadas)
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");

  // Respostas das perguntas (q3..q34)
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [comboRadio, setComboRadio] = useState<Record<string, string>>({});
  const [comboText, setComboText] = useState<Record<string, string>>({});
  const [otherText, setOtherText] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [pending, start] = useTransition();

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  }

  // Carrega rascunho do localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed.name) setName(parsed.name);
      if (parsed.role) setRole(parsed.role);
      if (parsed.email) setEmail(parsed.email);
      if (parsed.phone) setPhone(parsed.phone);
      if (parsed.answers) setAnswers(parsed.answers);
      if (parsed.comboRadio) setComboRadio(parsed.comboRadio);
      if (parsed.comboText) setComboText(parsed.comboText);
      if (parsed.otherText) setOtherText(parsed.otherText);
    } catch {
      /* ignore */
    }
  }, [storageKey]);

  // Salva rascunho automaticamente
  useEffect(() => {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ name, role, email, phone, answers, comboRadio, comboText, otherText }),
      );
    } catch {
      /* ignore */
    }
  }, [storageKey, name, role, email, phone, answers, comboRadio, comboText, otherText]);

  function setAnswer(qid: string, val: string) {
    setAnswers((prev) => ({ ...prev, [qid]: val }));
    setErrors((prev) => ({ ...prev, [qid]: false }));
  }

  function getEffectiveAnswer(q: KickoffQuestion): string {
    if (q.type === "combo") {
      const r = (comboRadio[q.id] ?? "").trim();
      const t = (comboText[q.id] ?? "").trim();
      if (r === "Não se aplica" && !t) return "Não se aplica";
      return [r ? `Etapa que mais trava: ${r}` : "", t].filter(Boolean).join(" | ");
    }
    if (q.type === "checkbox") {
      const base = (answers[q.id] ?? "").trim();
      const oth = (otherText[q.id] ?? "").trim();
      if (oth) {
        const list = base ? base.split("; ").filter(Boolean) : [];
        if (!list.some((x) => x.startsWith("Outro:"))) list.push(`Outro: ${oth}`);
        return list.join("; ");
      }
      return base;
    }
    return (answers[q.id] ?? "").trim();
  }

  function toggleCheckbox(qid: string, option: string) {
    const cur = (answers[qid] ?? "")
      .split("; ")
      .map((s) => s.trim())
      .filter(Boolean);

    if (option === "Não se aplica") {
      setAnswer(qid, cur.includes("Não se aplica") ? "" : "Não se aplica");
      return;
    }

    const withoutNa = cur.filter((x) => x !== "Não se aplica");
    const next = withoutNa.includes(option)
      ? withoutNa.filter((x) => x !== option)
      : [...withoutNa, option];
    setAnswer(qid, next.join("; "));
  }

  const totalFields = 4 + KICKOFF_QUESTIONS.length;
  const filledCount =
    [name, role, email, phone].filter((v) => v.trim().length > 0).length +
    KICKOFF_QUESTIONS.filter((q) => getEffectiveAnswer(q).trim().length > 0).length;
  const pct = Math.round((filledCount / totalFields) * 100);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const newErrors: Record<string, boolean> = {};
    let firstMissingSection: number | null = null;

    if (!name.trim()) {
      newErrors.id_name = true;
      firstMissingSection = 1;
    }
    if (!role.trim()) {
      newErrors.id_role = true;
      firstMissingSection = 1;
    }
    if (!email.trim() || !email.includes("@")) {
      newErrors.id_email = true;
      firstMissingSection = 1;
    }
    if (!phone.trim()) {
      newErrors.id_phone = true;
      firstMissingSection = 1;
    }

    const finalAnswers: Record<string, string> = {};
    for (const q of KICKOFF_QUESTIONS) {
      const val = getEffectiveAnswer(q);
      finalAnswers[q.id] = val;
      if (!val) {
        newErrors[q.id] = true;
        if (firstMissingSection === null) firstMissingSection = q.section;
      }
    }

    setErrors(newErrors);
    if (firstMissingSection !== null) {
      if (!showAllMode) setCurrentSection(firstMissingSection);
      showToast("Todos os campos são obrigatórios. Preencha ou marque 'Não se aplica'.");
      return;
    }

    start(async () => {
      const res = await submitKickoffResponseAction({
        projectSlug,
        name,
        email,
        role,
        phone,
        answers: finalAnswers,
      });
      if (!res.ok) {
        showToast(res.error);
        return;
      }
      setAnswers(finalAnswers);
      setSubmitted(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  function clearDraft() {
    setName("");
    setRole("");
    setEmail("");
    setPhone("");
    setAnswers({});
    setComboRadio({});
    setComboText({});
    setOtherText({});
    setErrors({});
    try {
      localStorage.removeItem(storageKey);
    } catch {
      /* ignore */
    }
    showToast("Formulário limpo com sucesso.");
  }

  function copySummary() {
    let text = `*FORMULÁRIO DE KICKOFF E ALINHAMENTO${headingSuffix.toUpperCase()}*\n${brandLine}\n\n`;
    text += `Nome: ${name}\nCargo/Área: ${role}\nE-mail: ${email}\nTelefone/WhatsApp: ${phone}\n`;
    let lastSec = "";
    for (const q of KICKOFF_QUESTIONS) {
      if (q.sectionTitle !== lastSec) {
        text += `\n*${q.sectionTitle.toUpperCase()}*\n`;
        lastSec = q.sectionTitle;
      }
      text += `${q.num}. ${q.label}: ${getEffectiveAnswer(q) || "Não se aplica"}\n`;
    }
    navigator.clipboard?.writeText(text).catch(() => {});
    showToast("Resumo copiado para a área de transferência!");
  }

  function downloadCsv() {
    const rows = [
      ["Seção", "Pergunta", "Resposta"],
      ["Identificação", "Nome completo", name],
      ["Identificação", "Cargo / Área", role],
      ["Identificação", "E-mail corporativo", email],
      ["Identificação", "Telefone / WhatsApp", phone],
      ...KICKOFF_QUESTIONS.map((q) => [q.sectionTitle, `${q.num}. ${q.label}`, getEffectiveAnswer(q)]),
    ];
    const csv = "\uFEFF" + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\n");
    downloadBlob(csv, `kickoff-${projectSlug}.csv`, "text/csv;charset=utf-8;");
  }

  function downloadJson() {
    const payload = {
      projeto: `Kickoff e Alinhamento${headingSuffix}`,
      projetoSlug: projectSlug,
      plataforma: platformName,
      respondente: { name, role, email, phone },
      geradoEm: new Date().toISOString(),
      respostas: KICKOFF_QUESTIONS.map((q) => ({
        secao: q.sectionTitle,
        id: q.id,
        pergunta: `${q.num}. ${q.label}`,
        resposta: getEffectiveAnswer(q),
      })),
    };
    downloadBlob(JSON.stringify(payload, null, 2), `kickoff-${projectSlug}.json`, "application/json");
  }

  function downloadBlob(content: string, filename: string, mime: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-screen bg-[#f1f5f9] px-4 py-6 pb-16 text-[#0f172a]">
      <div className="mx-auto max-w-[780px]">
        {/* Cabeçalho Institucional */}
        <header className="mb-4 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="h-2.5 bg-gradient-to-r from-[#0f2c59] via-[#0f2c59] to-[#0ea5e9]" />
          <div className="p-6 sm:p-7">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 rounded-full bg-[#e0f2fe] px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#0f2c59]">
                {platformLogoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={platformLogoUrl} alt={platformName} className="h-4 w-4 rounded object-contain" />
                ) : /^nexus(crm|reply)$/i.test(platformName.trim()) ? (
                  <NexusCRMLogo variant="symbol" tone="light" decorative className="h-4 w-4 shrink-0" />
                ) : null}
                {brandLine}
              </span>
              {!submitted && (
                <button
                  type="button"
                  onClick={() => setShowAllMode((v) => !v)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    showAllMode
                      ? "border-[#0f2c59] bg-[#0f2c59] text-white"
                      : "border-slate-300 bg-slate-50 text-[#0f2c59] hover:border-[#0ea5e9] hover:bg-[#e0f2fe]"
                  }`}
                >
                  {showAllMode ? "Modo passo a passo" : "Ver todas as seções"}
                </button>
              )}
            </div>

            <h1 className="text-2xl font-extrabold tracking-tight text-[#0f2c59] sm:text-3xl">
              Formulário de Kickoff e Alinhamento{headingSuffix}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Projeto Agentes de IA &amp; Funil Comercial Digital • {brandLine}
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                <span className="h-2 w-2 rounded-full bg-emerald-600" />
                Rascunho salvo automaticamente · Todos os campos obrigatórios (aceita &quot;Não se aplica&quot;)
              </span>
              <span className="font-semibold text-slate-600">
                {showAllMode ? "Todas as 7 seções" : `Seção ${currentSection} de ${TOTAL_SECTIONS}`} • {pct}% preenchido
              </span>
            </div>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#0f2c59] to-[#0ea5e9] transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </header>

        {submitted ? (
          <section className="space-y-4">
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-md">
              <div className="h-2.5 bg-gradient-to-r from-[#0f2c59] via-[#0f2c59] to-[#0ea5e9]" />
              <div className="p-7">
                <span className="inline-flex items-center rounded-full bg-emerald-50 px-3.5 py-1 text-xs font-bold text-emerald-700">
                  ✓ Respostas enviadas e registradas com sucesso!
                </span>
                <h2 className="mt-3 text-xl font-bold text-[#0f2c59]">Alinhamento de Kickoff{headingSuffix}</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Obrigado pela participação, <strong>{name}</strong>. Suas definições já estão disponíveis no painel do Administrador Global.
                </p>
                <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-200 pt-4">
                  <button type="button" onClick={copySummary} className="rounded-xl bg-[#0f2c59] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#091d3e]">
                    Copiar Resumo (WhatsApp / E-mail)
                  </button>
                  <button type="button" onClick={() => window.print()} className="rounded-xl bg-[#0ea5e9] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#0284c7]">
                    Baixar PDF / Imprimir
                  </button>
                  <button type="button" onClick={downloadCsv} className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-[#0f2c59] hover:bg-slate-50">
                    Baixar CSV
                  </button>
                  <button type="button" onClick={downloadJson} className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-[#0f2c59] hover:bg-slate-50">
                    Baixar JSON
                  </button>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
              <div className="rounded-md border-l-4 border-[#0ea5e9] bg-slate-100 px-3.5 py-2 text-xs font-extrabold uppercase text-[#0f2c59]">
                Identificação do Profissional
              </div>
              <div className="grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
                <div><strong>Nome:</strong> {name}</div>
                <div><strong>Cargo / Área:</strong> {role}</div>
                <div><strong>E-mail:</strong> {email}</div>
                <div><strong>Telefone / WhatsApp:</strong> {phone}</div>
              </div>
              {KICKOFF_QUESTIONS.map((q) => (
                <div key={q.id} className="border-b border-slate-100 py-2.5 text-sm">
                  <div className="font-bold text-[#0f2c59]">{q.num}. {q.label}</div>
                  <div className="mt-0.5 whitespace-pre-wrap text-slate-600">{getEffectiveAnswer(q)}</div>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            {KICKOFF_SECTIONS.map((sec) => {
              const visible = showAllMode || currentSection === sec.num;
              if (!visible) return null;
              const secQuestions = KICKOFF_QUESTIONS.filter((q) => q.section === sec.num);

              return (
                <section key={sec.num} className="space-y-3.5">
                  <div className="my-4 rounded-xl border-l-[6px] border-[#0ea5e9] bg-[#0f2c59] px-6 py-4 text-white shadow-xs">
                    <div className="text-[11px] font-bold uppercase tracking-widest text-[#7dd3fc]">
                      Seção {sec.num} de {TOTAL_SECTIONS}
                    </div>
                    <h2 className="mt-1 text-lg font-bold">{sec.title}</h2>
                    <p className="mt-0.5 text-xs text-slate-300">{sec.subtitle}</p>
                  </div>

                  {/* Campos obrigatórios de identificação na Seção 1 */}
                  {sec.num === 1 && (
                    <>
                      <div className={`rounded-xl border border-l-[5px] bg-white p-5 shadow-xs ${errors.id_name || errors.id_role ? "border-red-500 bg-red-50/40" : "border-slate-200 border-l-transparent focus-within:border-l-[#0ea5e9]"}`}>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div>
                            <label className="block text-sm font-semibold text-slate-900">
                              <span className="font-extrabold text-[#0369a1]">1.</span> Nome completo <span className="text-red-600">*</span>
                            </label>
                            <input
                              type="text"
                              required
                              value={name}
                              onChange={(e) => { setName(e.target.value); setErrors((p) => ({ ...p, id_name: false })); }}
                              placeholder="Ex.: João Silva"
                              className="mt-2 w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-[#0ea5e9] focus:bg-white focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-sm font-semibold text-slate-900">
                              Cargo / Área <span className="text-red-600">*</span>
                            </label>
                            <input
                              type="text"
                              required
                              value={role}
                              onChange={(e) => { setRole(e.target.value); setErrors((p) => ({ ...p, id_role: false })); }}
                              placeholder="Ex.: Diretoria Comercial, Marketing, Engenharia"
                              className="mt-2 w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-[#0ea5e9] focus:bg-white focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>

                      <div className={`rounded-xl border border-l-[5px] bg-white p-5 shadow-xs ${errors.id_email || errors.id_phone ? "border-red-500 bg-red-50/40" : "border-slate-200 border-l-transparent focus-within:border-l-[#0ea5e9]"}`}>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div>
                            <label className="block text-sm font-semibold text-slate-900">
                              <span className="font-extrabold text-[#0369a1]">2.</span> E-mail corporativo <span className="text-red-600">*</span>
                            </label>
                            <input
                              type="email"
                              required
                              value={email}
                              onChange={(e) => { setEmail(e.target.value); setErrors((p) => ({ ...p, id_email: false })); }}
                              placeholder="nome@suaempresa.com.br"
                              className="mt-2 w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-[#0ea5e9] focus:bg-white focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-sm font-semibold text-slate-900">
                              Telefone / WhatsApp <span className="text-red-600">*</span>
                            </label>
                            <input
                              type="text"
                              required
                              value={phone}
                              onChange={(e) => { setPhone(e.target.value); setErrors((p) => ({ ...p, id_phone: false })); }}
                              placeholder="(13) 99999-9999"
                              className="mt-2 w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-[#0ea5e9] focus:bg-white focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  {secQuestions.map((q) => {
                    const hasError = Boolean(errors[q.id]);
                    const curVal = answers[q.id] ?? "";
                    const checkedList = curVal.split("; ").filter(Boolean);

                    return (
                      <div
                        key={q.id}
                        className={`rounded-xl border border-l-[5px] bg-white p-5 shadow-xs transition ${
                          hasError
                            ? "border-red-500 border-l-red-500 bg-red-50/40"
                            : "border-slate-200 border-l-transparent focus-within:border-l-[#0ea5e9]"
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <label className="block text-[15px] font-semibold text-slate-900 flex-1">
                            <span className="font-extrabold text-[#0369a1] mr-1">{q.num}.</span>
                            {q.label}
                            <span className="ml-1 font-bold text-red-600">*</span>
                          </label>
                          {(q.type === "text" || q.type === "textarea") && (
                            <button
                              type="button"
                              onClick={() => setAnswer(q.id, "Não se aplica")}
                              className="shrink-0 rounded-full border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:border-[#0ea5e9] hover:bg-[#e0f2fe] hover:text-[#0f2c59]"
                            >
                              Não se aplica
                            </button>
                          )}
                        </div>

                        {q.hint && <span className="mt-1 block text-xs text-slate-600">{q.hint}</span>}

                        {q.quickChips && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {q.quickChips.map((chip) => (
                              <button
                                key={chip.label}
                                type="button"
                                onClick={() => {
                                  const prev = curVal === "Não se aplica" ? "" : curVal;
                                  setAnswer(q.id, prev ? `${prev}\n${chip.text}` : chip.text);
                                }}
                                className="rounded-full border border-[#bae6fd] bg-[#e0f2fe] px-2.5 py-1 text-[11px] font-semibold text-[#0f2c59] hover:bg-[#0ea5e9] hover:text-white"
                              >
                                {chip.label}
                              </button>
                            ))}
                          </div>
                        )}

                        {q.type === "text" && (
                          <input
                            type="text"
                            value={curVal}
                            onChange={(e) => setAnswer(q.id, e.target.value)}
                            placeholder={q.placeholder}
                            className="mt-3 w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-[#0ea5e9] focus:bg-white focus:outline-none"
                          />
                        )}

                        {q.type === "textarea" && (
                          <textarea
                            rows={3}
                            value={curVal}
                            onChange={(e) => setAnswer(q.id, e.target.value)}
                            placeholder={q.placeholder}
                            className="mt-3 w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-[#0ea5e9] focus:bg-white focus:outline-none"
                          />
                        )}

                        {q.type === "radio" && (
                          <div className="mt-3 space-y-2">
                            {(q.options ?? []).map((opt) => (
                              <label
                                key={opt}
                                className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm hover:border-slate-400 hover:bg-slate-50"
                              >
                                <input
                                  type="radio"
                                  name={q.id}
                                  checked={curVal === opt}
                                  onChange={() => setAnswer(q.id, opt)}
                                  className="mt-0.5 h-4 w-4 accent-[#0f2c59]"
                                />
                                <span>{opt}</span>
                              </label>
                            ))}
                          </div>
                        )}

                        {q.type === "checkbox" && (
                          <div className="mt-3 space-y-2">
                            {(q.options ?? []).map((opt) => (
                              <label
                                key={opt}
                                className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm hover:border-slate-400 hover:bg-slate-50"
                              >
                                <input
                                  type="checkbox"
                                  checked={checkedList.includes(opt)}
                                  onChange={() => toggleCheckbox(q.id, opt)}
                                  className="mt-0.5 h-4 w-4 accent-[#0f2c59]"
                                />
                                <span>{opt}</span>
                              </label>
                            ))}
                            {q.allowOther && (
                              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                                <span>Outro:</span>
                                <input
                                  type="text"
                                  value={otherText[q.id] ?? ""}
                                  onChange={(e) => {
                                    setOtherText((p) => ({ ...p, [q.id]: e.target.value }));
                                    setErrors((p) => ({ ...p, [q.id]: false }));
                                  }}
                                  placeholder="Especifique..."
                                  className="flex-1 border-b border-slate-300 bg-transparent py-0.5 text-sm focus:border-[#0ea5e9] focus:outline-none"
                                />
                              </div>
                            )}
                          </div>
                        )}

                        {q.type === "combo" && (
                          <div className="mt-3 space-y-2.5">
                            {(q.options ?? []).map((opt) => (
                              <label
                                key={opt}
                                className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm hover:border-slate-400 hover:bg-slate-50"
                              >
                                <input
                                  type="radio"
                                  name={`${q.id}_radio`}
                                  checked={comboRadio[q.id] === opt}
                                  onChange={() => {
                                    setComboRadio((p) => ({ ...p, [q.id]: opt }));
                                    setErrors((p) => ({ ...p, [q.id]: false }));
                                  }}
                                  className="mt-0.5 h-4 w-4 accent-[#0f2c59]"
                                />
                                <span>{opt}</span>
                              </label>
                            ))}
                            <textarea
                              rows={2}
                              value={comboText[q.id] ?? ""}
                              onChange={(e) => {
                                setComboText((p) => ({ ...p, [q.id]: e.target.value }));
                                setErrors((p) => ({ ...p, [q.id]: false }));
                              }}
                              placeholder={q.comboTextareaPlaceholder}
                              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-[#0ea5e9] focus:bg-white focus:outline-none"
                            />
                          </div>
                        )}

                        {q.type === "scale" && (
                          <div className="mt-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                              <span className="text-xs font-semibold text-slate-600">{q.scaleMinLabel}</span>
                              <div className="flex flex-wrap justify-center gap-2">
                                {(q.options ?? []).filter((o) => o !== "Não se aplica").map((opt, idx) => (
                                  <label key={opt} className="flex cursor-pointer flex-col items-center gap-1 rounded-lg px-2.5 py-1.5 hover:bg-[#e0f2fe]">
                                    <span className="text-xs font-bold text-[#0f2c59]">{idx + 1}</span>
                                    <input
                                      type="radio"
                                      name={q.id}
                                      checked={curVal === opt}
                                      onChange={() => setAnswer(q.id, opt)}
                                      className="h-4 w-4 accent-[#0f2c59]"
                                    />
                                  </label>
                                ))}
                              </div>
                              <span className="text-xs font-semibold text-slate-600">{q.scaleMaxLabel}</span>
                            </div>
                            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 hover:bg-slate-50">
                              <input
                                type="radio"
                                name={q.id}
                                checked={curVal === "Não se aplica"}
                                onChange={() => setAnswer(q.id, "Não se aplica")}
                                className="h-3.5 w-3.5 accent-[#0f2c59]"
                              />
                              Não se aplica
                            </label>
                          </div>
                        )}

                        {hasError && (
                          <p className="mt-2 text-xs font-semibold text-red-600">
                            Campo obrigatório. Responda ou selecione &quot;Não se aplica&quot;.
                          </p>
                        )}
                      </div>
                    );
                  })}
                </section>
              );
            })}

            {/* Barra de Navegação */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {!showAllMode && currentSection > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentSection((s) => Math.max(1, s - 1));
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-[#0f2c59] hover:border-[#0f2c59]"
                  >
                    ← Voltar
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearDraft}
                  className="px-2.5 py-2 text-xs font-semibold text-slate-700 hover:text-red-700"
                >
                  Limpar formulário
                </button>
              </div>

              <div className="flex items-center gap-2">
                {!showAllMode && currentSection < TOTAL_SECTIONS ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentSection((s) => Math.min(TOTAL_SECTIONS, s + 1));
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="rounded-xl bg-[#0f2c59] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#091d3e]"
                  >
                    Próxima Seção →
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={pending}
                    className="rounded-xl bg-[#0ea5e9] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#0284c7] disabled:opacity-50"
                  >
                    {pending ? "Enviando..." : "Enviar Respostas ✓"}
                  </button>
                )}
              </div>
            </div>
          </form>
        )}
      </div>

      {toast && (
        <div className="fixed bottom-6 right-6 z-50 rounded-xl border-l-4 border-[#0ea5e9] bg-[#0f2c59] px-4 py-3 text-xs font-semibold text-white shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
