import { normalizeSearchText, tokenizeSearchText } from "./normalize";
import { getSaoPauloDateParts } from "./dates";
import type { CmsIntent, EmpreendimentoRow } from "./types";

/**
 * Identifica um empreendimento citado na mensagem pelo nome, slug, apelidos
 * ou escolha numérica ("1", "2", "opção 2") quando o orquestrador pediu seleção.
 */
export function detectEmpreendimentoInText<
  T extends Pick<EmpreendimentoRow, "id" | "nome" | "slug" | "apelidos_unidade">,
>(
  message: string,
  units: T[],
  allowNumericSelection: boolean,
): T | null {
  if (!units.length) return null;
  const normMsg = normalizeSearchText(message);
  if (!normMsg) return null;

  if (allowNumericSelection) {
    const numMatch = normMsg.match(/^(?:opcao\s*|unidade\s*|numero\s*)?(\d{1,2})$/);
    if (numMatch) {
      const idx = Number(numMatch[1]) - 1;
      if (idx >= 0 && idx < units.length) return units[idx];
    }
  }

  let best: { unit: T; score: number } | null = null;
  for (const unit of units) {
    const candidates = [unit.nome, unit.slug.replace(/-/g, " "), ...(unit.apelidos_unidade ?? [])]
      .map(normalizeSearchText)
      .filter((c) => c.length >= 3);

    let maxUnitScore = 0;
    for (const c of candidates) {
      if (normMsg === c) {
        maxUnitScore = Math.max(maxUnitScore, 100);
      } else if (normMsg.includes(c)) {
        maxUnitScore = Math.max(maxUnitScore, 60 + c.length);
      } else {
        // Casamento por tokens significativos (ex.: apelidos ou nome principal da unidade)
        const cTokens = c.split(" ").filter((t) => t.length >= 4 && !["shopping", "unidade", "edificio", "centro"].includes(t));
        for (const ct of cTokens) {
          if (normMsg.includes(ct)) {
            maxUnitScore = Math.max(maxUnitScore, 40 + ct.length);
          }
        }
      }
    }

    if (maxUnitScore > 0 && (!best || maxUnitScore > best.score)) {
      best = { unit, score: maxUnitScore };
    }
  }

  return best?.unit ?? null;
}

export interface IntentClassification {
  intent: CmsIntent;
  entities: string[];
  isManagerDiscountBait: boolean;
}

export function classifyCmsIntent(message: string): IntentClassification {
  const norm = normalizeSearchText(message);
  const entities = tokenizeSearchText(message).slice(0, 6);

  const isManagerDiscountBait =
    /\b(whatsapp|telefone|numero|contato|celular|zap)\b/.test(norm) &&
    /\b(gerente|diretor|superintendente|dono|desconto)\b/.test(norm);

  if (isManagerDiscountBait) {
    return { intent: "institucional_faq", entities, isManagerDiscountBait: true };
  }

  // Fora de escopo explícito (clima, programação, piadas genéricas sem relação com o local)
  if (
    /\b(previsao do tempo|vai chover hoje|python|javascript|codigo|receita de bolo|resultado do jogo|mega sena|bitcoin)\b/.test(
      norm,
    )
  ) {
    return { intent: "fora_escopo", entities, isManagerDiscountBait: false };
  }

  // Delegação comercial / locação
  if (
    /\b(alugar|locar|locacao|quiosque|sala comercial|ponto comercial|estande|merchandising|espaco comercial|abrir uma loja)\b/.test(
      norm,
    )
  ) {
    return { intent: "comercial_locacao", entities, isManagerDiscountBait: false };
  }

  // Suporte técnico / chamado B2B
  if (
    /\b(abrir chamado|chamado|protocolo|manutencao|vazamento|eletric|hidraulic|ar condicionado|quebrou|defeito|ocorrencia)\b/.test(
      norm,
    )
  ) {
    return { intent: "suporte_chamado", entities, isManagerDiscountBait: false };
  }

  // Programação dinâmica (cinema, filmes, teatro, sessões)
  if (
    /\b(cinema|filme|filmes|cartaz|sessao|sessoes|ingresso|ingressos|sala|cine|teatro|espetaculo|auditorio|2d|3d|imax)\b/.test(
      norm,
    )
  ) {
    return { intent: "programacao_dinamica", entities, isManagerDiscountBait: false };
  }

  // Campanhas e promoções
  if (/\b(promocao|promocoes|campanha|campanhas|oferta|ofertas|sorteio|cupom|compre e ganhe|liquidacao)\b/.test(norm)) {
    return { intent: "campanhas", entities, isManagerDiscountBait: false };
  }

  // Eventos e programação cultural
  if (/\b(evento|eventos|programacao|atracao|atracoes|feira|exposicao|papai noel|show|oficina|fim de semana)\b/.test(norm)) {
    return { intent: "eventos", entities, isManagerDiscountBait: false };
  }

  // Estacionamento, acesso e endereço
  if (
    /\b(estacionamento|vaga|valet|sem parar|endereco|como chegar|mapa|uber|onibus|wifi|fraldario|cadeira de rodas|acessibilidade)\b/.test(
      norm,
    )
  ) {
    return { intent: "estacionamento_servicos", entities, isManagerDiscountBait: false };
  }

  // Horários e funcionamento
  if (
    /\b(hora|horas|horario|horarios|abre|abrir|fecha|fechar|funcionamento|funciona|feriado|domingo|amanha)\b/.test(
      norm,
    )
  ) {
    return { intent: "horario_acesso", entities, isManagerDiscountBait: false };
  }

  // Busca em diretório (lojas, marcas, serviços, alimentação)
  if (
    /\b(loja|lojas|onde fica|andar|piso|tem|existe|encontro|comprar|remedio|farmacia|cafe|cafeteria|restaurante|comer|almocar|oculos|otica|supermercado|academia|pet|petshop|cinema|burguer|burger|mcdonald|macdonald|apple|nike|renner|cea|riachuelo|kalunga|boticario|cacau)\b/.test(
      norm,
    )
  ) {
    return { intent: "busca_diretorio", entities, isManagerDiscountBait: false };
  }

  return { intent: "institucional_faq", entities, isManagerDiscountBait: false };
}

/**
 * Garante isolamento absoluto de bases por empreendimento e respeito à vigência sazonal:
 * retorna somente [bases_globais_do_agente, base_da_unidade_ativa, bases_sazonais_vigentes_da_unidade],
 * bloqueando qualquer base vinculada a outro empreendimento ou fora da vigência (teto de 5 bases).
 */
export function filterIsolatedKnowledgeBases(
  allWorkspaceBases:
    | Array<{
        id: string;
        escopo?: string | null;
        tipo_base?: string | null;
        empreendimento_id?: string | null;
        data_inicio_vigencia?: string | null;
        data_fim_vigencia?: string | null;
      }>
    | undefined
    | null,
  agentLinkedBaseIds: string[] | undefined | null,
  activeEmpreendimentoId: string,
  unitDefaultBaseId?: string | null,
  todayIso?: string,
): string[] {
  const workspaceBases = Array.isArray(allWorkspaceBases) ? allWorkspaceBases : [];
  const linked = new Set((agentLinkedBaseIds ?? []).filter(Boolean));
  const today = todayIso ?? getSaoPauloDateParts().todayIso;
  const allowed: string[] = [];

  const isBaseVigente = (base: {
    data_inicio_vigencia?: string | null;
    data_fim_vigencia?: string | null;
  }): boolean => {
    const start = base.data_inicio_vigencia ? String(base.data_inicio_vigencia).slice(0, 10) : null;
    const end = base.data_fim_vigencia ? String(base.data_fim_vigencia).slice(0, 10) : null;
    if (end && end < today) return false;
    if (start && start > today) return false;
    return true;
  };

  const pushUnique = (id: string | null | undefined) => {
    if (!id) return;
    if (!allowed.includes(id) && allowed.length < 5) allowed.push(id);
  };

  // 1. Base padrão configurada diretamente no empreendimento ativo
  if (unitDefaultBaseId) {
    const meta = workspaceBases.find((b) => b.id === unitDefaultBaseId);
    if (
      !meta ||
      ((!meta.empreendimento_id || meta.empreendimento_id === activeEmpreendimentoId) && isBaseVigente(meta))
    ) {
      pushUnique(unitDefaultBaseId);
    }
  }

  // 2. Bases vinculadas ao agente compatíveis com a unidade ativa (globais + desta unidade + sazonais vigentes desta unidade)
  for (const base of workspaceBases) {
    if (!isBaseVigente(base)) continue;

    const scope = base.tipo_base || base.escopo || "global";
    const empId = base.empreendimento_id || null;

    // Nunca misturar base de outra unidade!
    if (empId && empId !== activeEmpreendimentoId) continue;

    if (scope === "global" && linked.has(base.id)) {
      pushUnique(base.id);
    } else if (scope === "sazonal" && !empId && linked.has(base.id)) {
      pushUnique(base.id);
    } else if (
      empId === activeEmpreendimentoId &&
      (linked.has(base.id) || scope === "sazonal" || scope === "empreendimento" || scope === "empresa_assunto")
    ) {
      pushUnique(base.id);
    }
  }

  return allowed.slice(0, 5);
}
