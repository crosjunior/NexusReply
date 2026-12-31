# .agents/skills/homolog-audit-e2e/scripts/run_full_audit.py
# Orquestrador para o Dynamic Workflow real do Google Antigravity (`run_workflow`).
# Primitivas globais injetadas pelo runner:
#   args, phase, log, agent, parallel, pipeline, with_budget, BudgetExceeded

target_url = (args.get("target_url") or "").strip()
email_api_url = (args.get("email_api_url") or "").strip()
repo_root = (args.get("repo_root") or "").strip()
run_id = (args.get("run_id") or "").strip()

if not target_url:
    raise ValueError("args['target_url'] é obrigatório.")
if not repo_root:
    raise ValueError("args['repo_root'] é obrigatório.")
if not run_id:
    raise ValueError("args['run_id'] é obrigatório.")

DISCOVERY_SCHEMA = {
    "type": "object",
    "properties": {
        "objetivo_app": {"type": "string"},
        "stack_detectada": {"type": "string"},
        "atores_papeis": {"type": "array", "items": {"type": "string"}},
        "funcionalidades": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "nome": {"type": "string"},
                    "rota": {"type": "string"},
                    "descricao": {"type": "string"},
                    "colecoes_esperadas": {"type": "array", "items": {"type": "string"}},
                    "fluxos_given_when_then": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["id", "nome", "rota", "descricao"],
            },
        },
        "riscos_arquitetura": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["objetivo_app", "funcionalidades", "riscos_arquitetura"],
}

FEATURE_AUDIT_SCHEMA = {
    "type": "object",
    "properties": {
        "feature_id": {"type": "string"},
        "status_funcional": {"type": "string"},
        "status_erro_ux": {"type": "string"},
        "status_email_suporte": {"type": "string"},
        "lgpd_conforme": {"type": "boolean"},
        "falhas": {"type": "array", "items": {"type": "string"}},
        "melhor_solucao": {"type": "string"},
    },
    "required": [
        "feature_id",
        "status_funcional",
        "status_erro_ux",
        "status_email_suporte",
        "lgpd_conforme",
    ],
}

DB_FINOPS_SCHEMA = {
    "type": "object",
    "properties": {
        "orfaos_encontrados": {"type": "integer"},
        "falhas_seguranca": {"type": "array", "items": {"type": "string"}},
        "gargalos_performance": {"type": "array", "items": {"type": "string"}},
        "riscos_custo_finops": {"type": "array", "items": {"type": "string"}},
        "solucoes_recomendadas": {"type": "array", "items": {"type": "string"}},
    },
    "required": [
        "orfaos_encontrados",
        "falhas_seguranca",
        "gargalos_performance",
        "riscos_custo_finops",
    ],
}


async def run_audit(scope):
    phase("1-descoberta")
    log(f"Iniciando descoberta de negócio e arquitetura para {target_url} (run_id={run_id})")

    discovery = await agent(
        prompt=(
            f"Analise o repositório em {repo_root} seguindo a Fase 1 de "
            ".agents/skills/homolog-audit-e2e/SKILL.md e "
            ".agents/skills/homolog-audit-e2e/references/business-discovery.md. "
            "Retorne JSON estruturado com objetivo_app, stack_detectada, atores_papeis, "
            "funcionalidades (id, nome, rota, descricao, colecoes_esperadas, fluxos_given_when_then) "
            "e riscos_arquitetura. Não altere arquivos de src/."
        ),
        schema=DISCOVERY_SCHEMA,
        role="Descoberta de negócio",
        type_name="qa-business-analyst",
        model="pro",
    )

    features = discovery.get("funcionalidades") or []
    log(f"Funcionalidades mapeadas: {len(features)}")

    phase("2-auditorias-paralelas")

    async def audit_feature_safe(feature):
        fid = feature.get("id", "SEM-ID")
        fname = feature.get("nome", "")
        route = feature.get("rota", "/")
        try:
            return await agent(
                prompt=(
                    f"Audite a funcionalidade {fid} ({fname}) em {target_url}{route} "
                    f"(run_id={run_id}). Valide fluxo completo, layout (1440px/768px/390px), "
                    "acessibilidade axe-core (WCAG 2.1 AA), injeção de falha HTTP 500/timeout/offline "
                    f"e confirme e-mail diagnóstico sanitizado em EMAIL_SINK_API_URL='{email_api_url}' "
                    "(se vazio, marque status_email_suporte='BLOQUEADO'). "
                    f"Use prefixo qa_e2e_{run_id}_ e limpe dados sintéticos criados."
                ),
                schema=FEATURE_AUDIT_SCHEMA,
                role=f"E2E {fid}",
                type_name="e2e-fault-auditor",
                model="flash",
            )
        except BudgetExceeded:
            raise
        except Exception as exc:
            log(f"Falha isolada ao auditar {fid}: {exc}")
            return {
                "feature_id": fid,
                "status_funcional": "BLOQUEADO",
                "status_erro_ux": "BLOQUEADO",
                "status_email_suporte": "BLOQUEADO",
                "lgpd_conforme": True,
                "falhas": [f"Erro na execução do agente: {exc}"],
                "melhor_solucao": "Investigar erro do agente/ambiente e reexecutar a trilha desta funcionalidade.",
            }

    async def run_db_finops_safe():
        try:
            return await agent(
                prompt=(
                    f"Execute as Fases 4 e 5 da skill homolog-audit-e2e sobre o repositório "
                    f"{repo_root} e banco de homologação (SOMENTE LEITURA / SELECT). "
                    "Audite RLS, policies permissivas, SECURITY DEFINER sem search_path, "
                    "referências soft e órfãos (supabase-integrity-checks.sql / audit-collections-integrity.mjs), "
                    "k6 p95/p99 se disponível e desperdícios FinOps (paginação, Realtime, worker, cron, IA)."
                ),
                schema=DB_FINOPS_SCHEMA,
                role="Banco, segurança e FinOps",
                type_name="db-integrity-finops",
                model="pro",
            )
        except BudgetExceeded:
            raise
        except Exception as exc:
            log(f"Falha isolada na trilha banco/FinOps: {exc}")
            return {
                "orfaos_encontrados": 0,
                "falhas_seguranca": [f"BLOQUEADO: {exc}"],
                "gargalos_performance": [],
                "riscos_custo_finops": [],
                "solucoes_recomendadas": ["Verificar acesso somente leitura ao banco e reexecutar Fases 4 e 5."],
            }

    async def run_track(track_name):
        if track_name == "e2e":
            return await parallel(features, audit_feature_safe)
        return await run_db_finops_safe()

    e2e_results, db_and_cost = await parallel(["e2e", "db"], run_track)

    phase("3-relatorio")
    report_path = f"artifacts/homolog-audit/relatorio-auditoria-homolog-{run_id}.md"
    final_path = await agent(
        prompt=(
            "Consolide todos os resultados abaixo seguindo exatamente o template em "
            ".agents/skills/homolog-audit-e2e/references/report-template.md. "
            f"Salve o relatório final em {report_path} (sem expor segredos ou PII). "
            f"Retorne apenas o caminho salvo.\n\n"
            f"TARGET_URL: {target_url}\nRUN_ID: {run_id}\n"
            f"DESCOBERTA: {discovery}\n\n"
            f"E2E: {e2e_results}\n\n"
            f"BANCO_PERF_FINOPS: {db_and_cost}"
        ),
        schema={"type": "string"},
        role="Relatório ISO/IEC 25010",
        type_name="self",
        model="pro",
    )
    return final_path


try:
    result_path = await with_budget(run_audit, max_agents=40, max_seconds=5400)
    log(f"Auditoria concluída: {result_path}")
    print(result_path)
except BudgetExceeded as exc:
    log(f"Workflow interrompido pelo orçamento: {exc}")
    print(f"BUDGET_EXCEEDED: {exc}")
