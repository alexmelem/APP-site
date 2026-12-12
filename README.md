# Aposentei! — Site Oficial (`Aposenteiappsite`)

Layout completo preservado da versão `v38` com vídeo nativo (`public/assets/video-aposentei.mp4`), todas as páginas de perfis (`consumidor`, `advogado`, `contabil`, `empresa`), fluxos de planos, assinatura, pagamentos, entrar e app, além de integração configurada com `https://api.aposenteiapp.com.br/api`.

## Entrypoints e Execução

- Entrypoint principal: `server/index.js` (`npm start` -> `node server/index.js`)
- Alias na raiz: `server.js` (para compatibilidade com painéis que apontam para `server.js`)
- Healthcheck: `GET /health`
- Runtime config: `GET /api/config/runtime`

## Variáveis de Ambiente (configurar no painel da hospedagem / VPS)

Copie `.env.example` para `.env` localmente ou preencha no painel do servidor sem expor chaves no repositório:

- `PORT=3000`
- `API_BASE_URL=https://api.aposenteiapp.com.br/api`
- `ASAAS_ENV=production`
- `ASAAS_API_KEY=`
- `EVOLUTION_API_URL=https://whats.aposentei.com.br`
- `EVOLUTION_API_KEY=`
- `EVOLUTION_INSTANCE=aposentei`
- `VIDEO_DRIVE_EMBED_URL=https://drive.google.com/file/d/1QxGrzV57kgYHzI3r2-HjLg2XjTSR0fSK/preview`
