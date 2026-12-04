# CyberCity — Devnet (04/12/2026)

## Evidências verificadas
- Candidato instalado: fa72debb8d195902a3f52ad11e770fbf6bdd8f45. Compilação SBF, verificação ELF SBPFv3 e testes Rust aprovados: https://github.com/bitcriptoinvest/HackerCity/actions/runs/47262960404
- ZIP autorizado: https://github.com/bitcriptoinvest/HackerCity/actions/runs/47262960404/artifacts/15807048335 — 321308 bytes; SHA-256 05c8dd0062dc432f024600e298d76f85f8121c5facff7b180a31b3026d1e9c1c.
- Programa Devnet declarado: 7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP. Painel informou upgrade confirmado; assinatura fornecida pelo responsável: 59uVRidHWGj26PRe12RW1dcc4raiE6YYLSoNWTzexNV96wwbGo2YqvjLf17KEWEK2hFSyET2Do3iBjshQpgcrfw4. Verificação independente on-chain pendente.
- Painel autorizado e versão de 24 slots publicados na Vercel. Integração da coleta única ao main, código Rust correspondente e teste de regressão incluídos nesta revisão; build de produção READY (commit f364f54393fb26b9d28afe8f7b4c37a97223fae8); testes de integração da coleta e dos 24 slots aprovados nos logs Vercel. Coleta real confirmada por capturas do explorador.

## Escopo
Mineração: collect_hc transfere da reserva ao cofre pessoal (saldo principal), cobra 2% sobre a nova produção e incorpora internal_hc já tributado. A operação é atômica no código; testes reais de saldo e falha continuam obrigatórios. Saque externo permanece no Exchange.
Gênesis: aporte conjunto 50/50 em valor USD, cotas resgatáveis, bônus 8–48%, recompensa comunitária +10 pontos percentuais por 30 dias. Interface calcula cotação Pyth e solicita confirmação explícita.
Multiplayer: login e presença integrados; chat global informado funcional pelo responsável. Catálogo de 1200 perfis implementado; não confundir perfis com 1200 conjuntos completos de sprites exclusivos. PvP fora do escopo atual. IdleHub depende de aprovação externa.

## Checklist de encerramento
- [x] Compilar candidato da coleta HC e executar testes Rust.
- [x] Autorizar ZIP correto no painel administrativo.
- [ ] Confirmar upgrade por assinatura na Devnet e verificar versão/autoridade.
- [x] Integrar código do contrato e interface de coleta ao main, preservar autorização do ZIP, ocultar HC antigo quando zero e incluir teste de regressão no build (publicação READY; coleta real confirmada).
- [ ] Testar coleta com saldo antigo e com conta nova; conferir diferença do cofre pessoal e taxa, falta de reserva, cancelamento e tentativa duplicada; confirmar persistência após F5.
- [ ] Retestar equipamentos antigos, 24 slots, ferramentas/servidor, VIP, energia, consumíveis e manutenção.
- [ ] Retestar caixas CyberPunk/notebook, ORAO, retomada de sorteios e inventário. Afiliados e comissões: teste funcional informado pelo responsável e testes adicionais de lógica aprovados; evidência on-chain individual não coletada.
- [ ] DEX: teste funcional informado pelo responsável; seis rotas, referência USDI, taxa, slippage, liquidez e saldo aprovados em testes adicionais de lógica. Pendentes evidências individuais de depósitos/saques e distribuição, e validação on-chain das condições de falha.
- [ ] Inicializar Gênesis desativada e executar aportes/resgates controlados, inclusive pausa, oráculo indisponível, cotas concorrentes e progresso decrescente.
- [ ] Testar cadastro e recuperação em Brave, Phantom e Solflare.
- [ ] Testar FPS, sprites, tráfego, chat e sincronização entre dois navegadores; testes de lógica não comprovam FPS ou identidade remota.
- [ ] Revisar segurança, solvência, limites e documentação; registrar evidências finais. Mainnet depende de revisão independente e validação econômica.

## Resultados de validação — 04/12/2026
- GitHub Actions do contrato instalado: 30 testes Rust aprovados, 0 falhas (execução 47262960404).
- Mineração: capturas do Solana Explorer mostram CollectHc com sucesso, transferências de 273,346225 HC (AjzUwAywKAZaA24WPbQFC13K3p8UtsvCrDXschBzky4SejcNAxwPETuSApZ34JzCvUgNb9WUbh7jnknSuKEFwav) e 0,864946 HC. Saldo antigo incluído se existente, mas valor isolado e taxa efetiva não comprovados. ServiceEquipment também executado com sucesso, conforme captura.
- Nove verificações adicionais de mineração/equipamentos aprovadas nesta sessão: projeção de produção, ferramentas, servidor, seis itens premium, VIP, capacidades de laboratório, energia, descanso, desgaste e regras de taxa/manutenção. Testes de lógica e inspeção de código, não compras reais de todos os itens.
- Exchange e afiliados: responsável informou testes funcionais bem-sucedidos. Executados 12 testes adicionais com funções extraídas do chain.js em main (f364f54393fb26b9d28afe8f7b4c37a97223fae8) usando dados simulados: seis rotas, cotação USDI fixa, slippage/liquidez, saldo/quantidade, vínculo correto, vínculo ausente/incorreto e rejeição de conta/discriminador/programa inválidos. Todos aprovados. Comissões e distribuição aprovadas em box_tests::approved_splits; cadastro único e autoindicação conferidos por inspeção do contrato. Nenhuma transação enviada nesta validação.
- Personagens: catálogo de 1200 identidades, ainda sem sorteio de identidade específica e sem garantia de exclusividade on-chain. Pendente caso exigido para a versão inicial.

## Dependências externas e escopo futuro
- IdleHub: aguardar aprovação externa e validar webhook assinado, proteção contra repetição e recompensa.
- PvP: adiado; não bloqueia a conclusão do escopo atual de Devnet.
- Não ativar Mainnet antes de atender MAINNET-CHECKLIST.md.

## Upgrade consolidado autorizado — 04/12/2026
- Candidato 6dfce84da617da6394723a82643dc579df037c11: execução 47277350781 concluída, SBF e ELF SBPFv3 aprovados; 33 testes Rust passaram, 0 falhas. Preview Vercel READY.
- ZIP oficial: https://github.com/bitcriptoinvest/HackerCity/actions/runs/47277350781/artifacts/15813917091 — 339322 bytes; SHA-256 d054a4cfcc17a57e3ba33edb20a0a577d2f0f5edd1b71747765c9dab2c8842c4. Painel main autoriza este arquivo exclusivamente, preservando a interface de produção anterior até confirmação do upgrade.
- Pendente: publicação do painel, upgrade assinado, validação de versão/autoridade, promoção da interface candidata preservando a autorização, inicialização do registro, testes reais de abertura/identidade/equipamento e aportes/resgates internos. Não usar a Mainnet. Arte individual e PvP ainda não implementados.

## Candidato — resgate Gênesis interno
- Nova instrução withdraw_genesis_internal reutiliza as contas canônicas de aporte: personal-sol e personal-usdi. Preserva cotas existentes e resgate proporcional sem depender de oráculo ou pausa. ABI legada externa preservada para compatibilidade; interface candidata utiliza apenas resgate interno. Aguardando compilação SBF, upgrade autorizado e teste real antes de promover interface ao main. Resgates externos já executados não são revertidos; jogador pode depositar pelo Exchange.

## Lote inicial de CyberPunks — candidato
- Registro global de 1.200 IDs exclusivos, reserva de estoque na compra e atribuição na abertura ORAO. Caixas legadas e itens anteriores preservados. Raridades 55/28/12/4/1 enquanto disponíveis; pesos renormalizados se uma raridade acabar. Novos lotes exigem extensão futura do contrato e catálogo. HP, ataque, defesa e mana permanentes, derivados da tabela v1.1, sem regras de batalha PvP nesta entrega. Arte continua usando modelos existentes. Inicializar registro após upgrade; aguardar compilação e validar compras, retomada, cotas e resgate interno antes de promover.

## Upgrade consolidado informado pelo responsável
- Assinatura fornecida: 4ADACaaVaKvLoxppwYpqzpt34mTXXiNyKvcZjAAh3J3HsTnK2V5Fk2khDXBSJ33v6srfcadmfLKRphFk6BEsPUC8. Painel informou confirmação na Devnet. Verificação independente on-chain ainda pendente.
- Interface candidata integrada ao main, mantendo o ZIP autorizado. Inicializar registro global dos personagens antes de comprar novas caixas. Manter economia pausada até confirmação da publicação e inicialização.


## Upgrade Gênesis — candidato auditado (04/12/2026)
- Build 1e4224a84de8b3990a3b0f1a63d3ed56f8550350; 36 testes Rust, zero falhas, ELF SBPFv3 aprovado: https://github.com/bitcriptoinvest/HackerCity/actions/runs/47300194339
- ZIP oficial para Devnet: https://github.com/bitcriptoinvest/HackerCity/actions/runs/47300194339/artifacts/15823831802; 356717 bytes; SHA256 e82ce490278f4b767cea6a8e62fc1ebc3232953a642653e0b23f52f6ae1dc5b6.
- Painel autorizado com pré-condições de economia pausada, aportes desativados, posição auditada inalterada e saldo do pool suficiente. Novos aportes bloqueados na interface enquanto a migração não for concluída. Interface V3 e contrato-fonte permanecem na branch fix/genesis-protected-principal até confirmação do upgrade on-chain. A migração precisa de assinatura específica após upgrade; nenhuma moeda foi movimentada pelo build.
