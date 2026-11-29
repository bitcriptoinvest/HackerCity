# 4.28 — integração experimental Devnet
O painel Carteira > Progresso Solana consulta a PDA oficial, registra conta e colhe créditos de teste. Compras premium passam pelo contrato; transferências antigas para endereços descartados foram bloqueadas. Sem configuração, nenhuma compra é enviada. O modo local permanece separado e não é importado. O painel não sincroniza ainda os personagens e inventário visual. Passe VIP bloqueado no cliente por falta de expiração no contrato.

## Implantação (operador)
1. Instalar Rust, Solana CLI e Anchor 0.31.1. Gerar chave do programa sob custódia do projeto; anchor keys sync. Compilar e executar cargo test e testes de integração em validador local.
2. Implantar somente na Devnet; inicializar com carteiras de teste controladas, registrar PDA oficial e despausar após verificação. Preencher program e config em chain-config.js. Nunca inserir chaves privadas.
3. Publicar na Vercel e testar registro, colheita, compra e recuperação em outro navegador, incluindo troca de carteira, falha RPC, saldo insuficiente e repetição de pedido.
4. Antes de Mainnet: implementar aquisição e equipagem autoritativas, validade VIP no contrato, reserva SPL, limites de emissão contábil, integração Pump.fun, executor de recompra com slippage, multisig e auditoria independente. Não converter saves locais em tokens reais.

Validação realizada: sintaxe JavaScript com node --check. Rust/Anchor/Solana CLI ausentes; contrato não compilado nem implantado; nenhuma transação executada. Teste de navegador e carteira pendente.
