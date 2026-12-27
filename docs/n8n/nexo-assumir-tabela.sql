-- Rodar UMA vez no Postgres da Ana, só com o ok do Matheus, antes de ativar o workflow
-- "Nexo - Assumir cala a Ana". Só acrescenta: cria uma tabela nova, prefixada com nexo_,
-- e não mexe em estado_lead nem em mensagens.
--
-- Guarda os avisos já aplicados: event_id repetido não muda nada, e um aviso com "em" mais
-- antigo que o último aplicado para o mesmo telefone é ignorado.
CREATE TABLE IF NOT EXISTS nexo_avisos_assumir (
  event_id uuid PRIMARY KEY,
  telefone text NOT NULL,
  evento text NOT NULL,
  em timestamptz NOT NULL,
  aplicado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nexo_avisos_assumir_telefone_em_idx
  ON nexo_avisos_assumir (telefone, em DESC);
