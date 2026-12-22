import { describe, expect, it } from "vitest";
import {
  buildPrefilledAnswers,
  computeFormAnalytics,
  detectMeetingAcceptance,
  formatFormBlockMessage,
  getMissingVisibleFields,
  getVisibleFields,
  parseBlockAnswers,
  parseBooleanAnswer,
  parseFlexibleDateTime,
  parseSingleFieldAnswer,
  slugifyFormTitle,
} from "./engine";
import type { CrmFormSubmissionRecord, FormFieldDef } from "./types";

const MEETING_FIELDS: FormFieldDef[] = [
  {
    id: "f1",
    key: "scheduled_at",
    label: "Data e Horário",
    type: "datetime",
    required: true,
    crm_mapping: "meeting.scheduled_at",
  },
  {
    id: "f2",
    key: "full_name",
    label: "Nome Completo",
    type: "short_text",
    required: true,
    crm_mapping: "contact.name",
  },
  {
    id: "f3",
    key: "email",
    label: "E-mail",
    type: "email",
    required: true,
    crm_mapping: "contact.email",
  },
  {
    id: "f4",
    key: "phone",
    label: "Telefone (WhatsApp)",
    type: "phone",
    required: true,
    crm_mapping: "contact.phone_number",
  },
  {
    id: "f5",
    key: "has_brand",
    label: "Você já possui uma marca / operação própria?",
    type: "boolean",
    required: true,
    options: ["Sim, possuo marca", "Não possuo marca ainda"],
    crm_mapping: "meeting.has_brand",
  },
  {
    id: "f6",
    key: "brand_name",
    label: "Nome da Marca",
    type: "brand_autocomplete",
    required: true,
    crm_mapping: "meeting.brand_name",
    conditional: { depends_on_key: "has_brand", operator: "equals", value: "true" },
  },
  {
    id: "f7",
    key: "looking_for_franchise",
    label: "Está buscando uma franquia para investir?",
    type: "boolean",
    required: true,
    options: ["Sim, busco franquia", "Não, projeto independente"],
    crm_mapping: "meeting.looking_for_franchise",
    conditional: { depends_on_key: "has_brand", operator: "equals", value: "false" },
  },
];

describe("Forms Engine — regras condicionais e pré-preenchimento", () => {
  it("exibe apenas os campos condicionais compatíveis com has_brand", () => {
    const withBrand = getVisibleFields(MEETING_FIELDS, { has_brand: true });
    expect(withBrand.some((f) => f.key === "brand_name")).toBe(true);
    expect(withBrand.some((f) => f.key === "looking_for_franchise")).toBe(false);

    const withoutBrand = getVisibleFields(MEETING_FIELDS, { has_brand: false });
    expect(withoutBrand.some((f) => f.key === "brand_name")).toBe(false);
    expect(withoutBrand.some((f) => f.key === "looking_for_franchise")).toBe(true);
  });

  it("pré-preenche dados conhecidos do contato e omite do bloco de perguntas", () => {
    const prefilled = buildPrefilledAnswers(MEETING_FIELDS, {
      name: "Carlos Silva",
      phone_number: "+5513999998888",
      email: "carlos@empresa.com.br",
    });
    expect(prefilled.full_name).toBe("Carlos Silva");
    expect(prefilled.phone).toBe("+5513999998888");
    expect(prefilled.email).toBe("carlos@empresa.com.br");

    const missing = getMissingVisibleFields(MEETING_FIELDS, prefilled);
    expect(missing.map((f) => f.key)).toEqual(["scheduled_at", "has_brand"]);
  });
});

describe("Forms Engine — formatação com espaçamento e parser de respostas", () => {
  it("formata bloco único com linha em branco entre cada pergunta", () => {
    const msg = formatFormBlockMessage({
      formTitle: "Confirmação de Reunião Comercial",
      fields: MEETING_FIELDS.slice(0, 3),
      channel: "whatsapp",
    });
    expect(msg).toContain("1. *Data e Horário*");
    expect(msg).toContain("2. *Nome Completo*");
    expect(msg).toContain("3. *E-mail*");
    expect(msg).toContain("\n\n2. *Nome Completo*");
    expect(msg).toContain("\n\n3. *E-mail*");
  });

  it("interpreta respostas numeradas em uma única mensagem", () => {
    const fields = MEETING_FIELDS.slice(0, 5);
    const parsed = parseBlockAnswers(
      [
        "1. 23/12/2026 15:00",
        "2. Mariana Albuquerque",
        "3. mariana@cafedoponto.com.br",
        "4. (13) 99123-4567",
        "5. Sim",
      ].join("\n"),
      fields,
    );

    expect(parsed.full_name).toBe("Mariana Albuquerque");
    expect(parsed.email).toBe("mariana@cafedoponto.com.br");
    expect(parsed.phone).toBe("(13) 99123-4567");
    expect(parsed.has_brand).toBe(true);
    expect(typeof parsed.scheduled_at).toBe("string");
  });

  it("valida tipos individuais (email, telefone, booleano, data/hora e slug)", () => {
    expect(parseSingleFieldAnswer("email-invalido", MEETING_FIELDS[2]).ok).toBe(false);
    expect(parseSingleFieldAnswer("joao@teste.com.br", MEETING_FIELDS[2])).toEqual({
      ok: true,
      value: "joao@teste.com.br",
    });
    expect(parseBooleanAnswer("1", ["Sim, possuo marca", "Não possuo marca ainda"])).toBe(true);
    expect(parseBooleanAnswer("2", ["Sim, possuo marca", "Não possuo marca ainda"])).toBe(false);
    expect(parseFlexibleDateTime("23/12/2026 15:00")).toBe("2026-12-23T18:00:00.000Z");
    expect(slugifyFormTitle("Confirmação de Reunião Comercial")).toBe(
      "confirmacao-de-reuniao-comercial",
    );
  });
});

describe("Forms Engine — detecção de aceite de reunião e analytics", () => {
  it("detecta quando o lead aceita sugestão de reunião e ignora recusas", () => {
    expect(
      detectMeetingAcceptance(
        "Sim, pode agendar!",
        "Gostaria de agendar uma reunião com um executivo comercial?",
      ),
    ).toBe(true);
    expect(
      detectMeetingAcceptance(
        "Não, obrigado, agora não",
        "Gostaria de agendar uma reunião com um executivo comercial?",
      ),
    ).toBe(false);
    expect(detectMeetingAcceptance("Quero agendar uma reunião", "")).toBe(true);
  });

  it("calcula taxa de conversão, tempo médio e breakdown por canal", () => {
    const subs = [
      {
        id: "s1",
        workspace_id: "w1",
        form_id: "f1",
        contact_id: null,
        conversation_id: null,
        meeting_id: null,
        channel: "whatsapp",
        channel_account_id: "a1",
        delivery_mode: "block",
        trigger_key: "meeting_accepted",
        status: "completed",
        answers: { full_name: "Ana", has_brand: true },
        current_step_index: 0,
        metadata: {},
        sent_at: "2026-12-22T10:00:00Z",
        started_at: "2026-12-22T10:00:10Z",
        completed_at: "2026-12-22T10:01:10Z",
        duration_seconds: 60,
        created_at: "2026-12-22T10:00:00Z",
        updated_at: "2026-12-22T10:01:10Z",
      },
      {
        id: "s2",
        workspace_id: "w1",
        form_id: "f1",
        contact_id: null,
        conversation_id: null,
        meeting_id: null,
        channel: "instagram",
        channel_account_id: "a2",
        delivery_mode: "link",
        trigger_key: "meeting_accepted",
        status: "sent",
        answers: {},
        current_step_index: 0,
        metadata: {},
        sent_at: "2026-12-22T11:00:00Z",
        started_at: null,
        completed_at: null,
        duration_seconds: null,
        created_at: "2026-12-22T11:00:00Z",
        updated_at: "2026-12-22T11:00:00Z",
      },
    ] as CrmFormSubmissionRecord[];

    const stats = computeFormAnalytics({ fields: MEETING_FIELDS }, subs);
    expect(stats.total_sent).toBe(2);
    expect(stats.total_completed).toBe(1);
    expect(stats.conversion_rate_pct).toBe(50);
    expect(stats.avg_duration_seconds).toBe(60);
    expect(stats.by_channel.whatsapp).toEqual({ sent: 1, completed: 1 });
    expect(stats.by_channel.instagram).toEqual({ sent: 1, completed: 0 });
  });
});
