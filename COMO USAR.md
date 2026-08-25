# GL Barbearia — manual do aplicativo

Aplicativo de agendamento feito sob medida para a **GL Barbearia**.
São duas telas: a do **cliente** (marca o horário) e a do **dono** (comanda tudo).

---

## 1. Ligar o aplicativo

Dê dois cliques em **`Iniciar GL Barbearia.bat`**.

Vai abrir uma janela preta — **deixe ela aberta**, é o motor do app. Ela mostra os endereços:

| Tela | Endereço |
|---|---|
| Cliente | `http://localhost:3000` |
| Painel do dono | `http://localhost:3000/admin.html` |

**Senha inicial do painel: `gl@2026`** — troque em *Ajustes → Trocar a senha*.

Para desligar, feche a janela preta.

---

## 2. Como o cliente usa

1. Abre o app e vê **todos os serviços separados**, cada um com preço e duração.
2. **Marca as caixinhas** do que quer fazer (ex.: Corte + Barba + Pigmentação).
3. A barra de baixo **soma tudo sozinha**: `3 serviços · 1h10 — R$ 65,00`.
4. Escolhe o dia, escolhe o horário livre e confirma com nome e WhatsApp.
5. Recebe um **código de 6 letras** (ex.: `R4EFHY`) para consultar ou desmarcar.

O app calcula a duração total e **só oferece horários em que o serviço inteiro cabe** —
um combo de 1h30 não aparece às 11:30, porque invadiria o almoço.

---

## 3. Como o dono usa (painel)

### 💈 Hoje
A fila do dia, em ordem. Cada cliente tem os botões:

- **▶ Iniciar** — põe o cliente na cadeira **e avisa o próximo da fila**;
- **✓ Terminei** — encerra o atendimento;
- **🔔 Chamar** — manda um aviso na hora para aquele cliente;
- **WhatsApp** — abre a conversa com a mensagem já escrita;
- **Não veio** / **Cancelar**.

No topo: quantos estão na fila, quantos já foram atendidos, quanto entrou e quanto falta entrar.

### 📅 Agenda
Qualquer dia, passado ou futuro. Botão **+ Encaixar cliente** para quem chega sem marcar.

### ✂️ Serviços
Criar, renomear, **mudar preço**, mudar duração, esconder ou excluir serviço.
O que você mudar aqui aparece na hora para o cliente.

### 🕘 Horários
- Escolha o dia da semana e **toque num horário para tirá-lo**;
- **+ Adicionar horário** para criar um novo (ex.: `19:00`);
- **Copiar p/ outros dias** repete a mesma grade de segunda a sábado;
- **Dias fechados**: marque feriados e folgas — some do app do cliente.

### ⚙️ Ajustes
Nome da barbearia, nome do barbeiro, WhatsApp, Instagram, endereço, antecedência mínima,
até quantos dias dá para agendar, profissionais, faturamento do mês e troca de senha.

---

## 4. A notificação da fila

É a regra que você pediu, e funciona assim:

```
09:00 João      → o dono toca em "Iniciar"
09:30 Pedro     → 🔔 "Você é o próximo! Já pode vir para a GL Barbearia."
10:00 Lucas     → 🔔 "Falta 1 cliente para a sua vez."
```

Quando o João termina e o **Pedro** entra na cadeira, o **Lucas** vira o próximo e é avisado.
E assim por diante, sempre puxando a fila.

O cliente também vê na tela **quantas pessoas estão na frente dele**, mesmo sem notificação.
Você recebe um aviso a cada novo agendamento (toque no 🔔 do painel para ligar).

> **Importante:** notificação com o app fechado só funciona em endereço **https://** (com domínio).
> No `localhost` funciona para teste. Veja o passo 7.

---

## 5. Instalar no celular (vira aplicativo de verdade)

### Android (Chrome)
Abrir o endereço → menu **⋮** → **Instalar aplicativo** / **Adicionar à tela inicial**.

### iPhone (Safari)
Abrir o endereço → botão **Compartilhar** → **Adicionar à Tela de Início**.

> No iPhone, as notificações **só funcionam depois de adicionar à tela de início** (exigência da Apple).

O ícone da GL Barbearia aparece junto com os outros apps, abre em tela cheia, sem barra de navegador.

---

## 6. Os dois links para mandar (versão online)

O app está publicado na internet, de graça, no GitHub Pages. Qualquer pessoa abre
pelo celular, **sem instalar nada e sem fazer login** — e não depende do seu
computador estar ligado.

| Para quem | Link |
|---|---|
| **Cliente** (quem vai cortar o cabelo) | https://amorimalessandro04-oss.github.io/glbarbearia/ |
| **Dono** (painel do Gustavo) | https://amorimalessandro04-oss.github.io/glbarbearia/dono/ |

A senha do painel aparece na própria tela de entrada: `gl@2026`.

Os dois endereços dividem os mesmos dados dentro do aparelho: se a pessoa agendar
pelo link do cliente e depois abrir o link do dono **no mesmo celular**, o horário
está lá na fila. O aviso de "você é o próximo" aparece como um balão igual ao do
celular quando o dono toca em **▶ Iniciar**.

Cada pessoa que abre tem os próprios dados, guardados no aparelho dela. O rodapé
tem o botão **Reiniciar a demonstração** para voltar tudo ao começo.

**O que só o app com servidor faz:** notificação chegando com o app fechado e a
agenda de verdade compartilhada entre o celular do dono e o dos clientes. Na versão
online, cada aparelho tem a sua cópia.

Depois de mexer em qualquer coisa do app, atualize o site com:

```
node tools/gerar-site.js
git add -A && git commit -m "atualiza o site" && git push
```

O código também está no GitHub: https://github.com/amorimalessandro04-oss/glbarbearia
(os dados da barbearia e as chaves de notificação **não** vão para lá).

---

## 7. Colocar na internet de verdade (quando comprar o domínio)

Hoje o app roda só na sua casa/loja. Para o cliente usar de qualquer lugar você precisa de
**um domínio + uma hospedagem com https**.

**O domínio `glbarbearia.com.br` está livre** (conferido em 24/08/2026). Registre em
[registro.br](https://registro.br) — custa cerca de R$ 40 por ano.

Caminho recomendado, do mais simples ao mais barato:

1. **Railway ou Render** — sobe a pasta, eles dão https automático. Mais fácil, ~US$ 5/mês.
2. **VPS (Hostinger, Contabo)** — ~R$ 25/mês, mais controle. Instala Node, roda o app com `pm2`
   e põe o Caddy na frente (ele cuida do https sozinho).

Em qualquer um deles o app funciona igualzinho — é só apontar o domínio.

### Para testar no celular AGORA, sem domínio

Instale o Cloudflare Tunnel e rode, com o servidor ligado:

```
cloudflared tunnel --url http://localhost:3000
```

Ele devolve um endereço `https://...trycloudflare.com` que funciona no celular
**com notificação e instalação**, sem pagar nada.

---

## 8. A logo

A logo original da barbearia **já está aplicada** — no cabeçalho, na tela de entrada do
painel e no ícone que aparece na tela do celular. O arquivo original está guardado em
`data/logo-original.jpg`.

Para trocar por outra imagem depois:

1. Dê dois cliques em **`Trocar a logo.bat`**;
2. Arraste o arquivo da logo para a janela e aperte ENTER.

Ele acha sozinho onde o desenho começa e termina, corta a sobra de fundo, remove a
marca d'água do canto (se a imagem tiver) e gera todos os tamanhos.

---

## 9. Os dados

Fica tudo em **`data/banco.json`** — um arquivo só, fácil de copiar.
O app faz **backup automático** a cada 6 horas em `data/backups/` (guarda as 14 últimas).

Para levar o app para outro computador: copie a pasta inteira `D:\GLBarbearia`.

---

## 10. Perguntas rápidas

**O cliente pode marcar dois horários no mesmo dia?**
Não — o app barra pelo telefone. O dono pode encaixar manualmente se quiser.

**Dois clientes podem pegar o mesmo horário?**
Não. O servidor confere de novo na hora de salvar e avisa quem chegou depois.

**Mudei o preço e o cliente já tinha marcado. Muda o valor dele?**
Não. O agendamento guarda o preço do momento em que foi feito.

**Perdi a senha do painel.**
Abra `data/banco.json`, apague a linha `"senhaAdmin": "..."` e reinicie —
ela volta a ser `gl@2026`.
