# CyberCity — Devnet (03/12/2026)

## Evidências verificadas
- Candidato do contrato: commit 5706a496eccaac2e877b936f4049952bfbf75291, branch fix/mining-collect-personal-hc. Builds #66 e #67 concluídos com sucesso (compilação SBF e testes Rust): https://github.com/bitcriptoinvest/HackerCity/actions/runs/47240796923
- ZIP autorizado para upgrade: https://github.com/bitcriptoinvest/HackerCity/actions/runs/47240796923/artifacts/15791522441 — 334493 bytes; SHA-256 5747e4df3ac541e946ef9fc30f3fd3823c5d7e0b73b748494b4505b8f5d8dcf9. Hash do ZIP, não do ELF; usar o arquivo original sem recomprimir.
- Painel administrativo: commit 5d75915d52f1efc46b921737705ac8bb211337c5 atualiza a validação do ZIP e remove o bloqueio anterior. Publicação Production/Ready confirmada pela captura da Vercel apresentada pelo responsável.
- Programa Devnet declarado: 7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP. Upgrade informado em andamento pelo responsável; assinatura e confirmação on-chain ainda não fornecidas.
- Candidato de integração preparado em branch separada, preservando a autorização atual do ZIP. Campo de HC antigo ocultado quando zerado; teste de regressão incluído no build e verificações estáticas executadas. Aguardar confirmação on-chain antes de publicar em produção.

## Escopo
Mineração: collect_hc transfere da reserva ao cofre pessoal (saldo principal), cobra 2% sobre a nova produção e incorpora internal_hc já tributado. A operação é atômica no código; testes reais de saldo e falha continuam obrigatórios. Saque externo permanece no Exchange.
Gênesis: aporte conjunto 50/50 em valor USD, cotas resgatáveis, bônus 8–48%, recompensa comunitária +10 pontos percentuais por 30 dias. Interface calcula cotação Pyth e solicita confirmação explícita.
Multiplayer: login e presença integrados; chat global informado funcional pelo responsável. Catálogo de 1200 perfis implementado; não confundir perfis com 1200 conjuntos completos de sprites exclusivos. PvP fora do escopo atual. IdleHub depende de aprovação externa.

## Checklist de encerramento
- [x] Compilar candidato da coleta HC e executar testes Rust.
- [x] Autorizar ZIP correto no painel administrativo.
- [ ] Confirmar upgrade por assinatura na Devnet e verificar versão/autoridade.
- [x] Preparar integração preservando a autorização atual do ZIP; ocultar HC antigo quando zero; incluir teste de regressão da coleta no build.
- [ ] Publicar candidato no main após confirmação do upgrade e validar build completo.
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
