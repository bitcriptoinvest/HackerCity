# CyberCity — Devnet (03/12/2026)

## Evidências verificadas
- Contrato candidato: commit 523539d00ebef9fc03919c2e160f552ee8e93a62. Build SBF aprovado, 30 testes Rust passaram, nenhum falhou: https://github.com/bitcriptoinvest/HackerCity/actions/runs/47198075829
- ZIP: https://github.com/bitcriptoinvest/HackerCity/actions/runs/47198075829/artifacts/15769179451 — 318500 bytes; SHA-256 61d746163cb5f713194ab694a8c7b66d379e7e3baf47fa45235a275a6a525a45. Hash do ZIP, não do ELF.
- Frontend integrado: 523ccc021cf3c5bc7a53b2cc15c8dc81b369594b; publicação Vercel aprovada, testes de identidade, carteiras, equipe, tráfego e Gênesis aprovados no build. Ajustes de câmera, multiplayer e validação ZIP: bd7835bef5e2cca17268eefe70adbd52227feda1; publicação a confirmar.
- Programa Devnet declarado: 7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP. Nenhum upgrade foi executado nesta entrega.

## Escopo
Gênesis: aporte conjunto 50/50 em valor USD, cotas resgatáveis, bônus 8–48%, recompensa comunitária +10 pontos percentuais por 30 dias. Interface calcula cotação Pyth e solicita confirmação explícita. PvP fora do escopo atual. Chat global informado funcional pelo responsável.

## Validação restante
1. Confirmar publicação da versão que aceita o ZIP acima, conferir autoridade, rede, hash, pausar economia e assinar upgrade.
2. Inicializar Gênesis desativada; executar aportes e resgates controlados, inclusive durante pausa e com oráculo indisponível. Testar acesso administrativo indevido, cotas concorrentes e progresso decrescente.
3. Testar equipamentos antigos, 24 slots, ferramentas/servidor, VIP, energia, consumíveis, manutenção, mineração, seis rotas DEX, saques, afiliados e recuperação em Brave, Phantom e Solflare.
4. Testar FPS e sincronização entre dois navegadores; testes de lógica não medem FPS nem comprovam identidade de broadcasts remotos.
5. Revisar segurança e solvência; não ativar em Mainnet antes da validação econômica e auditoria. IdleHub depende de aprovação externa.
