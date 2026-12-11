-- =====================================================================
-- Migration 0021: Remoção definitiva de workspaces duplicados de teste
-- Remove os 3 registros duplicados ("carlos" / "carlos (Desativado #1/#2/#3)")
-- preservando integralmente Villamar Shopping, Praiamar Shopping,
-- Brisamar Shopping e Praiamar Corporate.
-- =====================================================================

do $$
declare
  v_villamar_ws uuid := '466cff5e-cd5b-4283-a5b2-1663b120ecb3';
begin
  -- Remove os 3 IDs duplicados específicos gerados no cadastro inicial
  -- e qualquer outro workspace de teste chamado "carlos" / "carlos (Desativado...)"
  -- que não seja o workspace principal (Villamar Shopping).
  delete from public.workspaces
  where id <> v_villamar_ws
    and (
      id in (
        'b3806bad-9d6a-4e69-a0f3-2b370bfee6f5',
        '7b40f617-4cd1-4fa5-adf6-d6e2ea176109',
        '338e6a33-d97b-4b7b-8f61-bbc0359de5f0'
      )
      or name = 'carlos'
      or name ilike 'carlos (Desativado%'
    );
end
$$;
