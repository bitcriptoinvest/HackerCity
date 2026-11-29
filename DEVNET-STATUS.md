# HackerCity — Estado verificado da Devnet (29/11/2026)

## Build
- GitHub Actions run: https://github.com/bitcriptoinvest/HackerCity/actions/runs/46303883425
- Resultado: **success** (SBF, testes Rust e upload de artefato).
- Testes locais do Rust: **2 passaram, 0 falharam**.
- Artefato do workflow: `hc-store-devnet`, ID **15327103022**, contém `hc_store.so`.
- Commit compilado: `e25dada522bde34ebe7e6937153f229a9b6c6cea`.
- Advertências do Anchor/Rust continuam presentes; build bem-sucedido **não equivale** a auditoria de segurança.

## Implantação e painel
- **Não implantado** por este workflow. O CI não faz deploy e não tem chaves para fazê-lo.
- O arquivo `contracts/Anchor.toml` declara o Program ID `HPqHieNyYkBMSW9CW2QYgEfwTLJpkHe1qH3gmUERFNha`. Declaração em arquivo **não comprova** que o programa exista na Devnet nem que tenha sido implantado com esse binário.
- `chain-config.js` mantém `program` e `config` vazios; por isso operações econômicas continuam bloqueadas no navegador.
- A implantação pelo painel via Phantom exige implementar gerenciamento correto de ProgramData, buffer, authority, assinatura de transações e confirmação; **não está pronta**.
- Pump.fun Devnet: token e integração SDK **não foram implementados/validados**.

## Regras de segurança
1. Não usar Mainnet nem solicitar frase secreta/seed/chave privada.
2. Verificar proveniência e autoridade do Program ID e tamanho/hash do binário antes da implantação.
3. Executar testes locais de transações, autoridades, reserva, compras e saques. Os 2 testes Rust atuais cobrem somente a lógica testada, não fluxos ponta a ponta.
4. Fazer revisão de segurança do contrato antes de habilitar transferências financeiras.
5. Confirmar configuração, owner, PDA, mint e contas na Devnet **antes** de alterar `chain-config.js`.
