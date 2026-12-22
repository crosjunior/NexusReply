"use client";

import { useState } from "react";
import { Loader2, MapPin } from "lucide-react";
import { Field } from "@/components/ui/Modal";
import { formatCep } from "@/lib/company/profile-fields";

export interface ProfileAddressState {
  address_cep: string;
  address_street: string;
  address_number: string;
  address_complement: string;
  address_neighborhood: string;
  address_city: string;
  address_state: string;
}

export function AddressCepFields({
  value,
  onChange,
}: {
  value: ProfileAddressState;
  onChange: (next: ProfileAddressState) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [cepError, setCepError] = useState<string | null>(null);

  async function handleCepChange(raw: string) {
    const clean = raw.replace(/\D/g, "").slice(0, 8);
    const formatted = formatCep(clean);
    setCepError(null);
    onChange({ ...value, address_cep: formatted });

    if (clean.length === 8) {
      setLoading(true);
      try {
        const res = await fetch(`https://viacep.com.br/ws/${clean}/json/`);
        const data = (await res.json()) as {
          erro?: boolean;
          logradouro?: string;
          bairro?: string;
          localidade?: string;
          uf?: string;
        };
        if (data.erro) {
          setCepError("CEP não encontrado.");
        } else {
          onChange({
            ...value,
            address_cep: formatted,
            address_street: data.logradouro || value.address_street,
            address_neighborhood: data.bairro || value.address_neighborhood,
            address_city: data.localidade || value.address_city,
            address_state: data.uf || value.address_state,
          });
        }
      } catch {
        setCepError("Não foi possível consultar o CEP agora.");
      } finally {
        setLoading(false);
      }
    }
  }

  return (
    <div className="sm:col-span-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-3">
      <div className="flex items-center gap-2 text-xs font-semibold text-zinc-800">
        <MapPin className="h-3.5 w-3.5 text-brand-600" />
        Endereço completo (busca automática por CEP)
      </div>

      <div className="grid gap-3 sm:grid-cols-6">
        <div className="sm:col-span-2">
          <Field label="CEP">
            <div className="relative">
              <input
                className="input w-full bg-white pr-8"
                placeholder="00000-000"
                maxLength={9}
                value={value.address_cep}
                onChange={(e) => handleCepChange(e.target.value)}
              />
              {loading && (
                <Loader2 className="absolute right-2.5 top-2.5 h-4 w-4 animate-spin text-brand-600" />
              )}
            </div>
          </Field>
          {cepError && <p className="mt-1 text-[11px] text-rose-600">{cepError}</p>}
        </div>

        <div className="sm:col-span-4">
          <Field label="Logradouro / Rua">
            <input
              className="input w-full bg-white"
              placeholder="Av., Rua, Alameda…"
              value={value.address_street}
              onChange={(e) => onChange({ ...value, address_street: e.target.value })}
            />
          </Field>
        </div>

        <div className="sm:col-span-2">
          <Field label="Número">
            <input
              className="input w-full bg-white"
              placeholder="Ex.: 123"
              value={value.address_number}
              onChange={(e) => onChange({ ...value, address_number: e.target.value })}
            />
          </Field>
        </div>

        <div className="sm:col-span-2">
          <Field label="Complemento">
            <input
              className="input w-full bg-white"
              placeholder="Sala, Apto, Bloco…"
              value={value.address_complement}
              onChange={(e) => onChange({ ...value, address_complement: e.target.value })}
            />
          </Field>
        </div>

        <div className="sm:col-span-2">
          <Field label="Bairro">
            <input
              className="input w-full bg-white"
              placeholder="Bairro"
              value={value.address_neighborhood}
              onChange={(e) => onChange({ ...value, address_neighborhood: e.target.value })}
            />
          </Field>
        </div>

        <div className="sm:col-span-4">
          <Field label="Cidade">
            <input
              className="input w-full bg-white"
              placeholder="Cidade"
              value={value.address_city}
              onChange={(e) => onChange({ ...value, address_city: e.target.value })}
            />
          </Field>
        </div>

        <div className="sm:col-span-2">
          <Field label="UF">
            <input
              className="input w-full bg-white uppercase"
              placeholder="SP"
              maxLength={2}
              value={value.address_state}
              onChange={(e) => onChange({ ...value, address_state: e.target.value.toUpperCase().slice(0, 2) })}
            />
          </Field>
        </div>
      </div>
    </div>
  );
}
