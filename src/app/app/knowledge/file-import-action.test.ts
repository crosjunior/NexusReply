import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  revalidatePath: vi.fn(),
  getCrmContext: vi.fn(),
  assertCan: vi.fn(),
  assertKnowledgeBaseCapacity: vi.fn(),
  insertKnowledgeChunksOptimized: vi.fn(),
  logAudit: vi.fn(),
  extractDocumentBuffer: vi.fn(),
  docInsertSingle: vi.fn(),
  docDeleteChain: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/crm/context", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/crm/context")>();
  return {
    ...actual,
    getCrmContext: mocks.getCrmContext,
    assertCan: mocks.assertCan,
  };
});
vi.mock("@/lib/cms/embeddings", () => ({
  assertKnowledgeBaseCapacity: mocks.assertKnowledgeBaseCapacity,
  insertKnowledgeChunksOptimized: mocks.insertKnowledgeChunksOptimized,
}));
vi.mock("@/lib/crm/audit", () => ({ logAudit: mocks.logAudit }));
vi.mock("@/lib/knowledge/extractors", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/knowledge/extractors")>();
  return {
    ...actual,
    extractDocumentBuffer: mocks.extractDocumentBuffer,
  };
});
vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({
    from: (table: string) => {
      if (table !== "knowledge_documents") throw new Error(`unexpected table ${table}`);
      return {
        insert: () => ({
          select: () => ({
            single: mocks.docInsertSingle,
          }),
        }),
        delete: () => ({
          eq: () => ({
            eq: mocks.docDeleteChain,
          }),
        }),
      };
    },
  }),
}));

import { ForbiddenError } from "@/lib/crm/context";
import { KnowledgeExtractionError, SCANNED_PDF_ERROR_MESSAGE } from "@/lib/knowledge/extractors";
import { MAX_KNOWLEDGE_FILE_BYTES } from "@/lib/knowledge/limits";
import { importKnowledgeFileAction } from "./file-import-action";

function makeFormData(baseId: string, file: File): FormData {
  const fd = new FormData();
  fd.set("baseId", baseId);
  fd.set("file", file);
  return fd;
}

describe("importKnowledgeFileAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCrmContext.mockResolvedValue({
      userId: "u-1",
      userEmail: "user@empresa.com.br",
      workspaceId: "ws-1",
    });
    mocks.assertCan.mockImplementation(() => {});
    mocks.assertKnowledgeBaseCapacity.mockResolvedValue({ ok: true, current: 2, max: 30 });
    mocks.docInsertSingle.mockResolvedValue({ data: { id: "doc-1" }, error: null });
    mocks.insertKnowledgeChunksOptimized.mockResolvedValue(undefined);
    mocks.logAudit.mockResolvedValue(undefined);
    mocks.docDeleteChain.mockResolvedValue({ error: null });
  });

  it("bloqueia perfil sem permissão de criação em knowledge", async () => {
    mocks.assertCan.mockImplementation(() => {
      throw new ForbiddenError("Seu perfil de acesso não permite esta ação.");
    });

    const fd = makeFormData("base-1", new File(["a;b\n1;2"], "tabela.csv", { type: "text/csv" }));
    const res = await importKnowledgeFileAction(fd);

    expect(res.ok).toBe(false);
    expect(res.error).toContain("não permite");
    expect(mocks.docInsertSingle).not.toHaveBeenCalled();
  });

  it("rejeita arquivo acima de MAX_KNOWLEDGE_FILE_BYTES sem chamar extração", async () => {
    const bigBuf = new Uint8Array(MAX_KNOWLEDGE_FILE_BYTES + 1);
    const fd = makeFormData("base-1", new File([bigBuf], "grande.pdf", { type: "application/pdf" }));
    const res = await importKnowledgeFileAction(fd);

    expect(res.ok).toBe(false);
    expect(res.error).toContain("5 MB");
    expect(mocks.extractDocumentBuffer).not.toHaveBeenCalled();
  });

  it("não grava fonte nem chunks quando PDF escaneado falha na extração", async () => {
    mocks.extractDocumentBuffer.mockRejectedValue(
      new KnowledgeExtractionError(SCANNED_PDF_ERROR_MESSAGE),
    );

    const fd = makeFormData("base-1", new File(["%PDF-1.4"], "escaneado.pdf", { type: "application/pdf" }));
    const res = await importKnowledgeFileAction(fd);

    expect(res).toEqual({
      ok: false,
      count: 0,
      error: "Este PDF é uma imagem; envie a versão com texto ou um XLSX/markdown",
    });
    expect(mocks.docInsertSingle).not.toHaveBeenCalled();
    expect(mocks.insertKnowledgeChunksOptimized).not.toHaveBeenCalled();
  });

  it("indexa documento válido, grava chunks e registra auditoria mesmo se logAudit falhar", async () => {
    mocks.extractDocumentBuffer.mockResolvedValue({
      sourceType: "xlsx",
      text: "## Unidades\n\nLoja: 101; Area: 50 m2; Valor: R$ 9.000,00",
      sheetsCount: 1,
    });
    mocks.logAudit.mockRejectedValue(new Error("audit offline"));

    const fd = makeFormData(
      "base-1",
      new File(["bytes"], "unidades.xlsx", {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    );
    const res = await importKnowledgeFileAction(fd);

    expect(res).toEqual({ ok: true, count: 1 });
    expect(mocks.docInsertSingle).toHaveBeenCalledTimes(1);
    expect(mocks.insertKnowledgeChunksOptimized).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws-1",
        baseId: "base-1",
        documentId: "doc-1",
      }),
    );
    expect(mocks.logAudit).toHaveBeenCalledTimes(1);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/app/knowledge/base-1");
  });
});
