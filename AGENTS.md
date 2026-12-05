# Regras de construção da R Sistemas

Estas regras se aplicam a todo o código deste projeto. O PLANO.md define o escopo e a ordem das entregas.

> **Governança de IAs**: antes de editar qualquer coisa, leia `_arquivo_morto/GOVERNANCA_IAs/CONTEXTO_INICIAL_CODEX.md` e `PAPEIS_E_QUADRO_DE_ATRIBUICOES.md` (mesma pasta). Definem papéis (proprietário/executor/auditor), fluxo de aprovação e pacote de evidência obrigatórios.

- Organize o código por responsabilidade e domínio. Mantenha interfaces explícitas entre PDV, catálogo, Cardápio, KDS, REMO e pagamentos. Preserve a independência operacional da REMO e use sua API na integração.
- Separe interface, regras de negócio e acesso a dados ou serviços externos. Mantenha dependências previsíveis e evite dependências circulares.
- Mantenha uma implementação por regra de negócio. Antes de escrever uma função, procure uma equivalente. Compartilhe validações e cálculos quando tiverem o mesmo significado. Evite abstrações prematuras e dependências compartilhadas sem necessidade.
- Centralize cada gravação na operação responsável. Use uma fonte de verdade para cada dado e evite gravar o mesmo fato em tabelas, arquivos ou serviços paralelos. Use transações para alterações que precisam ser confirmadas juntas e idempotência para operações que podem ser repetidas.
- Reaproveite código existente quando preservar o contrato, a segurança e a facilidade de manutenção. Trate o App do Rafa como referência de leitura. Avalie qualquer código legado antes de incorporá-lo ao novo projeto.
- Remova código morto, imports, dependências e caminhos obsoletos quando confirmar que não têm consumidores. Preserve o comportamento de quem já usa o fluxo e verifique as regressões relevantes.
- Aplique autorização e isolamento por empresa no servidor e no banco. Valide entradas nas fronteiras e mantenha segredos fora do repositório e do navegador.
- Faça mudanças pequenas e legíveis. Verifique o fluxo pela entrada que o usuário realmente usa e registre limitações de validação.
- Preserve o layout aprovado da frente de caixa do PDV. A tela de Vendas ocupa a janela, com Pedidos online no topo e ações abreviadas no rodapé fixo. Concentre a legenda dos botões no Manual. As funções abrem em diálogos com rolagem interna. Em mudanças de interface, valide no Chrome a abertura e o fechamento dos painéis, o rodapé em telas estreitas e os atalhos de venda.
## REGRA INVIOLÁVEL — CONFINAMENTO DO PROJETO

Todo artefato do ecossistema — código-fonte, configurações, documentação, migrations, assets, dados de trabalho e qualquer arquivo com valor para o produto — DEVE existir dentro de `C:\Users\RAFAEL_C\Desktop\Ecosistema`. Nenhum código pode ser escrito, nenhum worktree/branch/checkout pode ser criado e nenhum artefato pode ser produzido fora dessa pasta. Sem exceção.

Exceções permitidas (não são artefatos do projeto): caches de ferramentas (`.gradle`, `__pycache__`, `node_modules`), worktrees temporários de agentes que SOMENTE leem o repo, e credenciais de contas (Vercel, Supabase, GitHub, Mercado Pago, Asaas). Todo worktree ou checkout temporário deve ser removido ao final do trabalho — nada pode ficar dependendo de caminho fora de `Desktop\Ecosistema`.

Critério de aceite obrigatório antes de qualquer entrega: executar `git worktree list` nos dois repositórios e confirmar que todo caminho listado está dentro de `Desktop\Ecosistema`; confirmar `git status` limpo e sincronizado com `origin`; e listar qualquer arquivo do projeto referenciado por caminho absoluto externo.

Violação desta regra é motivo de rejeição da entrega.

## Saneamento por módulo — regra obrigatória

Ao concluir um MÓDULO completo em produção (não a cada incremento), é obrigatório executar saneamento: remover worktrees e branches locais de tarefas já mergeadas, confirmar `git worktree list` limpo, `git status` sincronizado e listar o que foi preservado e por quê. O saneamento é local; branches remotas permanecem como histórico. Dúvida sobre o que remover → preservar e reportar. Evidências do saneamento ficam em `_arquivo_morto/painel-evidencia-historico/`.

## Limites de linhas e camadas — regras invioláveis

| Tipo de arquivo | Limite máximo |
| --- | ---: |
| Entry point cliente (`pdv.mjs`, `cardapio.mjs` e equivalentes) | 80 linhas |
| Módulo cliente de interface, regra ou estado | 200 linhas |
| Camada de dados cliente | 300 linhas |
| Biblioteca de servidor (`lib/*.mjs`) | 150 linhas |
| Function HTTP (`api/*`) | 100 linhas |
| HTML | 200 linhas, sem lógica inline |
| CSS por tela | 500 linhas |
| Migration SQL | Sem limite de linhas; uma responsabilidade por arquivo |

1. Nenhum arquivo pode ultrapassar o limite de seu tipo.
2. Cada funcionalidade deve separar `interface/` (DOM, eventos, renderização), `regras/` (cálculos, estados e validações puras) e `dados/` (Supabase e APIs externas). Um arquivo nunca mistura duas camadas.
3. Código novo entra em módulo novo ou existente do domínio, nunca em arquivo que já atingiu o limite.
4. Antes de criar uma função, procurar equivalente existente; reuso tem prioridade sobre duplicação.
5. Código sem consumidor em produção deve ser removido ou movido para `_arquivo_morto/`. Páginas de teste e scripts de homologação não devem ser publicados.
6. Antes de entregar: contar as linhas de todos os arquivos, usar `git grep` para comprovar consumidores de cada módulo e testar o fluxo principal de ponta a ponta.

Ordem de refatoração: começar por `pdv.mjs` e pelos quatro arquivos de teste/protótipo publicados sem consumidor; depois tratar os demais arquivos acima do limite. Preservar o comportamento publicado durante a divisão em módulos.

## Deploy automático Vercel — RESOLVIDO em 22/11/2026

**Fato verificado em 04/12/2026 (auditoria com evidências da API da Vercel):** o projeto `novo-ecossistema` está conectado ao GitHub `R-sistemas/Novo_Ecosistema` desde **22/11/2026 ~18h21 UTC** (`link.createdAt`). Todo push na `main` dispara deploy automático de produção (`source:"git"`, `target:"production"`) — comportamento observado em série desde 22/11, incluindo o deploy do SHA `51c4ab9` em 04/12. A `r-sistemas-central` compartilha o mesmo repositório e também recebe deploy automático (diretório `central/`).

**ARMADILHA documentada:** `gitProviderOptions.createDeployments = "disabled"` na API **NÃO impede** deploys git→produção. O flag tem outra semântica; não usar como prova de ausência de integração. A prova real é a série de deployments `source:"git"`.

**Histórico:** em 20/11 o diagnóstico registrou `link: null` e tentativa de conexão via CLI falhou (`_arquivo_morto/vercel-git-2026-11-20/`). A conexão ocorreu dois dias depois, provavelmente pelo painel da Vercel.

**Regra operacional vigente:** push na `main` = produção imediata. Branches `codex/*` só mergeiam após homologação — merge na main já é publicação. O auditor deve tratar todo merge como deploy iminente.

**Decisão do proprietário (economia — sem Vercel Pro por ora):** o projeto `remo` NÃO está conectado ao Git. Portanto: **todo merge na `main` que altere arquivos consumidos pelo projeto REMO exige deploy manual do Codex via `vercel --prod` no diretório do projeto REMO, dentro da mesma janela de deploy** — sem exceção e sem depender de lembrete do auditor. O auditor deve verificar, em toda janela de deploy, se houve mudança na REMO e se o deploy manual foi executado e reportado. Esta regra permanece até que o responsável autorize explicitamente o upgrade para Vercel Pro.

## Diretriz permanente — fase pré-lançamento (dados fictícios)

**Vigência:** até o proprietário declarar o lançamento comercial. A partir do lançamento, esta diretriz cessa automaticamente e proteção de dados passa a valer integralmente. **Observância obrigatória** para a IA executora e para a IA auditora — ambas devem aplicá-la em análises, pareceres e aprovações.

Na fase atual, **todas as empresas cadastradas são fictícias** e os registros operacionais são **dados de teste, descartáveis por decisão do proprietário**.

Regras práticas derivadas:

- **Não bloquear** descontinuação, remoção ou substituição de integrações e caminhos legados alegando risco a dados fictícios. Se o registro for descartável, ele não é argumento de preservação.
- **Segurança técnica continua obrigatória**: isolamento por empresa, autenticação, segredos fora do repositório, idempotência e transações seguem valendo — a diretriz dispensa proteção de *dados*, não de *código*.
- **Proteção de dados não comerciais não prevalece sobre decisão arquitetural**: quando houver conflito entre preservar um registro fictício e executar uma mudança estrutural correta, a mudança estrutural vence.
- Registros reais futuros (pós-lançamento) não se enquadram nesta diretriz — qualquer tratamento deles exige regra própria.

## Regra inviolável — MEMÓRIA PERSISTENTE DAS IAs (Devin e Codex) — criada em 05/12/2026

**Origem:** o proprietário identificou que pareceres e decisões emitidos apenas no chat se perdiam entre sessões — o Codex não consegue ler a conversa e o auditor não retinha o contexto. A partir de agora, NADA que tenha valor de governança pode existir só no chat. **A regra vincula TODAS as IAs do ecossistema: auditor (Devin) e executor (Codex).**

### 1. Persistência obrigatória — vale para ambas as IAs

- **Todo parecer de auditoria, veredito, GO/NO-GO e relatório de investigação do auditor DEVE ser gravado em arquivo `.md`** dentro de `_arquivo_morto/painel-evidencia-historico/<dominio>/` (ou pasta de evidência equivalente do módulo), ANTES de encerrar o turno. Responder no chat sem persistir = entrega incompleta.
- **Todo relatório de execução do Codex** (já praticado) deve continuar sendo gravado em arquivo de evidência do domínio, incluindo: o que foi executado, evidências, pendências, comandos de autorização solicitados e estado final do ambiente.
- Toda **decisão do proprietário** (aprovações, escolhas de domínio/marca, autorizações de janela, aceite de incrementos) deve ser registrada em arquivo no momento em que for tomada — nunca depender de memória de conversa.
- Todo **comando emitido ao Codex** deve ter sua essência registrada (pode ser o próprio relatório/enunciado salvo em arquivo), para que sessões futuras saibam o que foi ordenado e o que falta.

### 2. Releitura obrigatória antes de trabalhar — vale para ambas as IAs

**Antes de qualquer auditoria (Devin) ou janela de execução (Codex), a IA deve reler, nesta ordem:**

1. Este `AGENTS.md` (regras vigentes);
2. `PLANO.md` (escopo e fila);
3. `_arquivo_morto/GOVERNANCA_IAs/CONTEXTO_RETOMADA_CODEX_2026-12-04.md` (ou o contexto de retomada mais recente);
4. `_arquivo_morto/CHECKLIST_PRE_LANCAMENTO.md` (estado dos itens);
5. Os relatórios de evidência do domínio em questão (pasta `painel-evidencia-historico/<modulo>/`), incluindo pareceres anteriores do auditor e relatórios anteriores do executor.

Só depois de atualizar o contexto interno é que o trabalho começa. **Sessão nova = releitura obrigatória, sem exceção.**

### 3. Observância

Esta regra tem o mesmo peso das demais regras invioláveis. Qualquer IA que emitir parecer/relatório sem arquivo persistido ou iniciar trabalho sem releitura prévia está em desconformidade com o processo de governança.

## Regra inviolável — WIP ÚNICO: PROIBIDO ACÚMULO DE COMANDOS (criada em 05/12/2026)

**Origem:** com o rodízio de contas do Codex, o saldo semanal se esgota em ritmo imprevisível (horas de uso por dia). Comandos empilhados sem execução ficam "órfãos" — ninguém sabe o que está pendente, em que estado parou, ou se já foi parcialmente executado por outra sessão.

### Regras

1. **No máximo UM comando/janela de execução ativa por vez.** Enquanto uma tarefa não foi concluída, auditada e aceita, não se emite o próximo comando ao Codex.
2. **Fila explícita, não implícita:** a fila de trabalho vive no `CHECKLIST_PRE_LANCAMENTO.md` e no `PLANO.md`. Um item só entra "em execução" quando o comando for emitido — nunca deixar comandos emitidos sem acompanhamento.
3. **Troca de conta/licença só com trabalho commitado e reportado:** antes de alternar para a segunda licença, o Codex deve ter commitado tudo na branch e gravado o relatório de estado. Trabalho não commitado é trabalho em risco.
4. **Se uma tarefa atravessar a troca de licença,** a sessão nova DEVE começar pela releitura obrigatória (regra de memória persistente) e confirmar o ponto exato onde a anterior parou — via git log + relatório de evidência, nunca por suposição.
5. **Comando não executado não acumula:** se uma licença expirar com comando emitido e não iniciado, o proprietário decide explicitamente se mantém, reformula ou descarta — não se presume continuidade.

### Observância

Violação desta regra é motivo de rejeição: comando emitido sem trilha, tarefa paralela não auditada ou trabalho não commitado na troca de executor configuram acúmulo indevido.
