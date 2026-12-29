-- Rollback Migration 0075
alter table public.crm_form_submissions
  drop column if exists fields_snapshot,
  drop column if exists form_version;

alter table public.crm_forms
  drop column if exists version;
