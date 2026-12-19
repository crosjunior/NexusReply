import type { Metadata } from "next";
import MerchantPortalClient from "@/components/portal/MerchantPortalClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Portal do Lojista · Gestão da Landing Page",
  description:
    "Acesse com seu e-mail e senha para gerenciar as informações, banner, ofertas e cupons da Landing Page da sua loja.",
};

export default function MerchantPortalPage() {
  return <MerchantPortalClient />;
}
