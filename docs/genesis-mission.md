# Operação Gênesis — liquidez resgatável (Devnet)

Meta: US$ 10.000 de liquidez ativa, não arrecadação acumulada. Depósitos aumentam o progresso; resgates reduzem. A posição deve pertencer à carteira provedora, com resgate sem prazo de bloqueio. O saldo bruto USDI/SOL inclui outras fontes e swaps, portanto não deve ser apresentado como progresso da missão. O modelo anterior de doação foi bloqueado no programa e na interface.

Próxima decisão econômica: resgate proporcional dos ativos do pool, sujeito à composição e cotação, ou restituição integral em SOL com reserva segregada/garantia de solvência. Não prometer resgate integral em SOL de fundos usados em swaps sem reservas suficientes. Proteger posições de saques administrativos, registrar titularidade, testar arredondamento e resgates concorrentes. Definir elegibilidade e recompensa separadamente. Até a implementação e validação, não ativar depósitos. IdleHub continua em análise.

## Níveis aprovados

Saldo ativo em USD (6 casas decimais): até US$ 100 sem bônus; acima de US$ 100 Bronze +8%; a partir de US$ 250 Prata +16%; US$ 500 Ouro +24%; US$ 1.000 Platina +32%; US$ 2.500 Diamante +40%; US$ 5.000 Cyber Elite +48%. As faixas são exclusivas; o percentual é somado aos outros bônus em pontos percentuais, não multiplicado. Não aplicar retroativamente. Resgates devem reduzir imediatamente a faixa. Testes de fronteira e matemática de cotas proporcionais são referências, não autorização para aporte. A interface indica bônus indisponível. O brinde global e o mecanismo de elegibilidade ainda não foram definidos.

## Upgrade intermediário

O painel administrativo aceita o artefato validado do commit a83e186, build 47181875255, com SHA-256 d11fdde98010314b4fd43f25686af83bfa4d501103780d4880486541721173cc e 303206 bytes. Esse ZIP permite testar equipamentos; não finaliza Gênesis. A validação exige Devnet, autoridade oficial e economia pausada. Não substituir o hash pelo de um binário sem verificar a origem.
