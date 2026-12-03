# Operação Gênesis — liquidez resgatável (Devnet)

Meta: US$ 10.000 de liquidez ativa, não arrecadação acumulada. Depósitos aumentam o progresso; resgates reduzem. A posição deve pertencer à carteira provedora, com resgate sem prazo de bloqueio. O saldo bruto USDI/SOL inclui outras fontes e swaps, portanto não deve ser apresentado como progresso da missão. O modelo anterior de doação foi bloqueado no programa e na interface.

Próxima decisão econômica: resgate proporcional dos ativos do pool, sujeito à composição e cotação, ou restituição integral em SOL com reserva segregada/garantia de solvência. Não prometer resgate integral em SOL de fundos usados em swaps sem reservas suficientes. Proteger posições de saques administrativos, registrar titularidade, testar arredondamento e resgates concorrentes. Definir elegibilidade e recompensa separadamente. Até a implementação e validação, não ativar depósitos. IdleHub continua em análise.

## Níveis aprovados

Saldo ativo em USD (6 casas decimais): até US$ 100 sem bônus; acima de US$ 100 Bronze +8%; a partir de US$ 250 Prata +16%; US$ 500 Ouro +24%; US$ 1.000 Platina +32%; US$ 2.500 Diamante +40%; US$ 5.000 Cyber Elite +48%. As faixas são exclusivas; o percentual é somado aos outros bônus em pontos percentuais, não multiplicado. Não aplicar retroativamente. Resgates devem reduzir imediatamente a faixa. Testes de fronteira e matemática de cotas proporcionais são referências, não autorização para aporte. A interface indica bônus indisponível. O brinde global e o mecanismo de elegibilidade ainda não foram definidos.

## Upgrade intermediário

O painel administrativo aceita o artefato validado do commit a83e186, build 47181875255, com SHA-256 d11fdde98010314b4fd43f25686af83bfa4d501103780d4880486541721173cc e 303206 bytes. Esse ZIP permite testar equipamentos; não finaliza Gênesis. A validação exige Devnet, autoridade oficial e economia pausada. Não substituir o hash pelo de um binário sem verificar a origem.

## Implementação v2 candidata (Devnet)

Cotas proporcionais do pool canônico USDI/SOL: o patrimônio pré-existente recebe cotas virtuais administrativas; cada depósito SOL recebe cotas a partir do NAV calculado com Pyth. A retirada queima cotas e entrega SOL + USDI diretamente ao provedor, sem depender de oráculo ou pausa. O administrador não pode retirar do pool enquanto existirem cotas comunitárias. O programa não pode garantir retorno exato em SOL; a composição e cotação variam. O progresso e a faixa de mineração contabilizam capital ativo em USD pelo valor de entrada, reduzido proporcionalmente ao resgate, não ganhos de mercado. O bônus é somado após liquidar a produção anterior; bits superiores do campo VIP preservam o layout existente. O resgate não tem bloqueio temporal. O administrador precisa inicializar e ativar a missão separadamente; inicialização desativada, e não há ativação nesta entrega. A recompensa global ainda requer especificação. Testes automatizados não substituem teste transacional de depósito, troca, retirada, falhas e concorrência. A interface de depósito/resgate continua bloqueada até validação e integração. Não usar em Mainnet.

## Recompensa comunitária aprovada

Na primeira vez em que o capital ativo atinge US$ 10.000, inicia-se uma janela única de 2.592.000 segundos (30 dias). Todos os jogadores, inclusive sem posição de liquidez e novos jogadores durante a janela, recebem +1.000 bps sobre a produção base, somados aos bônus existentes. Não há retroatividade, resgate manual, repetição do prêmio nem renovação do prazo após queda e nova conquista da meta. O contrato verifica a conta canônica em todos os caminhos de liquidação; a interface envia essa conta e calcula a projeção no mesmo intervalo. O layout da conta v2 inédita cresce para 49 bytes; a versão intermediária de 41 bytes não deve ser implantada. Nenhuma ativação foi realizada. A compilação e os testes transacionais ainda são obrigatórios.

## Aporte obrigatório em par (decisão mais recente)

Somente SOL + USDI juntos, em uma transação atômica no pool canônico da DEX. Ambos os valores são positivos; o USDI exigido é ceil(SOL depositado × reserva USDI / reserva SOL), calculado novamente no contrato. Se as reservas mudarem, a cotação pode falhar e deve ser atualizada. O pool precisa possuir ambas as reservas. Cotas são emitidas proporcionalmente à reserva SOL, arredondadas para baixo. O capital aplicado em USD soma o valor SOL pelo oráculo e os USDI depositados. O resgate devolve os ativos disponíveis proporcionalmente às cotas; não é staking. O campo USDI da interface exibe a cotação atual, sem executar aporte. As transações do menu permanecem bloqueadas até integração e testes reais. Esta decisão substitui as descrições anteriores de aporte exclusivamente em SOL.

## Correção definitiva da proporção do aporte

O requisito anterior de proporção das reservas foi substituído por 50/50 em valor USD, não em quantidade de tokens. O USDI obrigatório é floor(lamports × preço Pyth SOL/USD em milionésimos / 1e9). O programa rejeita qualquer valor USDI diferente. Cotas são emitidas pelo valor total aportado dividido pelo NAV pré-depósito avaliado pelo oráculo, preservando a participação econômica em um pool desequilibrado. Exemplo hipotético: 1 SOL a US$ 150 exige 150 USDI e contabiliza US$ 300. A retirada é proporcional aos ativos efetivamente disponíveis, não garante composição 50/50 nem restituição exata do capital. O preço pode mudar entre cotação e assinatura; nesse caso atualizar antes de tentar novamente. O depósito e a retirada ainda dependem da integração e testes reais.

## Integração do menu (candidata Devnet)

Interface consulta a missão e posição canônicas, cotação Pyth, reservas e prazo do bônus comunitário. Aporte com SOL da carteira e USDI da ATA da carteira; quem possui USDI interno deve retirar para a carteira antes. A posição é inicializada atomicamente no primeiro aporte. Retirada por percentual, com quantidades mínimas de SOL e USDI exibidas antes da assinatura; não depende de cotação Pyth. Operações simuladas antes da assinatura, sem reenvio automático. Inicialização administrativa com economia pausada e ativação separada, somente para testes Devnet. Nenhuma operação foi enviada. Validação real de transações, segurança e novo ZIP ainda são requisitos.

## Saldo interno (decisão mais recente)

Aporte 50/50 pode utilizar saldo SOL e USDI depositado ou adquirido por swaps dentro do jogo, ou os dois ativos da carteira conectada, escolhendo a origem. Não há saque prévio nem taxa de saque na movimentação interna para a posição. O contrato verifica os PDAs individuais, autoridade, saldo e aluguel mínimo, transferindo ambos os ativos atomicamente ao pool canônico. O resgate continua para a carteira conectada. Taxa de rede e eventual aluguel exigem SOL na carteira. Não mistura origens na mesma operação. Build e validação transacional pendentes; ZIP anterior bloqueado na interface até nova validação.

## Origem definitiva do aporte

Exclusivamente saldo interno do jogador: SOL e USDI depositados ou adquiridos por troca na DEX do jogo. A entrada externa anterior foi desabilitada on-chain; não há seletor de origem. USDI permanece com valor contábil fixo de US$ 1 e SOL usa o mesmo Pyth SOL/USD da DEX. O resgate continua para a carteira conectada, conforme implementação anterior. Não há alteração no algoritmo de preços ou taxas de swap. O novo build ainda precisa ser aprovado; não usar o ZIP anterior.
