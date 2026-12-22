/**
 * Serviço de direcionamento de atendimento por marca (chave `brand_routing`).
 * Tudo é isolado em try/catch e fica desligado por padrão.
 */
import "server-only";
import { admin } from "../supabase/admin";
import { isFeatureEnabled } from "../workspace/feature-keys";
import { loadWorkspaceSettingsCached } from "../workspace/features";
import { notify } from "./audit";
import {
  isMissingBrandSchemaError,
  normalizeBrandKey,
  resolveBrandRoutingDecision,
  type BrandAliasEntry,
  type BrandCandidate,
  type DistributionReason,
} from "./brand-routing";

export interface RouteByBrandInput {
  workspaceId: string;
  contactId: string;
  contactLabel: string;
  conversationId: string;
  channel: "whatsapp" | "instagram" | "site";
  reportedBrand: string | null | undefined;
  summary?: string | null;
  lastUserMessage?: string | null;
  wsSettings?: Record<string, unknown> | null;
}

export interface RouteByBrandResult {
  handled: boolean;
  action?: "assign_executive" | "enqueue_manager";
  assignedUserId?: string | null;
  brandId?: string | null;
  brandName?: string | null;
  dealId?: string | null;
  queueId?: string | null;
  reason?: DistributionReason | "feature_disabled" | "schema_missing" | "error";
}

/** Localiza ou vincula negócio aberto sem duplicar e sem alterar etapa de card importado. */
async function resolveOrLinkDealForBrand(opts: {
  workspaceId: string;
  contactId: string;
  brandId: string | null;
  conversationId: string;
}): Promise<string | null> {
  const db = admin();

  // 1. Se o contato já tem card aberto, use-o e preencha brand_id se ainda estiver vazio
  const { data: contactDeal } = await db
    .from("deals")
    .select("id, brand_id, conversation_id")
    .eq("workspace_id", opts.workspaceId)
    .eq("contact_id", opts.contactId)
    .eq("status", "open")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (contactDeal?.id) {
    const patch: Record<string, unknown> = {};
    if (opts.brandId && !contactDeal.brand_id) patch.brand_id = opts.brandId;
    if (!contactDeal.conversation_id) patch.conversation_id = opts.conversationId;
    if (Object.keys(patch).length > 0) {
      await db.from("deals").update(patch).eq("id", contactDeal.id).eq("workspace_id", opts.workspaceId);
    }
    return String(contactDeal.id);
  }

  // 2. Senão, se a marca tem negócio importado aberto e sem contato, vincule o contato sem mudar a etapa
  if (opts.brandId) {
    const { data: importedDeal } = await db
      .from("deals")
      .select("id")
      .eq("workspace_id", opts.workspaceId)
      .eq("brand_id", opts.brandId)
      .eq("is_imported", true)
      .eq("status", "open")
      .is("contact_id", null)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (importedDeal?.id) {
      await db
        .from("deals")
        .update({
          contact_id: opts.contactId,
          conversation_id: opts.conversationId,
          updated_at: new Date().toISOString(),
        })
        .eq("id", importedDeal.id)
        .eq("workspace_id", opts.workspaceId);
      return String(importedDeal.id);
    }
  }

  // 3. Caso contrário, retorna null e deixa o mecanismo atual de criação de card atuar
  return null;
}

/** Localiza o Gerente Comercial (ou fallback para gestor/administrador ativo). */
async function findCommercialManagerUserId(workspaceId: string): Promise<string | null> {
  const db = admin();
  const { data: managers } = await db
    .from("workspace_members")
    .select("user_id, access_profile, status")
    .eq("workspace_id", workspaceId)
    .in("access_profile", ["commercial_manager", "gestor", "administrador"])
    .limit(10);

  const active = (managers ?? []).filter((m) => (m.status ?? "active").toLowerCase() === "active");
  const preferred =
    active.find((m) => m.access_profile === "commercial_manager") ??
    active.find((m) => m.access_profile === "gestor") ??
    active.find((m) => m.access_profile === "administrador");

  return preferred?.user_id ? String(preferred.user_id) : null;
}

/**
 * Processa o direcionamento por marca com precedência sobre o round-robin.
 * Nunca lança exceção: se falhar ou se `brand_routing` estiver desligada, o fluxo atual segue.
 */
export async function routeConversationByBrand(
  input: RouteByBrandInput,
): Promise<RouteByBrandResult> {
  try {
    const settings = input.wsSettings ?? (await loadWorkspaceSettingsCached(input.workspaceId));
    if (!isFeatureEnabled(settings, "brand_routing")) {
      return { handled: false, reason: "feature_disabled" };
    }

    const db = admin();
    const [brandsRes, aliasesRes, membersRes] = await Promise.all([
      db
        .from("brands")
        .select("id, external_id, name, normalized_name, routing_mode, executive_user_id")
        .eq("workspace_id", input.workspaceId)
        .limit(5000),
      db
        .from("brand_aliases")
        .select("normalized_alias, brand_id")
        .eq("workspace_id", input.workspaceId)
        .limit(10000),
      db
        .from("workspace_members")
        .select("user_id, status")
        .eq("workspace_id", input.workspaceId),
    ]);

    if (brandsRes.error || aliasesRes.error) {
      if (isMissingBrandSchemaError(brandsRes.error) || isMissingBrandSchemaError(aliasesRes.error)) {
        return { handled: false, reason: "schema_missing" };
      }
      console.warn("[brand-routing] falha ao carregar marcas/apelidos:", brandsRes.error?.message || aliasesRes.error?.message);
      return { handled: false, reason: "error" };
    }

    const activeUserIds = new Set(
      (membersRes.data ?? [])
        .filter((m) => (m.status ?? "active").toLowerCase() === "active")
        .map((m) => String(m.user_id)),
    );

    const brands: BrandCandidate[] = (brandsRes.data ?? []).map((b) => ({
      id: String(b.id),
      external_id: String(b.external_id),
      name: String(b.name),
      normalized_name: String(b.normalized_name),
      routing_mode: b.routing_mode === "automatico" ? "automatico" : "gerente_comercial",
      executive_user_id: b.executive_user_id ? String(b.executive_user_id) : null,
      executive_active: b.executive_user_id ? activeUserIds.has(String(b.executive_user_id)) : false,
    }));

    const aliases: BrandAliasEntry[] = (aliasesRes.data ?? []).map((a) => ({
      normalized_alias: String(a.normalized_alias),
      brand_id: String(a.brand_id),
    }));

    const decision = resolveBrandRoutingDecision({
      reportedBrand: input.reportedBrand,
      aliases,
      brands,
    });

    const targetBrandId =
      decision.action === "assign_executive" ? decision.brand.id : (decision.suggestedBrand?.id ?? null);

    const dealId = await resolveOrLinkDealForBrand({
      workspaceId: input.workspaceId,
      contactId: input.contactId,
      brandId: decision.action === "assign_executive" ? targetBrandId : null,
      conversationId: input.conversationId,
    });

    const summaryText =
      input.summary?.trim() ||
      (input.lastUserMessage ? `Última mensagem: "${input.lastUserMessage.slice(0, 200)}"` : "");

    // Caminho A: correspondência exata + automático + executivo ativo
    if (decision.action === "assign_executive") {
      await db
        .from("conversations")
        .update({
          assigned_to: decision.executiveUserId,
          status: "human",
          human_handoff: true,
          ...(dealId ? { deal_id: dealId } : {}),
        })
        .eq("id", input.conversationId)
        .eq("workspace_id", input.workspaceId);

      if (dealId) {
        await db
          .from("deals")
          .update({
            owner_user_id: decision.executiveUserId,
            brand_id: decision.brand.id,
            updated_at: new Date().toISOString(),
          })
          .eq("id", dealId)
          .eq("workspace_id", input.workspaceId);
      }

      await notify(input.workspaceId, {
        type: "brand_routing_assigned",
        title: `Novo lead da marca ${decision.brand.name}: ${input.contactLabel}`,
        body: summaryText || `Atendimento direcionado automaticamente pela marca ${decision.brand.name}.`,
        link: `/app/inbox?conversation=${input.conversationId}`,
        severity: "info",
        userId: decision.executiveUserId,
      });

      return {
        handled: true,
        action: "assign_executive",
        assignedUserId: decision.executiveUserId,
        brandId: decision.brand.id,
        brandName: decision.brand.name,
        dealId,
      };
    }

    // Caminho B/C: fila do Gerente Comercial (nunca cai no round-robin)
    const { data: existingQueue } = await db
      .from("distribution_queue")
      .select("id")
      .eq("workspace_id", input.workspaceId)
      .eq("conversation_id", input.conversationId)
      .eq("status", "aguardando_distribuicao")
      .maybeSingle();

    let queueId: string | null = existingQueue?.id ? String(existingQueue.id) : null;
    if (!queueId) {
      const qIns = await db
        .from("distribution_queue")
        .insert({
          workspace_id: input.workspaceId,
          contact_id: input.contactId,
          conversation_id: input.conversationId,
          deal_id: dealId,
          reported_brand: decision.reportedBrand,
          suggested_brand_id: decision.suggestedBrand?.id ?? null,
          reason: decision.reason,
          status: "aguardando_distribuicao",
        })
        .select("id")
        .single();
      if (qIns.error) {
        console.warn("[brand-routing] falha ao enfileirar em distribution_queue:", qIns.error.message);
        return { handled: false, reason: "error" };
      }
      queueId = qIns.data?.id ? String(qIns.data.id) : null;
    }

    await db
      .from("conversations")
      .update({
        status: "human",
        human_handoff: true,
        ...(dealId ? { deal_id: dealId } : {}),
      })
      .eq("id", input.conversationId)
      .eq("workspace_id", input.workspaceId);

    const managerId = await findCommercialManagerUserId(input.workspaceId);
    const reasonLabel: Record<DistributionReason, string> = {
      sem_marca: "sem marca informada",
      marca_desconhecida: "marca desconhecida",
      nome_parecido: "nome parecido (confirmação manual)",
      gerente_comercial: "marca com roteamento ao gerente",
      executivo_inativo: "executivo da marca inativo",
    };

    await notify(input.workspaceId, {
      type: "brand_routing_queue",
      title: `Aguardando distribuição: ${input.contactLabel}`,
      body: [
        decision.reportedBrand ? `Marca informada: ${decision.reportedBrand}` : "Marca não informada",
        decision.suggestedBrand ? `Sugestão: ${decision.suggestedBrand.name}` : "",
        `Motivo: ${reasonLabel[decision.reason]}`,
        summaryText,
      ]
        .filter(Boolean)
        .join(" · "),
      link: `/dashboard`,
      severity: "warning",
      userId: managerId,
    });

    return {
      handled: true,
      action: "enqueue_manager",
      assignedUserId: null,
      brandId: decision.suggestedBrand?.id ?? null,
      brandName: decision.suggestedBrand?.name ?? decision.reportedBrand,
      dealId,
      queueId,
      reason: decision.reason,
    };
  } catch (err) {
    console.warn("[brand-routing] erro isolado em routeConversationByBrand:", err);
    return { handled: false, reason: "error" };
  }
}

/**
 * Ação "Direcionar" do Gerente Comercial:
 * atribui conversa e card ao executivo, notifica, registra quem distribuiu e quando,
 * e opcionalmente grava o vínculo marca -> executivo.
 */
export async function distributeQueueItem(opts: {
  workspaceId: string;
  queueId: string;
  executiveUserId: string;
  distributedByUserId: string;
  saveBrandMapping?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const db = admin();
    const { data: item, error: qErr } = await db
      .from("distribution_queue")
      .select("id, contact_id, conversation_id, deal_id, reported_brand, suggested_brand_id, status")
      .eq("id", opts.queueId)
      .eq("workspace_id", opts.workspaceId)
      .maybeSingle();

    if (qErr || !item) return { ok: false, error: "Item da fila não encontrado." };
    if (item.status === "distribuido") return { ok: false, error: "Item já foi distribuído." };

    const nowIso = new Date().toISOString();

    await db
      .from("conversations")
      .update({
        assigned_to: opts.executiveUserId,
        status: "human",
        human_handoff: true,
      })
      .eq("id", item.conversation_id)
      .eq("workspace_id", opts.workspaceId);

    if (item.deal_id) {
      await db
        .from("deals")
        .update({
          owner_user_id: opts.executiveUserId,
          updated_at: nowIso,
        })
        .eq("id", item.deal_id)
        .eq("workspace_id", opts.workspaceId);
    }

    // Opção desmarcada por padrão: "gravar este executivo para a marca"
    if (opts.saveBrandMapping) {
      if (item.suggested_brand_id) {
        const { data: b } = await db
          .from("brands")
          .select("user_edited_fields")
          .eq("id", item.suggested_brand_id)
          .eq("workspace_id", opts.workspaceId)
          .maybeSingle();
        const edited = new Set<string>((b?.user_edited_fields as string[] | null) ?? []);
        edited.add("executive_user_id");
        edited.add("routing_mode");
        await db
          .from("brands")
          .update({
            executive_user_id: opts.executiveUserId,
            routing_mode: "automatico",
            user_edited_fields: [...edited],
            updated_at: nowIso,
          })
          .eq("id", item.suggested_brand_id)
          .eq("workspace_id", opts.workspaceId);
      } else if (item.reported_brand && item.reported_brand.trim()) {
        const cleanName = item.reported_brand.trim();
        const norm = normalizeBrandKey(cleanName);
        if (norm) {
          const extId = `M-MAN-${norm.slice(0, 24).replace(/\s+/g, "_")}`;
          const { data: newBrand } = await db
            .from("brands")
            .upsert(
              {
                workspace_id: opts.workspaceId,
                external_id: extId,
                name: cleanName,
                normalized_name: norm,
                routing_mode: "automatico",
                executive_user_id: opts.executiveUserId,
                is_imported: false,
                user_edited_fields: ["executive_user_id", "routing_mode"],
                updated_at: nowIso,
              },
              { onConflict: "workspace_id,external_id" },
            )
            .select("id")
            .single();

          if (newBrand?.id) {
            await db
              .from("brand_aliases")
              .upsert(
                {
                  workspace_id: opts.workspaceId,
                  brand_id: newBrand.id,
                  normalized_alias: norm,
                  is_imported: false,
                },
                { onConflict: "workspace_id,normalized_alias", ignoreDuplicates: true },
              );
          }
        }
      }
    }

    await db
      .from("distribution_queue")
      .update({
        status: "distribuido",
        executive_user_id: opts.executiveUserId,
        distributed_by: opts.distributedByUserId,
        distributed_at: nowIso,
      })
      .eq("id", item.id)
      .eq("workspace_id", opts.workspaceId);

    await notify(opts.workspaceId, {
      type: "brand_routing_assigned",
      title: `Atendimento direcionado pelo Gerente`,
      body: item.reported_brand
        ? `Marca informada: ${item.reported_brand}.`
        : "Atendimento encaminhado para sua carteira.",
      link: `/app/inbox?conversation=${item.conversation_id}`,
      severity: "info",
      userId: opts.executiveUserId,
    });

    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
