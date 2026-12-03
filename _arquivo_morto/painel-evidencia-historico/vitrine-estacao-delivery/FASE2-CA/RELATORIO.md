# Estação Delivery · Etapa 4 · Fase 2 · Central Administrativa

03/12/2026. A Fase 1 foi registrada no commit local `2eb3dc65d72ec354f324ad1d058269e2c7d22bec`, “Implementa a camada de banco da Estação Delivery”, com 9 migrations, 3 arquivos de teste e 6 evidências. A Fase 2 está na worktree `codex/estacao-delivery-fase2-ca`, baseada nesse commit. A `main` ficou em `0cbd493`. O ensaio usou apenas banco descartável e HTTP de loopback.

## Operações entregues

| Área | Operação e validação |
| --- | --- |
| Cidades | Consulta IBGE por código, confirmação de município/UF, criação em rascunho com alias reservado, lista e edição de rótulo/estado com revisão. O servidor consulta de novo na criação e ignora o município/UF enviados fora do contrato de entrada. |
| Lojas | Lista com busca e filtro por cidade. Vínculo ou mudança com setor opcional, slug e revisão esperada. Uma mudança entre cidades reserva a rota anterior pelo ED-M02 e exige nova aprovação para a rota nova. |
| Retirada | Configuração de endereço após confirmação da CA, habilitação ou desabilitação individual e auditoria. A RPC do ED-M04 rejeita habilitação sem endereço validado. |
| Fichas | Lista por cidade, prévia da revisão congelada, aprovação com CAS, reprovação com motivo e revogação. Aprovar publica a revisão em uma operação da Fase 1. |
| Publicação | Publicar e despublicar a ficha aprovada da rota vigente. A indisponibilidade por licença vem da política atual, em estado separado da publicação editorial. |
| Agenda | Agenda-base via RPC da Fase 1, com capacidade de intervenção CA. Comando CA com vigência UTC, retorno a automático, exceção fechada ou com até dois turnos e exclusão da exceção. As escritas conferem a revisão atual sob trava. |
| Auditoria e métricas | Trilhas das ações `ed.*` com autor, data, motivo e antes/depois. Métricas agregadas por dia, cidade, loja e origem, com leitura condicionada a capacidades próprias. |

## Integração e isolamento

- A navegação e as telas usam a Central existente. O módulo fica em `central/public/estacao-delivery/` com `interface`, `regras` e `dados`. A camada de dados usa o transporte autenticado já empregado pela CA. O caminho novo soma uma Function no projeto **central**, de 7 para 8. As 12 entradas do projeto principal ficam fora da alteração.
- A configuração de plataforma `ed_privado.ca_controle.ed_ca` nasce ausente e equivale a falso. Ela libera a entrada da CA e a criação da primeira cidade. Cidades e empresas seguem o escopo de rollout. A área visual consulta a configuração após o MFA. O banco revalida a flag e a capacidade nas operações.
- A rota CA `/estacao-delivery/previa#token=…` reaproveita o login existente. O fragmento fica no navegador. O conteúdo vem por POST autenticado, com `Cache-Control: private, no-store` e `X-Robots-Tag: noindex, nofollow`. A API responde com a mesma mensagem para prévia inválida, vencida, revogada ou sem autorização de revisão. O token está ausente dos eventos de auditoria.
- O gateway usa a chave de serviço da CA já prevista no onboarding somente para registrar os campos oficiais retornados pelo IBGE. A sessão com MFA e a capacidade de criar cidade são conferidas antes da consulta externa. A RPC de serviço verifica novamente a capacidade do autor. O navegador recebe somente os campos públicos da referência municipal. [Códigos dos municípios do IBGE](https://www.ibge.gov.br/explica/codigos-dos-municipios.php).

## Migrations complementares

| Versão | Responsabilidade |
| --- | --- |
| `20261203104501` | Chave de entrada da CA, escopo, capacidades e funções privadas de auditoria e replay. |
| `20261203104502` | Identidade municipal verificada no gateway e edição de cidade por revisão. |
| `20261203104503` | Lista e detalhe de estabelecimentos no escopo da CA, vínculo e mudança de rota. |
| `20261203104504` | Moderação, reprovação, estado editorial e contexto da prévia autenticada. |
| `20261203104505` | Intervenção e exceções de agenda, com reutilização da escrita da agenda-base. |
| `20261203104506` | Auditoria da ED e leitura de métricas atrás da flag. |

As nove migrations ED-M01…ED-M09 da Fase 1 foram mantidas. As seis complementares foram executadas na ordem acima sobre a base em memória.

## Homologação

A suíte concluiu com sucesso. O fluxo criou a cidade, vinculou a loja, simulou o envio da ficha, abriu a prévia, aprovou, despublicou e republicou. Uma reprovação com motivo preservou a ficha publicada. A mudança de cidade reservou a rota anterior. A retirada exigiu confirmação do endereço e a mudança registrou autor, data e antes/depois. A homologação também conferiu agenda, intervenção CA, exceção de data, suspensão refletida e contadores separados por origem.

Os negativos cobriram flag desligada, CA sem capacidade, ausência de MFA ou sessão, tentativa de gestor, loja fora do escopo ou da cidade informada, alias reservado, revisão antiga e prévia vencida, revogada ou sem permissão. O Chrome verificou a navegação com a flag desligada, a aprovação pela interface, a leitura da suspensão e as métricas. A prévia abriu em nova sessão após login e coube em 360 px. [Prévia em 360 px](PREVIA-360.png) · [Métricas em 1280 px](METRICAS-1280.png).

Execução reproduzível com `node --test tests/estacao-delivery-ca.mjs`. O ensaio usa as migrations reais e o handler HTTP da ED com banco PGlite, sessão fictícia e transporte simulado de Supabase e IBGE. A consulta pública ao IBGE foi conferida em separado, com Vianópolis, código 5222005 e UF GO. As capturas e os logs usam dados fictícios.

[Evidência dos testes](TESTES.txt) · [Diff](DIFF.patch) · [Contagens, hashes e estado Git](ESTADO-GIT.txt).

## Pendências para Fase 3 e seguintes

- Na CG, criar e submeter a ficha com isolamento do lojista, persistência dos campos autorizados, acesso à revisão rejeitada e upload validado de logo e foto. O ensaio criou os envios do lojista em fixture SQL. A prévia atual apresenta nome, segmento e revisão. A entrega autenticada dos bytes das mídias depende de provisionar o Storage privado.
- Conectar as preferências ao CO, incluindo a opção de retirada por loja, endereço restrito ao pedido e regressão do QR da mesa. O checkout do CO ficou fora deste incremento.
- Conectar o coletor de eventos, as rotas públicas e a atribuição de origem na jornada de pedido. A tela de métricas desta fase usa os agregados do banco, alimentados por chamadas de serviço fictícias durante o teste.
