# Creator Control — Devnet

Novo layout Config (169 bytes). Implantar programa novo e inicializar PDA novo; não atualizar contas 4.29 em produção sem migração. Manter chain-config.js vazio até implantação verificada.

1. Autoridade de implantação inicializa configuração pausada.
2. Verificar independentemente a transação original de criação Pump.fun, programa oficial, mint e criador original (não confundir com autoridade atual do mint). Na Devnet usar mint de teste.
3. Invocar bind_creator(mint) via cliente Anchor com contas admin (autoridade inicial), creator (criador verificado), config (PDA existente). Ambos assinam; se forem a mesma carteira, uma assinatura basta. A vinculação é única e irreversível nesta versão.
4. Somente creator pode executar set_paused, set_destinations e grant_equipment. O admin inicial permanece como semente estável do PDA, não como autoridade operacional.
5. Configurar program e config oficiais no cliente. Consultar Admin Control com a carteira vinculada.

Limitações: bind_creator registra uma atestação da autoridade inicial; não verifica automaticamente Pump.fun nem a existência do mint. Sem painel de vinculação inicial, recuperação multisig, integração SPL ou migração. Não usar na Mainnet. Autoridade de upgrade do programa ainda precisa ser protegida. Testar assinatura incorreta, vinculação repetida, tentativa do admin antigo, PDA alternativo e recuperação antes de liberar.
