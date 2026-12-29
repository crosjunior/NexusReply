"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft } from "lucide-react";
import { ContactTransferModal, type TransferMemberOption } from "./ContactTransferModal";
import type { CrmContact } from "@/app/app/contacts/actions";

interface ContactTransferTriggerProps {
  contact: Pick<
    CrmContact,
    "id" | "name" | "username" | "email" | "phone_number" | "company" | "owner_user_id" | "responsible" | "lead_status"
  >;
  teamMembers: TransferMemberOption[];
}

export function ContactTransferTrigger({ contact, teamMembers }: ContactTransferTriggerProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-secondary inline-flex items-center gap-1.5 text-xs"
        title="Transferir lead/contato"
      >
        <ArrowRightLeft className="h-3.5 w-3.5" />
        Transferir
      </button>
      {open && (
        <ContactTransferModal
          contact={contact}
          teamMembers={teamMembers}
          onClose={() => setOpen(false)}
          onSuccess={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      )}
    </>
  );
}
