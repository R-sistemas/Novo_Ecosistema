# Estação Delivery · Etapa 4 · Fase 1 · Banco

03/12/2026. Implementação local para auditoria. As migrations foram preparadas na branch `codex/estacao-delivery-fase1-banco`, derivada de `main` em `0cbd493`. A conta de produção e as integrações externas ficaram fora do ensaio.

## Migrations e aplicação

| ID | Versão | Responsabilidade |
| --- | --- | --- |
| ED-M01 | [20261203103001_ed_cidades.sql](../../../worktrees/estacao-delivery-fase1-banco/supabase/migrations/20261203103001_ed_cidades.sql) | Cidades, coerência UF/prefixo IBGE, aliases reservados e identidade de host. |
| ED-M02 | [20261203103002_ed_estabelecimentos.sql](../../../worktrees/estacao-delivery-fase1-banco/supabase/migrations/20261203103002_ed_estabelecimentos.sql) | Vínculo único por empresa, caminho canônico e reserva transacional do caminho anterior. |
| ED-M03 | [20261203103003_ed_fichas.sql](../../../worktrees/estacao-delivery-fase1-banco/supabase/migrations/20261203103003_ed_fichas.sql) | Fichas versionadas, mídia privada por empresa, publicação com CAS e prévias revogáveis. |
| ED-M04 | [20261203103004_ed_autorizacao.sql](../../../worktrees/estacao-delivery-fase1-banco/supabase/migrations/20261203103004_ed_autorizacao.sql) | RBAC da CA, trilha append-only existente, revisão/preview e retirada auditada com endereço validado pela CA. |
| ED-M05 | [20261203103005_ed_agenda.sql](../../../worktrees/estacao-delivery-fase1-banco/supabase/migrations/20261203103005_ed_agenda.sql) | Agenda semanal com CAS, fuso IANA, turnos, exceções e comandos CA/CG com vigência UTC. |
| ED-M06 | [20261203103006_ed_admissao.sql](../../../worktrees/estacao-delivery-fase1-banco/supabase/migrations/20261203103006_ed_admissao.sql) | Guarda de admissão no INSERT comum do CO, com suspensão, agenda, isolamento e preservação das retentativas da RPC. |
| ED-M07 | [20261203103007_ed_projecao.sql](../../../worktrees/estacao-delivery-fase1-banco/supabase/migrations/20261203103007_ed_projecao.sql) | Projeção mínima de leitura por cidade, estado público e revisão transacional. |
| ED-M08 | [20261203103008_ed_metricas.sql](../../../worktrees/estacao-delivery-fase1-banco/supabase/migrations/20261203103008_ed_metricas.sql) | Métricas por dia/cidade/loja/origem e evento privado vinculado ao pedido. |
| ED-M09 | [20261203103009_ed_rollout.sql](../../../worktrees/estacao-delivery-fase1-banco/supabase/migrations/20261203103009_ed_rollout.sql) | Sete flags por loja ou cidade. A configuração explícita da loja tem precedência. Ausência equivale a falso. |

O bloco deve ser aplicado na ordem ED-M01…ED-M09. As versões são posteriores às encontradas em `main` e nas branches locais/remotas disponíveis no checkout. O ensaio usa as migrations-base do checkout e as nove da ED. A eventual aplicação em um ambiente hospedado depende de conferir o ledger e as branches que vierem a ser integradas, e de medir o lock do índice composto de pedidos. O ledger de produção ficou fora da investigação desta fase. O contador agregado usa `UNIQUE NULLS NOT DISTINCT`, disponível em PostgreSQL 15 ou posterior.

A projeção de diretório inclui apenas `alias`, `cidade`, `uf`, `revisao`, `caminho`, `nome`, `segmento`, `logo`, `foto`, `estado` e `compartilhar`. O compartilhamento é elegível somente em estado aberto. Produtos e preços seguem no catálogo do CO. A projeção filtra licença e publicação ao ler.

## Atribuição de origem

A origem fica em `ed_privado.origens_pedido`. Há um evento por pedido com FK composta para o par pedido/empresa. Uma primeira gravação define `origem_descoberta` como `vitrine` ou `direto`. A origem vitrine exige que a cidade e a loja da projeção correspondam ao contexto fornecido pelo serviço. Replay da mesma atribuição é idempotente. Uma tentativa com contexto divergente falha. Uma linha ausente representa origem desconhecida, inclusive para pedidos anteriores à ED.

Uma coluna pública no pedido teria menor custo de leitura, mas mudaria o formato usado por consultas genéricas e criaria risco de atribuição em caminhos que não têm contexto da ED. O evento lateral mantém esse formato e exige apenas um índice composto no pedido para impor o vínculo. O serviço futuro precisa validar a transição do diretório para o CO e vincular a atribuição à criação admitida, com transação ou recuperação idempotente. O fragmento de navegação sozinho não é prova de origem.

As métricas armazenam dia UTC, cidade, loja quando aplicável, evento, origem quando aplicável e contador. Visitas são agregadas por cidade. A dimensão de chegada ao CO distingue navegação pela vitrine de link direto. O coletor futuro decide a origem antes de chamar a RPC da base. O modelo dispensa logs brutos, coordenadas, e-mails, telefone, URL completa e identificação individual nas métricas.

## Contratos para as próximas fases

O módulo ED ficará em `estacao-delivery/`, com `interface/` para DOM e renderização, `regras/` para cálculo puro e `dados/` para Supabase e APIs. A dependência do CO é por contratos estáveis, sem imports internos de `cardapio/`. Aplicam-se limites de 80 linhas por entry, 200 por módulo cliente, 300 para dados, 150 por biblioteca de servidor, 100 por Function HTTP, 200 por HTML e 500 por CSS. As migrations têm uma responsabilidade por arquivo.

| Contrato | Fronteira |
| --- | --- |
| `ver_cardapio` | O CO mantém seu slug interno e entrega o catálogo e os preços. A ED encaminha ao endereço canônico usando a projeção mínima. [Consumidor](../../../../cardapio/dados/pedidos.mjs#L3) |
| `enviar_pedido` | O CO admite o pedido, comprova empresa e payload no replay e continua responsável pelas variantes de mesa, entrega e pagamento. [Consumidor](../../../../cardapio/dados/pedidos.mjs#L7) |
| `acompanhar_pedido` | A autorização e o acompanhamento permanecem do pedido e da loja. Consultas e operações posteriores ao INSERT mantêm os contratos atuais. [Consumidor](../../../../cardapio/dados/pedidos.mjs#L4) |
| Licenciamento | A ED usa a situação efetiva da plataforma e respeita a guarda de admissão existente. Os fluxos financeiros e de licença continuam nos seus contratos. |
| REMO | Frete e despacho continuam a cargo dos fluxos existentes do CO. O integrador trabalha com a API da CLR e a referência do pedido. [Despacho](../../../../lib/despacho-remo.mjs#L94) |
| Mercado Pago | A reserva existente usa `servico_mp_reserva_pedido`; o banco só controla a admissão local. [Consumidor da reserva](../../../../lib/reserva-pedido-mp.mjs#L12) |

## Verificação

As nove migrations foram aplicadas no PostgreSQL 17.12 descartável em `127.0.0.1`. A suíte comprovou RLS e grants, isolamento entre duas empresas, duplicidade/reserva de alias e rota, dois turnos por dia, passagem pela meia-noite, exceção de data, precedência CA/CG, retirada condicionada a endereço validado, origem por pedido, saída da projeção e paridade de catálogo/acompanhamento com as flags desligadas. Duas conexões distintas disputaram a mesma revisão de publicação. A primeira publicou e a outra recebeu conflito de CAS. PGlite também passou na aplicação das nove migrations e nos testes SQL de uma conexão.

Para repetir o ensaio, execute `tests/estacao-delivery-fase1.ps1` a partir da worktree com o PostgreSQL 17.12 local usado nas homologações do repositório. O script cria e encerra uma instância local descartável, usa apenas identidades fictícias e registra a aplicação por nome e SHA-256. [Testes](TESTES.txt) · [Ledger do ensaio](LEDGER-LOCAL.txt) · [Diff](DIFF.patch) · [Estado Git e contagens](ESTADO-GIT.txt).

Nenhum arquivo em `api/` foi adicionado ou alterado. São 12 arquivos de entrada rastreados antes e depois, com incremento zero de Functions por fonte. Não houve build/deploy nesta fase.

## Pendências para a Fase 2 e fases seguintes

- Ligar operações CA/CG de cadastro, mudança de vínculo, revisão e suspensão aos contratos SQL autorizados. Completar a exposição administrativa auditada das operações ainda privadas, inclusive exceções e comandos de agenda. O cadastro valida faixa e prefixo UF no banco e depende da seleção do município em fonte IBGE para verificar a correspondência exata de nome e código.
- Provisionar mídia privada no Storage e validar os bytes antes de registrar objeto. A base restringe metadados, chaves e relação entre loja e revisão. Entrega de arquivo e headers de preview serão verificados na integração HTTP.
- Ligar a capacidade de retirada ao checkout com modalidade explícita, validar a admissão no servidor e testar QR de mesa. O esquema atual recebe a modalidade de entrega depois do INSERT em alguns caminhos, portanto a presente guarda de agenda não tenta inferir retirada pela ausência de mesa. O endereço persistido é privado e corresponde à validação da CA.
- Ligar captura de origem, diretório, paginação/busca, canonical e métricas à topologia aprovada. Fixar a política de classificação de entradas diretas, monitorar abuso no coletor e testar atribuição na mesma jornada de pedido. A disponibilidade depende também do relógio e da licença, por isso a futura HTTP pública deve revalidar a leitura e evitar cache que reexponha uma suspensão.
- Antes de habilitar `ed_agenda` para uso real, exercitar a matriz de conclusão da spec com papéis e consumidores de KDS, PSP e REMO, inclusive a lacuna já registrada de acesso operacional sob suspensão total. A Fase 1 comprova o guard de novas admissões e os caminhos de replay e acompanhamento no SQL. A emissão tardia de cobrança para pedido já admitido permanece decisão pendente da spec.
