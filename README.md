# Radar de leilões

Site pessoal que acompanha carros e motos específicos **à venda no Brasil** (lojas e particulares) e nos leilões da **Freitas Leiloeiro**, **Copart** e **Sodré Santoro**. Visual escuro em azul Estoril II e preto, hospedado de graça no GitHub Pages.

- **Anúncios**: carros e motos da lista à venda, com foto, preço, km, câmbio, loja e cidade. Abas *Anunciados* e *Histórico* (anúncios que saíram do ar, com o último preço). Mostra quando o preço baixa.
- **Leilões**: lotes com foto, lance, data do leilão, condição (financeira, sinistro…) e final da placa. Abas *Ativos* e *Histórico*.
- **Filtros** Marca → Modelo → Versão, cada opção com a contagem. Em *Filtros avançados* ficam Estado/Leiloeiro e Tipo.
- **Ficha**: clique num card para abrir o detalhe com todas as fotos, a ficha (versão, ano, km, câmbio, carroceria, loja, cidade, primeira e última vez visto) e o histórico de preço.
- **Preço por modelo**: o cartão de cada modelo da lista mostra a faixa de preço (menor a maior) e a média dos anúncios.
- **Minha lista**: os modelos procurados, cada um com botões que abrem a busca pronta na Mobiauto, OLX, Mercado Livre, Freitas, Copart e Sodré.
- **Favoritos**: lotes marcados com a estrela (ficam no seu navegador).
- **Fixar lote**: cole um lote da Copart ou da Sodré para ele aparecer junto com os outros.

## Como os dados chegam

| Site | Como funciona |
|---|---|
| Mobiauto (anúncios) | Lida automaticamente de hora em hora. Para modelos com muitos anúncios, o coletor pergunta ano a ano dentro da faixa da lista. |
| OLX, Mercado Livre, Webmotors | Bloqueiam leitura automática. O site gera o link de busca pronto. |
| Freitas | Lida automaticamente de hora em hora pelo GitHub Actions (`scripts/coletar.mjs`). |
| Copart | O site bloqueia leitura automática. O radar gera o link de busca pronto; lotes interessantes você fixa à mão. |
| Sodré Santoro | Mesmo caso da Copart. |

O lote que casa com o modelo **e** com a faixa de ano aparece direto. O que casa só com o modelo (ex.: um Civic 2015 quando você procura o EJ1) fica como **“Fora do ano”**, visível ao ligar *Mostrar parecidos*.

## Colocar no ar (uma vez só)

1. No GitHub, abra o repositório → **Settings → Pages**.
2. Em **Build and deployment → Source**, escolha **GitHub Actions**.
3. Vá em **Actions → “Atualizar lotes e publicar” → Run workflow**.
4. Quando terminar, o link aparece em **Settings → Pages** (algo como `https://SEU-USUARIO.github.io/BidGate/`).

A partir daí o próprio GitHub atualiza os lotes e republica o site de hora em hora (o GitHub às vezes atrasa ou pula uma rodada). Agendamentos só rodam na branch padrão do repositório.

## Mudar a lista de veículos

Edite `config/watchlist.json` (dá para editar pelo próprio site do GitHub, no lápis ✏️). Cada veículo tem:

| Campo | Para quê |
|---|---|
| `nome`, `geracao`, `tipo` | Como aparece no site. `tipo` é `carro` ou `moto`. |
| `busca` | Termo usado nos botões da Copart, Sodré e Freitas. |
| `buscas` | Termos que o coletor pesquisa na Freitas. |
| `mobiauto` | Páginas de modelo na Mobiauto, no formato `carros/marca/modelo` (copie do endereço do site, ex.: `mobiauto.com.br/comprar/carros/brasil/chevrolet/opala` vira `carros/chevrolet/opala`). |
| `destaque`, `destaqueNome` | Opcional: põe um selo nos anúncios cuja descrição casa com a expressão (ex.: `SPLASH` → selo “Splash”). |
| `padrao` | Expressão regular aplicada à descrição do lote (maiúsculas, sem acento nem pontuação). Ex.: `CBR ?600` pega “CBR600” e “CBR 600”. |
| `anoMin`, `anoMax` | Faixa de ano-modelo. Fora dela o lote vira “Fora do ano”. |
| `sugestao` | Marca os extras que vieram de sugestão (Caravan, Gol GTi, XR3, BMW E36/E46, R1/R6). Apague o bloco inteiro se não quiser. |

Se um link da Copart ou da Sodré parar de funcionar, ajuste o modelo de URL em `leiloeiros` no mesmo arquivo (`{q}` = termo, `{slug}` = termo com `_` no lugar de espaço).

## Fixar lote em todos os aparelhos

O formulário do site salva só no navegador em que você está. Para um lote aparecer no celular e no computador, adicione-o em `data/manuais.json` seguindo o `_modelo` do arquivo.

## Rodar no seu computador

```bash
node scripts/coletar.mjs
```

```bash
python3 -m http.server 8000
```

Depois abra `http://localhost:8000`. Abrir o `index.html` direto (duplo clique) não carrega os dados.

## Estrutura

```
index.html               página
assets/                  estilo, script e ícone
config/watchlist.json    o que procurar e onde
data/anuncios.json       anúncios ativos (gerado)
data/anuncios-historico.json  anúncios que saíram (gerado)
data/lotes.json          lotes ativos (gerado)
data/historico.json      lotes que saíram (gerado)
data/manuais.json        lotes fixados à mão
scripts/coletar.mjs      coletor da Mobiauto e da Freitas
.github/workflows/       atualização automática + publicação
```
