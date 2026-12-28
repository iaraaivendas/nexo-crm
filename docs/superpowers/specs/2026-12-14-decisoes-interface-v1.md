# Decisões do Matheus para fechar a interface da V1 (14/12/2026)

Respondidas pelo Matheus em 14/12/2026, numa bateria de 10 perguntas. Elas complementam o desenho `2026-12-14-visual-pipefy-todas-telas-design.md` e, onde conflitarem, valem estas.

**Prioridade (mensagem do Matheus):** "Impossível seguirmos para uma V2 sem ter a interface e suas interações prontas agora." O foco é:
1. interface e interações;
2. nível de resposta no celular e no computador;
3. multiempresa e os recursos de cada empresa.

**Prazo:** validação até quinta, 17/12/2026.

| # | Assunto | Decisão |
|---|---|---|
| 1 | Letras | Trocar para **Plus Jakarta Sans** e refazer a hierarquia: títulos fortes, textos de apoio leves, rótulos miúdos espaçados. Isso substitui a regra "IBM Plex em tudo" do desenho anterior. |
| 2 | Edição do card | **Tudo editável no próprio lugar.** Ao sair do campo, salva sozinho, mostra "Salvo ✓" e oferece "Desfazer" por 5 segundos. Vale para nome, telefone, responsável, valor, procedimento, unidade, temperatura, etiquetas, vencimento e observações. |
| 3 | Conversas no celular | Abas **"Conversa \| Ficha"** no topo da conversa aberta. A Ficha tem os dados do contato e do card, editáveis. |
| 4 | Permissões | **Vendedor edita só os cards em que é responsável.** Gestor e dono editam todos. **Só dono e gestor excluem.** A regra vale no servidor, não só na tela. |
| 5 | Ana × humano | Botão **"Assumir conversa"** sempre disponível. Ao clicar, a Ana pausa naquele contato até alguém devolver a conversa para ela. |
| 6 | Servidor | **Servidor novo na Hetzner só para o CRM.** O Matheus cria a conta e o servidor e paga. O Claude instala. |
| 7 | Prioridade | **Fazer tudo:** a fase 2 do visual, tela por tela, entra junto com o resto. |
| 8 | Validação de quinta | O **Matheus valida com o número dele**, no servidor real, com dados de teste. A Be essence entra depois da aprovação dele. |
| 9 | Animações | Nível **sóbrio** (transitions-dev): "Salvo ✓", painéis deslizando, totais mudando suave, carregamento elegante e campo que balança no erro. Sem inclinar cards e sem contadores girando. |
| 10 | Aparelho principal | **Computador** primeiro. O celular precisa funcionar por completo, mas o capricho começa no computador. |

## Achados que entram junto

**Revisão da fase 1 (Important):**
- o X da janela some ao rolar no celular;
- o anel de foco das abas fica cortado;
- o chip longo não mostra reticências;
- os rótulos dos campos (`.field-label`) e o título da página não têm os valores do clone.

**Teste de edição (14/12):**
- no card do Funil, nome, telefone e responsável são só texto;
- no celular, a conversa não dá acesso aos dados do contato e do card;
- no celular, o botão fixo "Mover para fase" cobre o campo de observações do card;
- o app não tem marco `<main>`, que é usado por leitor de tela.
