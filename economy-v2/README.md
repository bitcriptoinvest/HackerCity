# Economia Mainnet V2 — candidato isolado

Esta branch preserva o jogo publicado e o contrato Devnet. O modelo e a página de prévia não assinam transações. Não representa um release apto para Mainnet.

## Parâmetros
Fonte de verdade proposta: model.mjs. Caixa 25.000 HC ou 2,50 USDI, taxa de 2% inclusa. Estoque CP: 778/264/108/36/11/3. Notebooks: 65/22/9/3/0,9/0,1%. CyberPunks: sorteio uniforme dos IDs disponíveis sem reposição, chance inicial 64,8333/22/9/3/0,9167/0,25%; depois varia conforme estoque. Não vender quando não houver estoque. Não mudar as probabilidades de uma compra já registrada: implementar reserva/compromisso de estoque e ordenação verificável dos recibos, ou definir mecanismo de distribuição com regras publicadas antes da venda. Sem re-roll em falhas de oráculo.

200/225/255/300/375/450 HC/h são pontos nominais de progressão, não promessa de crédito sacável. A simulação inicial com 16h, descanso gratuito, sem itens premium, taxa de coleta e custo de manutenção proporcional retorna cerca de 3.377 HC/dia e 15,05 dias de progressão média por duas caixas. Limite de 16h/dia ainda NÃO implementado. A recuperação financeira não é garantida; separar créditos de jogo e recompensas sacáveis, com orçamento limitado por receitas realizadas e reservas líquidas livres. Não utilizar principal depositado nem novas entradas para cobrir saques anteriores. Kit gratuito deve produzir créditos não sacáveis, inclusive após substituição/equipamento: validar proveniência. A taxa de 2% da caixa deve ser contabilizada dentro do split da reserva, não cobrada de novo; demais preços são base salvo indicação.

## Catálogo
catalog.js mantém 1.200 IDs, nomes, conceitos de aparência e 9.600 caminhos de frame. O gerador atual produz os sprites no build. character_stats_v2.rs é tabela candidata para nova coleção, nunca sobrescrever identidades já emitidas. Sem arquivos de arte novos neste candidato. Prévia em /economy-v2/index.html após build. Notebook Incomum, caixa/efeito verde e textos da landing ainda precisam ser produzidos.

## Gates para lançamento (não concluídos)
- Nova versão do contrato em programa de teste separado ou migração explícita: preservar IDs/raridades/atributos de itens emitidos, separar recibos antigos e novos, versionar dados/IDL, avaliar compatibilidade das contas e migrar sem perda. Não reinterpretar índices antigos. 
- Implementar e testar seleção ORAO com 6 categorias (rejeição imparcial), estoque e concorrência, recibos idempotentes e anti-replay, esgotamento e recuperação.
- Adotar tabela única para cálculo de produção, durabilidade, serviços, taxas, lab, premium, Gênesis, preços e UI. Implementar limite produtivo diário e bônus adicionais de 20% sem reset por troca de item. Validar todas as rotas de crédito, inclusive coleta direta e claim_tokens, e orçamento global on-chain. Não usar apenas limite no frontend.
- Definir mecanismo de financiamento e contabilidade de reservas por moeda. USDI não é presumido resgatável em USD. Não usar posições Gênesis resgatáveis como receita. Fixar parâmetros finais em contrato e testes, evitar funções que autorizem saque de principal de terceiros.
- Criar arte Incomum: notebook, ícones, animações; manter qualidade dos sprites e poses. Adaptar inventário, base, equipe, loja, painel admin, frontend, whitepaper, landing e tokenomics sem alterar cidade.
- Testes Rust, integração com validador/ORAO, testes reais com carteiras, concorrência, auditoria independente, reconciliação de reservas e revisão jurídica de caixas pagas e recompensas.
- Não fundir ou publicar o novo fluxo de compras antes dos gates acima. Nenhum upgrade de contrato ou ativação automática nesta branch.
