# CyberCity — Devnet (04/12/2026)

## Evidências verificadas
- Candidato instalado: fa72debb8d195902a3f52ad11e770fbf6bdd8f45. Compilação SBF, verificação ELF SBPFv3 e testes Rust aprovados: https://github.com/bitcriptoinvest/HackerCity/actions/runs/47262960404
- ZIP autorizado: https://github.com/bitcriptoinvest/HackerCity/actions/runs/47262960404/artifacts/15807048335 — 321308 bytes; SHA-256 05c8dd0062dc432f024600e298d76f85f8121c5facff7b180a31b3026d1e9c1c.
- Programa Devnet declarado: 7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP. Painel informou upgrade confirmado; assinatura fornecida pelo responsável: 59uVRidHWGj26PRe12RW1dcc4raiE6YYLSoNWTzexNV96wwbGo2YqvjLf17KEWEK2hFSyET2Do3iBjshQpgcrfw4. Verificação independente on-chain pendente.
- Painel autorizado e versão de 24 slots publicados na Vercel. Integração da coleta única ao main, código Rust correspondente e teste de regressão incluídos nesta revisão; build de produção e teste real pendentes.

## Escopo
Mineração: collect_hc transfere da reserva ao cofre pessoal (saldo principal), cobra 2% sobre a nova produção e incorpora internal_hc já tributado. A operação é atômica no código; testes reais de saldo e falha continuam obrigatórios. Saque externo permanece no Exchange.
Gênesis: aporte conjunto 50/50 em valor USD, cotas resgatáveis, bônus 8–48%, recompensa comunitária +10 pontos percentuais por 30 dias. Interface calcula cotação Pyth e solicita confirmação explícita.
Multiplayer: login e presença integrados; chat global informado funcional pelo responsável. Catálogo de 1200 perfis implementado; não confundir perfis com 1200 conjuntos completos de sprites exclusivos. PvP fora do escopo atual. IdleHub depende de aprovação externa.

## Checklist de encerramento
- [x] Compilar candidato da coleta HC e executar testes Rust.
- [x] Autorizar ZIP correto no painel administrativo.
- [ ] Confirmar upgrade por assinatura na Devnet e verificar versão/autoridade.
- [x] Integrar código do contrato e interface de coleta ao main, preservar autorização do ZIP, ocultar HC antigo quando zero e incluir teste de regressão no build (publicação e validação real pendentes).
- [ ] Testar coleta com saldo antigo e com conta nova; conferir diferença do cofre pessoal e taxa, falta de reserva, cancelamento e tentativa duplicada; confirmar persistência após F5.
- [ ] Retestar equipamentos antigos, 24 slots, ferramentas/servidor, VIP, energia, consumíveis e manutenção.
- [ ] Retestar caixas CyberPunk/notebook, ORAO, retomada de sorteios, inventário, afiliados e comissões.
- [ ] Retestar seis rotas DEX, depósitos e saques, comissões, reserva HC e distribuição.
- [ ] Inicializar Gênesis desativada e executar aportes/resgates controlados, inclusive pausa, oráculo indisponível, cotas concorrentes e progresso decrescente.
- [ ] Testar cadastro e recuperação em Brave, Phantom e Solflare.
- [ ] Testar FPS, sprites, tráfego, chat e sincronização entre dois navegadores; testes de lógica não comprovam FPS ou identidade remota.
- [ ] Revisar segurança, solvência, limites e documentação; registrar evidências finais. Mainnet depende de revisão independente e validação econômica.

## Dependências externas e escopo futuro
- IdleHub: aguardar aprovação externa e validar webhook assinado, proteção contra repetição e recompensa.
- PvP: adiado; não bloqueia a conclusão do escopo atual de Devnet.
- Não ativar Mainnet antes de atender MAINNET-CHECKLIST.md.
