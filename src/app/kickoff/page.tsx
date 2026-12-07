import type { Metadata } from "next";
import { KickoffFormClient } from "./KickoffFormClient";

export const metadata: Metadata = {
  title: "Formulário de Kickoff e Alinhamento — Shopping Villamar",
  description: "Projeto Agentes de IA & Funil Comercial Digital • Grupo Mendes | Conexão Ágil",
};

export default function PublicKickoffPage() {
  return <KickoffFormClient />;
}
