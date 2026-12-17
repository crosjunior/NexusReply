-- Adiciona coluna image_url para imagem 1:1 de produtos e serviços no catálogo CRM
alter table public.products
  add column if not exists image_url text;
