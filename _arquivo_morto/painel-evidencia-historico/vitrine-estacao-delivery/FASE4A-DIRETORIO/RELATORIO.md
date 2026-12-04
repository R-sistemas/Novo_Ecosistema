# Estação Delivery · Fase 4A · Diretório público por cidade

A Fase 3 foi registrada no commit local `10b2bcfd2a82c58724c19c189308d1a5bc015cf1`, com o código e oito artefatos de evidência. A Fase 4A parte desse commit na worktree `codex/estacao-delivery-fase4a-diretorio`. As branches principais ficaram alinhadas às suas referências locais de `origin/main`.

## Rotas e estados

| Solicitação | Resposta |
| --- | --- |
| Raiz ED · `GET/HEAD /` | Seletor SSR com cidades habilitadas, rollout `ed_publica` ativo por cidade e ao menos uma loja publicável. Guarda somente o alias escolhido na origem raiz do navegador. `/#trocar` sempre abre o seletor. |
| Raiz ED · `GET/HEAD /{alias}/` e host da cidade · `GET/HEAD /` | Diretório SSR do alias correspondente. O HTML inicial tem título, descrição, canonical provisório da cidade e cards da primeira página. |
| Diretório com `q` ou `cursor` | Busca por substring do nome normalizado, até 100 caracteres, paginação de até 24 cards e `noindex, nofollow`. Sem correspondência, mostra “Nenhum estabelecimento encontrado” com ações de limpar e trocar cidade. |
| Cidade inexistente, vazia, arquivada ou com flag desligada | HTTP 404 genérico. Lojas despublicadas ou suspensas somem do diretório e da busca. Fechamento e pausa aparecem como “Fechada”. |
| `GET/HEAD /api/foto-cardapio` com dispatch `ed_publica=1` e rota interna de mídia | WebP servido na mesma origem. O gateway revalida alias, caminho e chave da foto ou logo da revisão aprovada, com o bucket privado. |
| URLs de loja | “Ver cardápio” aponta para o slug legado em `/cardapio.html?loja=…`. A rota de loja no host ED fica para a Fase 4B. |

O roteamento da raiz ED antecede o arquivo estático da raiz. Arquivos, APIs e caminhos reservados seguem com precedência nas demais rotas. As 16 regras de reescrita legadas e os dois conjuntos de cabeçalhos foram convertidos para o formato `routes`, preservando destinos, correspondência estrita e regra de filesystem. O slot histórico mantém os ramos de fotos e manifestos do Cardápio Online e a mídia autenticada da CG. [Configuração oficial do Vercel](https://vercel.com/docs/project-configuration/vercel-json#routes) · [Conversão oficial de rewrites e headers](https://github.com/vercel/vercel/blob/main/packages/routing-utils/src/superstatic.ts).

## Segurança e implantação isolada

- A origem vem de `Host`. `X-Forwarded-Host` divergente causa 404 e jamais seleciona cidade. Paths com barra codificada, dupla codificação, barra invertida, segmento vazio ou segmentos de ponto são descartados. As rotas públicas também rejeitam parâmetros fora da lista permitida. A URL técnica do slot responde com `noindex` quando serve HTML.
- O gateway usa RPCs dedicadas de servidor e a projeção ED-M07. Cidades precisam de rollout próprio ligado. A precedência de flags por empresa do ED-M09 continua sendo respeitada. O HTML contém nome, segmento, bairro, disponibilidade, imagem aprovada e o link legado. UUIDs, dados de cadastro, endereços, rascunhos, pedidos e pagamentos ficam fora da resposta.
- HTML e mídia autorizada usam `no-store`. A CSP aceita apenas scripts, estilos e imagens da própria origem. Geolocalização é permitida só no seletor, após ação explícita. A sugestão pede confirmação, usa pontos sintéticos nesta homologação e mantém as coordenadas do visitante em memória.
- A quota do banco é atômica, com janela de um minuto por origem e classe. Diretório e seletor compartilham 60 requisições por minuto. Mídias têm 240 por minuto. Excesso devolve HTTP 429 e `Retry-After: 60`. No Vercel, a identidade de rede vem do cabeçalho de plataforma `x-vercel-forwarded-for`. Em loopback vem do socket. A chave de quota é um HMAC com rotação diária. IP bruto fica fora do modelo. A regra WAF do plano pode atuar antes da Function em uma janela autorizada. [Cabeçalhos do Vercel](https://vercel.com/docs/headers/request-headers) · [Limitação de taxa do Vercel](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting).

### Configuração de homologação

| Variável | Contrato |
| --- | --- |
| `ED_PUBLICA_HOST` | Domínio-base exato. O ensaio usa `estacao-teste.invalid`; seus subdomínios são resolvidos pela fixture no loopback. O matcher Vercel declara esse namespace fictício e o domínio da ED. O domínio previsto, quando omitida, é `estacaodelivery.com.br`. |
| `ED_PUBLICA_SUPABASE_URL` e `ED_PUBLICA_SUPABASE_SERVICE_ROLE_KEY` | Origem HTTPS e credencial de servidor exclusiva da ED. O gateway rejeita a mesma chave usada pelo legado. A credencial de serviço do Storage continua privilegiada e fica no servidor. O transporte da homologação usa valores fictícios. |
| `ED_PUBLICA_RATE_SECRET` | Chave exclusiva de pelo menos 32 caracteres para o HMAC. |
| `ED_PUBLICA_CO_URL` | Endereço absoluto HTTPS terminado em `/cardapio.html`, sem query ou fragmento. |
| `ED_PUBLICA_CIDADES_GEO` | JSON opcional com alias e ponto `latitude`/`longitude` de referência. O seletor oferece geolocalização apenas quando há referências válidas nas cidades publicáveis. |

## Migrations complementares

| Versão | Responsabilidade |
| --- | --- |
| `20261204101501_ed_diretorio_publico.sql` | Seletor, projeção da cidade, busca por nome e cursor vinculado a cidade, filtro e revisão de publicação. A ordenação usa a collation `pt-BR` quando o PostgreSQL oferece ICU. O banco descartável usa fallback `C` sobre o nome normalizado. |
| `20261204101502_ed_midia_publica.sql` | Autorização da leitura do WebP de uma ficha aprovada, vinculada ao alias, à rota da loja e à chave da revisão atual. |
| `20261204101503_ed_quota_publica.sql` | Contador atômico por origem, minuto e tipo de solicitação, com limpeza limitada de registros antigos. |

Migrations aditivas sobre a Fase 3. Elas não ligam `ed_publica`. O ledger esperado termina nas versões da tabela após a aplicação em sequência. A prova desta entrega usa banco descartável e Storage simulado.

## Homologação e evidências

- Banco descartável e gateway passaram com 26 lojas na cidade, divididas em páginas de 24 e 2. A busca `CAFE` encontra “Café do Bosque” e mantém o isolamento mesmo com café de nome parecido na outra cidade. A suíte rejeita cursores de outro filtro, cidade ou revisão.
- A suíte verificou flag desligada, cidade vazia, loja pausada apresentada como “Fechada”, suspensão e despublicação. A mídia aprovada passa no próprio host e é revogada após despublicação. UUID, endereço, telefone e credencial ficaram fora do HTML. A etapa também conferiu grants, rejeição de credencial legada, host e rota inválidos, marcador duplicado, parâmetro de cidade, `HEAD`, `noindex` e HTTP 429.
- O Chrome real percorreu a seleção e o diretório em duas larguras. Confirmou que a sugestão de geolocalização pede confirmação, a preferência é retomada na raiz e a busca sem resultado oferece limpeza. [Seletor 360 px](SELETOR-360.png) · [Seletor 1.280 px](SELETOR-1280.png) · [Diretório 360 px](DIRETORIO-360.png) · [Diretório 1.280 px](DIRETORIO-1280.png).
- A Function original serviu foto e os dois manifestos legados. Passaram também os 17 fluxos simulados do Cardápio Online e os 14 do checkout. [Teste integrado](TESTE-DIRETORIO.txt) · [Cardápio Online](REGRESSAO-CO.txt) · [Checkout](REGRESSAO-CHECKOUT.txt).

A validação local percorreu a Function real, o roteamento simulado e as migrations. A contagem de entradas ficou em **12 no Novo_Ecosistema e 8 na Central**. A contagem de linhas, os consumidores, o diff completo e o estado das worktrees estão no [pacote técnico](EVIDENCIA-TECNICA.txt) e no [diff da Fase 4A](DIFF.patch).

## Continuação na Fase 4B

A Fase 4B recebe a ficha/CO canônico por cidade e setor, o tratamento das URLs diretas indisponíveis e a continuidade dos links de pedido e mesa. SEO completo, métricas e PWA seguem nas subfases previstas. Para a janela hospedada, falta conferir o artefato de Functions, os cabeçalhos reais do ingress e as geometrias municipais antes de depender da sugestão de cidade por GPS. O trabalho desta rodada ficou local, sem merge, push, deploy ou associação de DNS.
