# 4.33 — protótipo de reserva SPL
Novas instruções initialize_reserve e claim_tokens. Cofre PDA canônico, autoridade PDA config, pagamento atômico ao token account do jogador. Aceita somente SPL Token clássico com seis decimais e autoridades de emissão e congelamento revogadas. Confirmar compatibilidade do futuro mint antes de vincular; Token-2022 não suportado. A vinculação atual continua manual e permanente. Não usar Mainnet.

O saldo interno existente pode exceder a reserva: pagamento falha sem apagar saldo. Não há garantia de solvência global. Antes de produção, limitar emissão de créditos à reserva, separar créditos de teste de créditos reais, desativar concessão administrativa de equipamentos de teste, implementar caixas com aleatoriedade verificável, USDI, buyback, integração da interface e auditoria. Não migrar créditos locais ou Devnet para Mainnet.

## Testes obrigatórios (ainda não executados)
- anchor build; cargo test; anchor test após configurar ambiente e ID real do programa.
- Criar mint SPL de teste de seis decimais, emitir reserva e revogar autoridades; vincular com carteira oficial; inicializar reserva enquanto pausado.
- Financiar vault por transferência SPL; testar saque com saldo suficiente, insuficiente, mint errado, conta de destino de terceiro, carteira errada, pausa e repetição de saque.
- Validar recuperação em outro dispositivo e reconciliação de saldos.
- Não publicar programa com ID placeholder. Não compartilhar chaves privadas.

A interface 4.32 permanece inalterada; novas instruções ainda não estão conectadas ao painel. Rust/Anchor/Solana CLI indisponíveis neste ambiente, portanto código não compilado nem implantado.
