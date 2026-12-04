-- Tabelas da Tás Seguro no Supabase. Rode uma vez no SQL Editor do projeto.

-- Cotações vindas do site e o estado de cada uma no funil do CRM
create table if not exists cotacoes (
  id          serial primary key,
  criado      timestamptz not null default now(),
  dados       jsonb not null default '{}',   -- o que o cliente preencheu no formulário
  dados_corrigidos jsonb,                    -- correções feitas pelo corretor (nome, telefone...)
  etapa       text not null default 'novo',
  motivo      text not null default '',
  proxima     text not null default '',
  enviado_em  timestamptz,
  fu          int[] not null default '{}',
  historico   jsonb not null default '[]',
  nota        text not null default '',
  valor       text not null default '',
  arquivado   boolean not null default false,
  alterado    timestamptz,
  atualizado  timestamptz
);

-- Clientes (cadastros manuais e os que vieram de cotações fechadas)
create table if not exists clientes (
  id         text primary key,
  dados      jsonb not null default '{}',
  criado     timestamptz not null default now(),
  atualizado timestamptz not null default now()
);

-- Cache das consultas de placa (30 dias, para não pagar duas vezes)
create table if not exists placas (
  placa text primary key,
  dados jsonb not null,
  em    timestamptz not null default now()
);

-- Segurança: o site nunca fala direto com essas tabelas. Só o código do servidor
-- (conexão DATABASE_URL) lê e grava. Com RLS ligado e sem políticas, a API pública
-- do Supabase fica bloqueada.
alter table cotacoes enable row level security;
alter table clientes enable row level security;
alter table placas enable row level security;
