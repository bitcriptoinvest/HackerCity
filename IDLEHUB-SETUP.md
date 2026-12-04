# IdleHub — CyberCity Devnet

Recompensa: 100 HC (100000000 unidades SPL), creditada integralmente no cofre interno `personal` do jogador. Identidade: endereço público completo da carteira, que é a chave de cadastro on-chain. Apelidos aleatórios do chat não são IDs estáveis. Menu Missões: IdleHub acima da Operação Gênesis.

Webhook público: POST https://play.cyber-city.fun/idlehub (rewrite para /api/idlehub). Configure HTTPS sem redirect, sem CAPTCHA/autenticação de navegador. HMAC e desafios conforme guia IdleHub. O teste nunca paga. Evento pago é um registro imutável on-chain de 1 byte, de endereço derivado por CreateWithSeed do SHA256 do evento e da carteira pagadora fixa; AllocateWithSeed + transferência SPL na MESMA transação. Não há SQL para saldo; Solana é o banco do jogo. Uma tentativa concorrente falha atomicamente ao alocar um recibo já existente; só recibo finalizado dá 409. Um envio ainda não finalizado responde 503 e IdleHub tenta novamente; isso mantém a resposta abaixo do prazo de 5 s na medida em que o RPC responde, sem confirmar pagamento inexistente. O erro temporário não é um pagamento duplicado. Um endereço pré-financiado por terceiros continua utilizável se vazio e do System Program. Não apagar recibos nem trocar carteira pagadora: isso mudaria o namespace de idempotência.

## Ativação manual, Vercel > Settings > Environment Variables (Production)
- IDLEHUB_CHAVE: chave ih_... real, Sensitive, obtida no painel IdleHub. Nunca NEXT_PUBLIC_, nunca no chat/git.
- IDLEHUB_JOGO: slug exato do jogo no painel (não presumir cybercity sem verificar).
- IDLEHUB_REWARD_SIGNER_JSON: array JSON de 64 bytes de uma NOVA carteira dedicada exclusivamente às recompensas Devnet, Sensitive. Nunca use chave da carteira admin. Gere localmente com solana-keygen ou ferramenta confiável; não envie ao ChatGPT.
- IDLEHUB_REWARD_PUBLIC_KEY: endereço público correspondente, fixo. Abastecer a carteira com SOL Devnet para taxas e rent dos recibos e HC do mint oficial no ATA desta carteira. Cada voto custa 100 HC mais taxa e rent de um recibo (aprox. 0,001 SOL, verificar on-chain). Não há mint nem uso da reserva de mineração. Monitorar saldo; se insuficiente, webhook retorna 503.
- IDLEHUB_REWARD_ENABLED: true somente após a configuração, abastecimento e validação. Rede fixada Devnet. Após mudança env, redeploy. Para validação do desafio/teste só são necessários IDLEHUB_CHAVE e URL; para votos reais todas as variáveis e fundos.

## Teste
1. Configure a chave e slug, redeploy. No painel IdleHub, cadastrar URL e clicar Enviar teste: desafio HMAC e teste 200, nenhum HC pago. 401 indica chave/assinatura; 500 configuração de chave; 503 transitório ou pagamento desativado.
2. Ativar carteira pagadora e fundo de teste. Em Missões, criar cofre HC se necessário e votar com nick preenchido automaticamente. Conferir +100 HC no saldo interno após confirmação finalizada. Reenvio do mesmo evento deve dar 409 e manter saldo. Se RPC demorar, deixar IdleHub repetir sem criar novo evento. Não publicar na Mainnet antes de testar transferência real e idempotência concorrente.
3. Opcional countdown de próxima recompensa omitido; o IdleHub aplica regra 24h. A seção informa a regra, sem simular status de voto.
