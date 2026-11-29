# HackerCity 4.31 — autoridade oficial

Carteira: `434WAtCaHtNTnkuRuGf7shyyM3khH4ytDW3HXPL2JGkt`.

Somente esta carteira pode inicializar a configuração oficial, administrar e vincular o mint. O PDA é derivado desta chave. O criador é definido antes do lançamento do token. O botão administrativo é exibido apenas para a carteira conectada correspondente; alterações exigem assinatura on-chain.

Implantar programa novo na Devnet e inicializar com a carteira oficial, destinos de teste distintos e fundos de teste. Não reutilizar configuração antiga. Preencher program/config em chain-config.js após verificar implantação. A economia começa pausada. A vinculação do mint permanece manual e única; não comprova criação Pump.fun. Não há recuperação multisig. Testar rejeição de outras carteiras, inicialização, pausa e vinculação antes de qualquer uso real. Rust/Anchor não compilados neste ambiente.
