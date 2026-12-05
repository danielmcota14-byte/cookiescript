# OCTOCOOKIE — Camada de segurança básica

Esta versão adiciona uma camada de defesa no servidor:

- Limite de requisições nas rotas `/api/`: 90 leituras/minuto e 18 operações de escrita/minuto por IP.
- Bloqueio de operações de escrita quando o cabeçalho `Origin` aponta para outro domínio.
- Rejeição de payloads declarados acima de 256 KB.
- Cabeçalhos HTTP de proteção (`nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Resource-Policy` e `X-Frame-Options`).
- Respostas da API sem cache.
- As regras Firestore existentes continuam negando por padrão acessos não explicitamente autorizados.

## Importante antes de colocar dinheiro real

Isto reduz abuso automatizado e alguns ataques comuns, mas não é uma garantia contra invasões. O limitador usa memória local do processo; em produção com múltiplas instâncias, use rate limit distribuído (Redis) e WAF/CDN. Configure HTTPS, MFA para contas administrativas, monitoramento e backups.

A camada não substitui auditoria independente de contratos inteligentes, revisão de permissões da carteira, proteção contra phishing, nem controles de emissão/saque. Nunca guarde seed phrase ou chave privada no servidor ou no navegador. Não habilite fundos reais até revisar e testar os fluxos de transação.

O cabeçalho `X-Frame-Options: SAMEORIGIN` permite o iframe interno usado pelo Cryptex e bloqueia incorporação por outros sites.
