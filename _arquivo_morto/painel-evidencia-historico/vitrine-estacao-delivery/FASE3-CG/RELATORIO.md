# Estação Delivery — Fase 3 · Gestão Comercial do lojista

**Data** 03/12/2026  
**Branch da Fase 3** `codex/estacao-delivery-fase3-cg`  
**Base e entrega da Fase 2** `a4d966b76eee051a84257125f1c3d5e91a4775d2` · Integra a Estação Delivery à Central Administrativa  
**Ambiente** PostgreSQL descartável local (PGlite), Chrome e integrações simuladas com dados fictícios.

## Operações entregues

| Área | Comportamento |
| --- | --- |
| Gestão Comercial · Preferências | A seção Estação Delivery aparece para o gestor da empresa com `ed_cg` ou `ed_agenda`. A ficha e a agenda são liberadas separadamente. |
| Ficha | Nome, foto e logo privados, segmento de catálogo controlado, bairro ou setor, descrição, endereço comercial estruturado privado, telefone comercial em E.164 e autorização de exibição. A disponibilidade das modalidades vem das capacidades já configuradas. A solicitação de WhatsApp para suporte pós-pedido passa pela revisão da CA. |
| Rascunho e moderação | O envio congela a revisão. O CAS protege a edição em duas sessões. A publicação aponta para a última revisão aprovada, inclusive enquanto há rascunho ou envio novo. A CG exibe a situação da revisão de trabalho, a situação da publicação, a suspensão e o motivo da reprovação. |
| Prévia da CA | Imagens e campos para moderação são lidos na prévia existente, com sessão e capacidade CA, vínculo da revisão, token válido, expiração e resposta `no-store`. O token deixa de abrir a prévia quando a revisão é decidida ou substituída. |
| Mídia | A função existente `foto-cardapio` recebe fotos da CG por um parâmetro próprio. O servidor aceita JPEG, PNG e WebP com até 2 MiB e 12 milhões de pixels. Após decodificação, recodifica em WebP de até 1.280 px e 400 KiB, sem EXIF. [Documentação do Sharp](https://sharp.pixelplumbing.com/api-output/). O Storage mantém objetos privados por empresa. O gestor só acessa a mídia da própria empresa. Na CA, a mídia fica vinculada à prévia da revisão. |
| Agenda | Dias e até dois turnos por dia, virada de meia-noite, fuso IANA, mensagem de fechamento, exceções e feriados. O gestor escreve diretamente com CAS e escolhe AUTO, ABERTO ou FECHADO, com vigência. A intervenção da CA usa a mesma regra de precedência. A admissão continua verificada no banco, inclusive com agenda ausente. |
| Retirada no local | A CG mostra a capacidade em leitura. A CA habilita a retirada individualmente após validar o endereço. O checkout usa entrega quando disponível e oferece retirada quando habilitada. A loja pode oferecer somente retirada quando a entrega estiver indisponível. O endereço é buscado ao escolher retirada e preservado no pedido confirmado. O CO reaproveita o seletor existente. |
| Pedidos | Pedidos remotos com `ed_cg` exigem registro de entrega ou de retirada na mesma transação de criação. O QR de mesa usa o contrato de pedido já existente. O pedido de retirada nesta fase usa pagamento no estabelecimento. |

## Migrations complementares

| Migration | Responsabilidade |
| --- | --- |
| `20261203110001_ed_cg_fichas.sql` | Whitelist, permissões da CG, estados da revisão, gravação, auditoria e campos na prévia CA. |
| `20261203110002_ed_cg_agenda.sql` | Escrita de agenda e exceções com CAS, comandos com vigência e leitura autorizada. |
| `20261203110003_ed_cg_midias.sql` | Bucket privado, ACL, limite de registros e registro dos objetos verificados. |
| `20261203110004_ed_retirada_checkout.sql` | Opções do checkout, leitura do endereço vinculada ao fluxo, confirmação, snapshot e guarda de modalidade. |

Todas as migrations anteriores foram preservadas. As novas migrations não habilitam flags. A implantação no Supabase exigirá o schema Storage do projeto. [Documentação de buckets do Supabase](https://supabase.com/docs/guides/storage/buckets/fundamentals).

## Homologação

| Cenário | Evidência local |
| --- | --- |
| Flags desligadas | Sem seção ED nas Preferências. Mesmo JSON público do CO e pedido legado aceito no banco. |
| Ficha e revisão | Rascunho, conflito em revisão desatualizada, reenvio idempotente, prévia autenticada com foto, revogação após aprovação, nova revisão e reprovação sem substituir a publicada. |
| Isolamento e mídia | Empresa errada recebe HTTP 403. SVG e binário incompatível recebem HTTP 400. JPEG com EXIF vira WebP sem EXIF. Upload PNG foi exercitado na interface. |
| Agenda | Dois turnos, passagem da meia-noite, exceção de feriado, conflito por revisão, fechamento imediato e bloqueio no piloto sem agenda. |
| Retirada e mesa | Retirada bloqueada sem habilitação e sem endereço validado. O endereço fica fora do JSON do cardápio. O Chrome só faz a primeira leitura depois de escolher retirada. Confirmação, recarga e replay mantêm o vínculo. Desabilitar retirada bloqueia novas admissões desse tipo e mantém o endereço do pedido confirmado. O pedido pelo QR de mesa foi aceito com a agenda aberta. |
| Chrome | Interface real da Gestão Comercial em [360 px](CG-360.png) e [1.280 px](CG-1280.png), com inspeção de largura. [Acompanhamento da retirada em 360 px](RETIRADA-360.png). |
| Regressões | Suíte da CA aprovada em banco local. 17 cenários do cardápio e 14 do checkout aprovados com provedores simulados. [Registro das regressões](REGRESSOES.txt). |

## Diff e contagem

O pacote reúne o [diff completo](DIFF.patch), as [contagens de todos os arquivos e consumidores](EVIDENCIA-TECNICA.txt) e a saída da suíte da [Gestão Comercial](TESTE-CG.txt). O diff foi conferido com `git diff --check` e `git apply --check` contra a Fase 2.

| Projeto | Arquivos de entrada de Functions antes | Depois |
| --- | ---: | ---: |
| Novo_Ecosistema | 12 | 12 |
| Central Administrativa | 8 | 8 |

A maior Function HTTP alterada tem 82 linhas e o maior módulo de interface alterado fica abaixo de 200 linhas. As contagens são da árvore local. O artefato Vercel e a variante nativa de Linux do Sharp serão verificados na janela de homologação hospedada.

## Decisões de implementação e Fase 4

- O catálogo inicial usa oito segmentos controlados no banco. Os horários semanais usam o fuso da loja. Os campos de vigência manual recebem UTC explicitamente.
- As imagens dos rascunhos permanecem privadas. A Fase 4 precisa definir a projeção pública e a entrega de imagem autorizada da revisão aprovada, cache, revogação de mídia publicada e remoção de objetos órfãos do Storage.
- Entregar diretório por cidade, roteamento canônico da ED/CO, busca, SEO, PWA e instrumentação pública. O endereço comercial permanece privado, e o endereço de retirada fica restrito ao checkout e ao pedido correspondente.
- A publicação futura de suporte por WhatsApp precisa usar a revisão aprovada e a confirmação do pedido. As telas públicas da ED fazem parte da Fase 4.
- A comprovação desta fase é local. O Storage foi simulado na camada HTTP, com recodificação real no Node. O piloto hospedado requer autorização separada.

A Fase 2 tem commit local. A Fase 3 segue na worktree de auditoria. O pacote registra as duas branches principais alinhadas às respectivas referências locais de `origin/main`, sem consulta remota. Durante a execução, Git, banco e Chrome trabalharam em ambiente local com dados fictícios.
