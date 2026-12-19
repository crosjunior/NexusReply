-- ============================================================================
-- Rollback 0063: Remove tabela cms_store_merchants e restaura campos anteriores
--                da coleção `lojas`
-- ============================================================================

drop trigger if exists trg_cms_store_merchants_updated_at on public.cms_store_merchants;
drop function if exists public.touch_cms_store_merchants_updated_at();
drop table if exists public.cms_store_merchants;

update public.cms_collections
set
  fields = $fields$[
    { "key": "tipo", "type": "select", "label": "Tipo", "options": ["Loja", "Quiosque", "Sala", "Âncora", "Serviço"] },
    { "key": "numero", "type": "text", "label": "Número / unidade", "width": "half" },
    { "key": "piso", "type": "text", "label": "Piso / andar", "width": "half", "options": ["Térreo", "1º piso", "2º piso", "3º piso", "G1", "G2"] },
    { "key": "segmento", "help": "Ex.: Moda feminina, Perfumaria e cosméticos", "type": "text", "label": "Segmento (texto livre)" },
    { "key": "telefone", "type": "text", "label": "Telefone", "width": "half" },
    { "key": "whatsapp", "type": "text", "label": "WhatsApp", "width": "half" },
    { "key": "site", "type": "url", "label": "Site", "width": "half" },
    { "key": "instagram", "type": "url", "label": "Instagram", "width": "half" },
    { "key": "imagem", "type": "image", "label": "Foto da fachada" },
    { "key": "logo", "type": "image", "label": "Logo" },
    { "key": "descricao", "type": "textarea", "label": "Descrição" },
    { "key": "horario", "type": "text", "label": "Horário próprio" }
  ]$fields$::jsonb,
  updated_at = now()
where key = 'lojas';
