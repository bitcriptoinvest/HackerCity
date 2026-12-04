# Gênesis — candidato de principal protegido

Não instalar em produção até auditar posições legadas. O contrato atual só guarda cotas e custo USD, não quantidades históricas individuais. Para restituição exata, reconciliar transações de depósito e resgate de cada carteira, verificar reservas, aportar eventual déficit com fundos autorizados e obter aprovação do titular. Não inferir quantidades a partir de cotas ou emitir créditos sem lastro.

O candidato desativa novos aportes V2, mantém resgates V2 existentes e só permite novos aportes V3 quando todas as cotas V2 estiverem encerradas. V3 usa PDA SOL por jogador e SPL USDI segregado, sem acesso por swaps ou retiradas administrativas do pool. Preserva a contabilização de bônus individual e comunitário em missão V2; não mistura cotas V2 e principal V3. Cada depósito é 50/50 ao preço do oráculo na execução, dentro dos limites de USDI explicitamente autorizados na assinatura. Resgate percentual devolve quantidades de cada moeda ao saldo interno; 100% devolve todo o principal remanescente. Resgate não depende de oráculo ou pausa. A reserva protegida não abastece a Exchange; a Exchange precisa de liquidez própria.

Pendente: compilação SBF e Rust, testes de integração, frontend V3 e plano de restituição financiado de posições antigas. Não instalar este ZIP antes da conclusão dessas etapas.

Compilação SBF/Rust aprovada no run 47298424215. Interface candidata V3 implementada com faixa de cotação de 0,5%, exibição do principal individual e bloqueio de novos aportes enquanto houver cotas legadas. Ainda exige teste integrado e reconciliação financiada; não promover.
