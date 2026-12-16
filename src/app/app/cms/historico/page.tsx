"use client";

import { useEffect, useState } from "react";
import { Badge, Card, Empty, fmtDateTime, PageHeader, Spinner } from "@/components/cms-v2/ui";
import { cmsApi } from "@/lib/cms-v2/api-client";

const ENT: Record<string, string> = {
  cms_items: "Item",
  cms_sections: "Seção",
  cms_sites: "Página",
  cms_collections: "Coleção",
  cms_admins: "Administrador",
};

const ACT: Record<string, [string, "success" | "blue" | "error"]> = {
  insert: ["Criou", "success"],
  update: ["Editou", "blue"],
  delete: ["Excluiu", "error"],
};

export default function CmsHistoryPage() {
  const [rows, setRows] = useState<any[] | null>(null);

  useEffect(() => {
    cmsApi
      .audit(300)
      .then(setRows)
      .catch(() => setRows([]));
  }, []);

  return (
    <>
      <PageHeader
        title="Histórico de alterações"
        desc="As últimas 300 alterações feitas no CMS, com quem fez e quando."
      />

      <Card>
        {!rows ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <Empty icon="🕘">Nenhuma alteração registrada ainda.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-gray-500">
                  <th className="py-2 text-start font-medium">Quando</th>
                  <th className="py-2 text-start font-medium">Quem</th>
                  <th className="py-2 text-start font-medium">Ação</th>
                  <th className="py-2 text-start font-medium">O quê</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className="border-t border-gray-100 dark:border-gray-800"
                  >
                    <td className="py-2.5 whitespace-nowrap text-gray-500">
                      {fmtDateTime(r.at)}
                    </td>
                    <td className="py-2.5 text-gray-700 dark:text-gray-300">
                      {r.actor || "sistema"}
                    </td>
                    <td className="py-2.5">
                      <Badge color={ACT[r.action]?.[1] || "blue"}>
                        {ACT[r.action]?.[0] || r.action}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-gray-800 dark:text-white/90">
                      {ENT[r.entity] || r.entity}: {r.summary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
