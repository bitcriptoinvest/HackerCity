# Bloqueios para Mainnet
Esta versão permanece Devnet. Não recebe pagamentos reais.
- HC e USDI são créditos fictícios em localStorage, alteráveis pelo cliente.
- Cotação, recompensas, sorteios e mineração são simulados no navegador.
- Implementar autenticação por assinatura com nonce, backend e banco transacional, validação de transações e proteção contra replay.
- Definir mints oficiais, decimais, autoridade, tesouraria, política de custódia e RPC. Não incluir chaves privadas no frontend.
- Implementar e auditar contratos e regras econômicas, verificar legislação aplicável a caixas aleatórias e ativos negociáveis.
- Testar fluxos na Devnet, colisões, dispositivos, recuperação e monitoramento antes de liberar dinheiro real.
- O mapa HD é reamostrado do original; não contém novos detalhes nativos. Zoom máximo 1,65.

## 4.11 Premium
- Local simulation only: 1 SOL demo balance, integer lamports, 80/20 ledger. No real payment or swap.
- Before enabling payments: configure treasury and buyback public keys, token mint, backend order verification and replay protection, actual swap routing and slippage limits, audited inventory and ownership. Decide destination of purchased HC.
- Premium vehicles currently reuse pedestrian route and existing sprites; dedicated driving/parking and base interiors remain pending.

## 4.12 Devnet
- Wallet signs a two-transfer transaction with a Devnet blockhash; broadcast only to Devnet RPC. 80/20 test destinations are generated public keys whose private keys were discarded: funds cannot be recovered. No actual HC swap.
- Local inventory and pending transaction records remain untrusted; no backend. Prior simulated purchases retained. Browser wallet/RPC/CDN integration not live tested. Do not use Mainnet.

4.27: protótipo PDA de jogador, inventário premium e colheita contábil. Não compilado, não implantado, não integrado à interface.
