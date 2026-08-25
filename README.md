# GL Barbearia — PWA de agendamento

App instalável (Android/iOS) com tela do cliente e painel do dono.
Manual de uso: **[COMO USAR.md](COMO%20USAR.md)**.

**No ar** (Cloudflare Pages + D1, agenda compartilhada entre todos os aparelhos):

- Cliente — https://glbarbearia.pages.dev/
- Painel do dono — https://glbarbearia.pages.dev/dono/

Publicar uma atualização: `node tools/publicar-nuvem.js`

**Rodando na própria máquina** (mesmo app, banco em arquivo):

```
node server/server.js     →  http://localhost:3000
```

## Estrutura

```
server/
  server.js      rotas da API + entrega do PWA
  db.js          banco em JSON com escrita atômica, datas e senhas (scrypt)
  agenda.js      grade de horários, disponibilidade e fila
  push.js        Web Push (VAPID gerado sozinho em data/vapid.json)
public/
  index.html     tela do cliente
  admin.html     painel do dono
  js/comum.js    api, formatação, notificações, service worker
  js/app.js      lógica do cliente
  js/admin.js    lógica do painel
  sw.js          cache offline + recebimento das notificações
functions/
  api/[[rota]].js   a API na nuvem: mesmas rotas de server/, banco em D1
  _lib/             regras da agenda e acesso ao banco
docs/
  index.html     leva os endereços antigos do GitHub Pages para o novo app
tools/
  criar-icones.js   gera os ícones em PNG puro (sem dependências)
  aplicar-logo.js   troca os ícones pela logo real (usa sharp)
  publicar-nuvem.js publica na Cloudflare (banco, tabelas e envio)
  teste.js          teste de ponta a ponta da API (aceita a URL do site no ar)
  telas.js          passeia pelo app num navegador e fotografa as telas
  teste-dois-aparelhos.js  confere que dois celulares diferentes se enxergam
data/
  banco.json     todos os dados (backup automático em data/backups/)
                 fora do repositório, junto com as chaves de notificação
```

## API

**Público**

| Método | Rota | Para quê |
|---|---|---|
| GET | `/api/config` | serviços ativos, profissionais, chave push |
| GET | `/api/horarios?data&duracao&profissionalId` | grade e horários livres |
| GET | `/api/datas?duracao` | próximas datas com vaga |
| POST | `/api/agendar` | cria o agendamento (revalida preço e vaga no servidor) |
| GET | `/api/meus?dispositivo\|telefone` | agendamentos + posição na fila |
| GET | `/api/agendamento/:codigo` | consulta pelo código |
| POST | `/api/cancelar` | cliente desmarca (confere o aparelho) |
| POST | `/api/push/inscrever` \| `/sair` \| `/teste` | notificações |

**Admin** — `Authorization: Bearer <token>` de `POST /api/admin/login`

`/resumo` · `/agenda` · `/agendamentos` (GET, POST) ·
`/agendamentos/:id/` `iniciar` `concluir` `cancelar` `faltou` `avisar` `mover` ·
`/servicos` (GET, POST, PUT, DELETE) · `/profissionais` (idem) ·
`/horarios` (grade semanal) · `/horarios/dia` (data específica) ·
`/bloqueios` · `/config` · `/senha` · `/relatorio`

## Decisões

- **Banco em JSON**: uma barbearia gera poucos registros; evita dependência nativa
  e o backup é copiar um arquivo. A escrita é atômica (`.tmp` + `rename`).
- **Preço e duração recalculados no servidor** a partir dos IDs — o cliente nunca
  manda o valor. O agendamento guarda o preço da época.
- **Disponibilidade validada duas vezes**: ao montar a tela e ao salvar (evita
  dois clientes pegando o mesmo horário).
- **Fila por horário**, não por ordem de chegada: `iniciar` marca o atual e notifica
  o próximo `agendado` do mesmo profissional naquele dia.
- **Sessão do admin em memória** com renovação a cada uso; reiniciar o servidor
  desloga (aceitável para um dono só).

## Testes

```
node tools/teste.js        # 20 verificações da API (servidor precisa estar ligado)
node tools/telas.js 390    # passeia pelo app e salva as telas em _telas/
```
