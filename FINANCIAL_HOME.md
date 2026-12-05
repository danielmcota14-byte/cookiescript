# Painel financeiro da tela inicial

O painel da página inicial consulta a carteira vinculada ao usuário autenticado no OctoCookie usando a rota protegida `/token/me` do servidor. O navegador envia o token Firebase da sessão; não solicita `window.ethereum`, não abre MetaMask e não faz redirecionamento.

O endereço e o saldo exibidos são os da carteira que já está vinculada ao UID do usuário no servidor. O saldo consultado é o saldo do token configurado no contrato do projeto, e não o saldo agregado de todas as moedas da blockchain.

**Limitação atual:** a associação inicial de um endereço de carteira ainda é feita pelo fluxo existente `/token/wallet/nonce` + `/token/wallet/link`, que exige assinatura de uma carteira externa. Esta alteração remove a dependência da MetaMask para consultar e exibir o saldo na página inicial, mas não cria automaticamente uma nova carteira custodial OctoCookie. Para criar carteiras nativas automaticamente, é necessário implementar uma solução de custódia/embedded wallet no backend, com gestão segura de chaves.
