let quote=0.0001; const boxPrice=()=>Math.round(25000*quote*10000)/10000;
const initial={hc:12500,usdi:10,level:1,xp:0,energy:100,missions:0,workers:0,servers:3,gear:1,properties:1,completed:0};
let stored={};try{stored=JSON.parse(localStorage.getItem('hacker-city-devnet-v20')||'{}')||{};}catch(e){console.warn('Save unavailable',e);}let s={...initial,...stored};
s.workers=Math.max(0,Math.floor(Number(s.hackersPurchased)||0));
const hackerTypes=[['Comum',55,0,0,'#a9c1ce'],['Raro',28,5,15,'#39aaff'],['Épico',12,10,35,'#bb70ff'],['Lendário',4,20,75,'#ffb340'],['Mítico',1,30,150,'#ff557d']];
s.hackerRarities=Array.from({length:s.workers},(_,i)=>{const n=s.hackerRarities?.[i];return Number.isInteger(n)&&n>=0&&n<5?n:0;});
const hackerType=i=>hackerTypes[s.hackerRarities[i]??0];
const rollHacker=()=>{let r=crypto.getRandomValues(new Uint32Array(1))[0]/4294967296*100;return hackerTypes.findIndex(v=>(r-=v[1])<0);};
const hackerLabel=i=>`<span style="color:${hackerType(i)[4]}">CyberPunk ${i+1} · ${hackerType(i)[0]}</span>`;
const $=id=>document.getElementById(id), modal=$('modal'), body=$('modalBody');
const fmt=n=>Number(n).toLocaleString('pt-BR',{maximumFractionDigits:2});
function save(){try{localStorage.setItem('hacker-city-devnet-v20',JSON.stringify(s));}catch(e){console.warn('Save unavailable',e);}}
function refresh(){ settleMining(); updateHarvest(); $('playerAvatar').hidden=!s.workers;$('playerStatus').textContent=s.workers?'CyberPunk adquirido':'Sem CyberPunk'; $('hc').textContent=fmt(s.hc);$('usdi').textContent=fmt(s.usdi);$('level').textContent=s.level;$('energy').textContent=s.energy+'%';$('missionCount').textContent='1';$('xpbar').style.width=Math.min(100,s.xp/100)+'%';$('questbar').style.width='0%';save();}
const data={
city:['Cidade',()=>`<p class="muted">Bem-vindo à CyberCity. Explore o distrito, visite edifícios e desenvolva sua rede. A cidade é um ambiente de simulação: as operações digitais são missões fictícias dentro do jogo.</p><div class="stats"><div class="stat"><small>CyberPunks na sua equipe</small><b>${s.workers}</b></div><div class="stat"><small>Servidores ativos</small><b>${s.servers}</b></div><div class="stat"><small>Evento comunitário</small><b>Em preparação</b></div><div class="stat"><small>Propriedades</small><b>${s.properties}</b></div></div><div class="notice">Dica: clique diretamente nos edifícios para explorar seus interiores e operações. A Avenida Sul agora tem dois passeios acessíveis para encontrar outros jogadores.</div>`],
hq:['Quartel-general CyberCity',()=>`<p class="muted">Seu centro de operações. Aqui você coordena sua equipe, acompanha reputação e expande sua influência digital.</p><div class="stats"><div class="stat"><small>Nível do CyberPunk</small><b>${s.level}</b></div><div class="stat"><small>Experiência</small><b>${fmt(s.xp)} XP</b></div></div><div class="item">Equipe de CyberPunks <strong>${s.workers} ativos</strong></div><div class="item">Reputação da cidade <strong>Recruta promissor</strong></div><div class="actions"><button class="action" data-open="profile">Ver perfil</button><button class="action" data-open="properties">Expandir base</button></div>`],
lab:['Central de Tecnologia',()=>`<section class="hc-menu-card"><h3>PESQUISA E DESENVOLVIMENTO</h3><div id="hcTechState" role="status">Consultando tecnologia na Devnet…</div><div class="item">Preço por tentativa <strong>1.000 HC</strong></div><div class="item">Chance inicial <strong>60%</strong></div><div class="item">Bônus máximo <strong>+50%</strong></div><p class="muted">A pesquisa será registrada no contrato e sorteada pelo ORAO. Custos de rede e sorteio em SOL são adicionais.</p><div class="actions"><button class="action" data-tech-refresh>Atualizar</button><button class="action" data-tech-start disabled>PESQUISAR · 1.000 HC</button><button class="action" data-tech-reveal hidden>REVELAR RESULTADO</button></div><details><summary>Progressão tecnológica</summary>${[0,5,15,30,50,80,120,170,230,300].map((n,i)=>'<div class="item">Nível '+(i+1)+' · '+n+' descobertas <strong>'+(60-i*5)+'% sucesso</strong></div>').join('')}</details></section>`],
servers:['Centro de Servidores',()=>`<p class="muted">Sua infraestrutura digital sustenta os serviços da equipe e gera Créditos HC de teste de demonstração ao longo do tempo.</p><div class="stats"><div class="stat"><small>Servidores</small><b>${s.servers}</b></div><div class="stat"><small>Renda simulada</small><b>+${s.servers*15} HC/h</b></div></div><div class="actions"><button class="action" data-action="server">Instalar servidor · 1.000 HC</button></div>`],
missions:['Central de Missões',()=>`<section class="op-contribute" aria-label="Missão IdleHub"><div class="op-line"><span class="op-kicker">IDLEHUB · MISSÃO DIÁRIA</span><span class="op-tag">+100 HC</span></div><h3>Votação comunitária</h3><p>Vote na CyberCity e receba 100 HC no saldo interno do jogo. Uma recompensa por identidade de jogador a cada 24 horas.</p><p><small>Seu nick no IdleHub é o endereço público completo da carteira conectada, não o apelido visual da cidade.</small></p><p id="idlehubMissionStatus" role="status" aria-live="polite">Consultando disponibilidade…</p><a id="idlehubVoteLink" class="action op-cta" target="_blank" rel="noopener noreferrer" hidden>VOTAR NO IDLEHUB</a><button type="button" class="action" data-idlehub-prepare hidden>ATIVAR COFRE HC</button><button type="button" class="action hc-quiet" data-idlehub-refresh>Atualizar missão IdleHub</button></section><article class="hc-operation" aria-label="Operação Gênesis">
<header class="op-hero"><div class="op-hero-grid" aria-hidden="true"></div><div class="op-insignia" aria-hidden="true"><svg viewBox="0 0 120 120" fill="none"><path d="M60 5 110 34v52l-50 29L10 86V34Z" stroke="currentColor" stroke-width="2"/><path d="M60 17 99 40v40l-39 23-39-23V40Z" stroke="currentColor" stroke-opacity=".4"/><path d="M32 39h12v15h32V39h12v42H76V66H44v15H32Z" fill="currentColor"/><path d="M60 5v12m50 17-11 6m11 46-11-6M60 115v-12M10 86l11-6M10 34l11 6" stroke="currentColor" stroke-width="3"/></svg></div><div class="op-hero-copy"><span class="op-kicker">TRANSMISSÃO GLOBAL // 001</span><h2>OPERAÇÃO<br><em>GÊNESIS</em></h2><p>Uma cidade. Uma rede. Um objetivo.</p><span class="op-state" id="genesisState">● EM PREPARAÇÃO · DEVNET</span></div></header>
<section class="op-story"><span class="op-kicker">ANO 2189 · CAPÍTULO I</span><h3>O renascimento de CyberCity</h3><p>O Grande Apagão derrubou as corporações que controlavam a cidade. Bancos fecharam, distritos perderam contato e as ruas neon se tornaram o último refúgio dos CyberPunks independentes.</p><p>Nas profundezas da Torre H, um grupo clandestino conhecido como Conselho H iniciou o Protocolo USDI, a primeira rede financeira da nova cidade. Mas o núcleo ainda precisa de recursos para conectar todos os distritos.</p><p>Uma transmissão acaba de chegar ao seu terminal: reúna a comunidade para fortalecer a reserva USDI/SOL com o equivalente a US$ 10.000 em aportes conjuntos de SOL e USDI. Ao atingir a meta, toda a comunidade receberá +10% de produção base por 30 dias, inclusive quem não contribuiu.</p><p><em>“Nenhum CyberPunk reconstrói uma cidade sozinho. Juntos, somos a rede.” — Conselho H</em></p></section>
<section class="op-goal"><div class="op-line"><span class="op-kicker">OBJETIVO COMUNITÁRIO</span><span class="op-tag">FASE 01</span></div><div class="op-amount">US$ 10.000 <small>meta global</small></div><div class="op-progress" role="progressbar" aria-label="Progresso ainda indisponível" aria-valuetext="Aguardando consulta" id="genesisProgress"><i></i></div><div class="op-line op-muted"><span id="genesisRaised">Liquidez ativa: aguardando integração</span><span>US$ 10.000</span></div><div class="op-metrics"><div><small>LIQUIDEZ ATIVA</small><b id="genesisSol">— SOL</b></div><div><small>PROVEDORES ATIVOS</small><b id="genesisDonors">—</b></div><div><small>DESTINO</small><b>Reserva protegida</b></div></div></section>
<section class="op-reward"><div class="op-gift" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none"><path d="M8 26h48v11H8zM13 37h38v21H13zM28 26h8v32M32 26C9 26 10 5 22 9c7 2 10 17 10 17Zm0 0C55 26 54 5 42 9c-7 2-10 17-10 17Z" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/></svg></div><div><span class="op-kicker">RECOMPENSA GLOBAL</span><h3>+10% de mineração por 30 dias</h3><p>Bônus comunitário de mineração de HC, automático, inclusive para quem não aplicou liquidez. Prazo único contado desde a primeira conquista da meta.</p><small id="genesisRewardInfo"></small></div><span class="op-lock" id="genesisRewardStatus">BLOQUEADO</span></section>
<section class="op-contribute"><h3>Adicionar liquidez SOL + USDI</h3><p>Deposite as duas moedas com o mesmo valor em dólares na cotação de execução. Cada quantidade fica em uma reserva individual protegida, separada da Exchange, sem participação em swaps. A meta considera apenas a liquidez aplicada: depósitos aumentam o progresso e resgates reduzem o progresso. Não há promessa de retorno.</p><div class="op-metrics"><div><label for="genesisAmount">Quantidade de SOL</label><input id="genesisAmount" inputmode="decimal" placeholder="0,00 SOL" autocomplete="off"></div><div><label for="genesisUsdiAmount">USDI correspondente</label><input id="genesisUsdiAmount" placeholder="— USDI" readonly></div></div><p>Total: <b id="genesisDepositTotal">—</b></p><p id="genesisFundingBalance" class="muted">Consultando saldo do jogo…</p><p id="genesisDepositReason" role="status" aria-live="polite">Consultando condições do aporte…</p><button type="button" class="action hc-quiet" data-open="custody">Depositar SOL / USDI no jogo</button><button type="button" class="action op-cta" data-genesis-contribute disabled>ADICIONAR LIQUIDEZ SOL + USDI</button><p id="genesisStatus" role="status">Consultando missão na Devnet.</p><p id="genesisOperationResult" role="status" aria-live="polite"></p><div class="op-metrics"><div><small>MINHA LIQUIDEZ</small><b id="genesisMyLiquidity">—</b></div><div><small>BÔNUS DE MINERAÇÃO ATIVO</small><b id="genesisMyBonus">—</b></div></div><p>Principal protegido: <b id="genesisPrincipalBalance">—</b></p><h3>Bônus de mineração por nível de liquidez</h3><p>Aumente a produção de HC dos seus CyberPunks. Os percentuais abaixo são adicionais à produção base de mineração, não juros ou rendimento sobre o capital aplicado.</p><div class="op-metrics"><div><small>BRONZE · ACIMA DE US$ 100</small><b>+8% de mineração</b></div><div><small>PRATA · US$ 250</small><b>+16% de mineração</b></div><div><small>OURO · US$ 500</small><b>+24% de mineração</b></div><div><small>PLATINA · US$ 1.000</small><b>+32% de mineração</b></div><div><small>DIAMANTE · US$ 2.500</small><b>+40% de mineração</b></div><div><small>CYBER ELITE · US$ 5.000</small><b>+48% de mineração</b></div></div><small>Até US$ 100 não há bônus individual de mineração. Faixas calculadas sobre capital ativo pelo valor de entrada.</small><label for="genesisWithdrawAmount">Percentual da minha posição (até 100%)</label><input id="genesisWithdrawAmount" inputmode="decimal" placeholder="100" value="100" disabled><p>Estimativa de resgate: <b id="genesisWithdrawQuote">—</b></p><button type="button" class="action op-cta" data-genesis-withdraw disabled>RETIRAR LIQUIDEZ</button><small>Sem prazo de bloqueio. O principal protegido devolve as quantidades efetivamente depositadas ao saldo interno, independentemente da cotação. Posições legadas ainda seguem o resgate proporcional até regularização.</small><p id="genesisPool">Saldo atual do pool: —</p><button type="button" class="action" data-genesis-refresh>Atualizar missão</button></section>
</article>`],
shop:['Loja de Equipamentos',()=>`<p>Melhore sua equipe com equipamentos e infraestrutura.</p><div class="item">Kit de ferramentas <strong>500 HC</strong></div><button class="action" data-action="gear">Comprar kit</button><div class="item">Servidor <strong>1.000 HC</strong></div><button class="action" data-action="server">Comprar servidor</button><div class="actions"><button class="action" data-open="inventory">Equipe</button><button class="action" data-open="market">Caixas</button></div>`],
market:['Caixas de CyberPunks e Laptops',()=>`<div class="item">Caixa de CyberPunk <strong>1 USDI</strong></div><button class="action" data-action="box">Comprar caixa</button>`],
arena:['Arena PvP',()=>`<section class="arena-info"><div class="arena-info-header"><span>CYBERCITY // ILHA COMPETITIVA</span><h2>Prepare-se para o confronto</h2><p>Na Arena PvP, CyberPunks disputarão duelos digitais usando seus laptops, habilidades e estratégias. O objetivo será vencer adversários, ganhar experiência e subir na classificação.</p></div><div class="arena-mode"><div><h3>Treinamento</h3><p>Futuramente, pratique contra adversários controlados pelo jogo e conheça seus equipamentos.</p></div><span>Em breve</span></div><div class="arena-mode"><div><h3>PvP online</h3><p>Futuros duelos entre jogadores reais, com combate gratuito na Devnet.</p></div><span>Em breve</span></div><div class="arena-mode"><div><h3>Ranking competitivo</h3><p>Acompanhe vitórias e evolução quando a classificação online for lançada.</p></div><span>Em breve</span></div><div class="actions"><button class="action" data-open="characterCatalog">CATÁLOGO DE 1.200 CYBERPUNKS</button><button class="action" data-open="inventory">Consultar CyberPunks e laptops</button></div><p class="muted">A arena está em preparação. Nenhuma batalha, recompensa ou aposta está disponível agora. A economia e a mineração continuam independentes.</p></section>`],
crypto:['Crypto Exchange',()=>`<p class="muted">Painel de economia demonstrativa. Os saldos e conversões abaixo são locais e fictícios; A carteira SOL Devnet é independente destes créditos.</p><div class="stats"><div class="stat"><small>Créditos HC de teste</small><b>${fmt(s.hc)} HC</b></div><div class="stat"><small>USDI</small><b>${fmt(s.usdi)}</b></div></div><div class="item">Conversão de demonstração <strong>1 USDI = ${fmt(1/quote)} HC</strong></div><div class="actions"><button class="action" data-action="tohc">Trocar 1 USDI por ${fmt(1/quote)} HC</button><button class="action" data-action="tousdi">Trocar ${fmt(1/quote)} HC por 1 USDI</button></div><div class="notice">Nenhuma conversão envia transações à blockchain.</div>`],
wallet:['Carteira',()=>`<p class="muted">Sua carteira interna da demonstração.</p><div class="stats"><div class="stat"><small>Créditos HC de teste</small><b>${fmt(s.hc)} HC</b></div><div class="stat"><small>USDI</small><b>${fmt(s.usdi)}</b></div></div><div class="actions"><button class="action" data-open="crypto">Abrir exchange</button></div>`],
profile:['Perfil do CyberPunk',()=>`<div class="item">🧑🏻‍💻 HeronSeibel <strong>CyberPunk Level ${s.level}</strong></div><div class="progress"><i style="width:${Math.min(100,s.xp/100)}%"></i></div><p class="muted">${fmt(s.xp)} / 10.000 XP para o próximo marco de nível.</p><div class="stats"><div class="stat"><small>Evento comunitário</small><b>Em preparação</b></div><div class="stat"><small>Equipe</small><b>${s.workers}</b></div></div>`],
inventory:['Equipe',()=>`<div class="item">🧰 Kits de ferramentas <strong>${s.gear}</strong></div><div class="item">🖥️ Servidores <strong>${s.servers}</strong></div><div class="item">📦 Caixas abertas <strong>${s.boxes||0}</strong></div><div class="item">🧑‍💻 CyberPunks recrutados <strong>${s.workers}</strong></div>`],
properties:['Propriedades',()=>`<p class="muted">Expanda seu império com espaços de trabalho, laboratórios e infraestrutura.</p><div class="item">🏢 Base principal <strong>Adquirida</strong></div><div class="item">🧪 Laboratório adicional <strong>${s.properties>1?'Adquirido':'Disponível'}</strong></div><div class="actions"><button class="action" data-action="property">Adquirir laboratório · 2.000 HC</button></div>`],
energy:['Energia',()=>`<p class="muted">Energia representa os pontos de ação disponíveis para atividades da cidade.</p><div class="stat"><small>Energia</small><b>${s.energy}%</b></div><div class="progress"><i style="width:${s.energy}%"></i></div><div class="actions"><button class="action" data-action="recharge">Recuperar energia · 100 HC</button></div>`],
evolution:['Evolução',()=>`<p class="muted">Treine para aumentar seu nível e desbloquear novas operações.</p><div class="stat"><small>Nível atual</small><b>${s.level}</b></div><div class="progress"><i style="width:${Math.min(100,s.xp/100)}%"></i></div><div class="actions"><button class="action" data-action="train">Treinar CyberPunk · 300 HC</button></div>`],
ranking:['Jogadores da Cidade',()=>'<div id="hcOnlineList"><p>Consultando jogadores conectados...</p></div><p class="muted">Presença em tempo real · classificação econômica on-chain ainda não disponível.</p>'],
clan:['Clã',()=>`<p class="muted">Monte uma equipe e participe de desafios cooperativos.</p><div class="item">Clã atual <strong>${s.clan?'Neon Crew':'Sem clã'}</strong></div><div class="actions"><button class="action" data-action="clan">Criar clã · 1.000 HC</button></div>`],
friends:['Amigos',()=>`<p class="muted">Sua lista de contatos da cidade.</p><div class="item">CyberGirl <strong>Online</strong></div><div class="item">DarkNet <strong>Online</strong></div><div class="item">ZeroTrace <strong>Ausente</strong></div>`],
events:['Eventos',()=>`<div class="item">🎁 Primeiro acesso <strong>Disponível</strong></div><div class="item">🏆 Desafio de programação <strong>Em breve</strong></div><div class="item">🌐 Festival Cyberpunk <strong>Em breve</strong></div>`],
settings:['Opções',()=>`<p class="muted">Configurações locais da demonstração.</p><div class="actions"><button class="action" data-action="reset">Reiniciar progresso local</button></div>`]
};
data.team=['Afiliados',()=>'<p>O módulo de afiliados ainda não foi carregado. Atualize a página (Ctrl + F5) e tente novamente.</p>'];
const tradingMoney = new Intl.NumberFormat('pt-BR', {maximumFractionDigits:12});
const tradingDemoMoney = new Intl.NumberFormat('pt-BR', {minimumFractionDigits:2,maximumFractionDigits:2});
const tradingCardLimit = 5;
const tradingDemoRoutes = [
  {asset:'SOL',from:'Solana',to:'BNB Chain',buy:'Raydium',sell:'PancakeSwap',currency:'USDT'},
  {asset:'ETH',from:'Ethereum',to:'Base',buy:'Uniswap',sell:'Aerodrome',currency:'USDC'},
  {asset:'ETH',from:'Base',to:'Arbitrum',buy:'Aerodrome',sell:'Uniswap',currency:'USDC'},
  {asset:'SOL',from:'Solana',to:'Base',buy:'Orca',sell:'PancakeSwap',currency:'USDC'},
  {asset:'WETH',from:'Arbitrum',to:'Optimism',buy:'Camelot',sell:'Velodrome',currency:'USDC'},
  {asset:'ETH',from:'BNB Chain',to:'Ethereum',buy:'PancakeSwap',sell:'Uniswap',currency:'USDT'},
  {asset:'cbBTC',from:'Base',to:'Arbitrum',buy:'Uniswap',sell:'Curve',currency:'USDC'},
  {asset:'ETH',from:'Arbitrum',to:'Base',buy:'SushiSwap',sell:'PancakeSwap',currency:'USDC'}
];

// Time slots keep the fictional feed consistent across refreshes.
function tradingDemoRound(slot) {
  const mix = Math.imul(slot ^ (slot >>> 16), 0x45d9f3b) >>> 0;
  const route = tradingDemoRoutes[(mix % (tradingDemoRoutes.length / 2)) * 2 + slot % 2];
  const startsAt = slot * 60000 + (mix % 18000);
  const endsAt = startsAt + 105000 + ((mix >>> 9) % 121000);
  const capital = 25000 + (mix % 16) * 5000;
  const costs = Math.round(capital * (25 + (mix % 61)) / 10000) + 50;
  const profit = Math.round(capital * (18 + ((mix >>> 11) % 63)) / 10000);
  return {slot,route,startsAt,endsAt,capital,costs,profit};
}

function activeTradingDemos(now,limit) {
  const slot = Math.floor(now / 60000);
  return Array.from({length:tradingCardLimit},(_,index)=>tradingDemoRound(slot-index))
    .filter(({startsAt,endsAt})=>startsAt<=now&&now<endsAt)
    .slice(0,limit);
}

let tradingTimer;

data.trading = ['Cyber Trading Center', () => `
  <section class="cc-trading" aria-label="Cyber Trading Center">
    <header class="cc-trading-hero">
      <span class="cc-trading-tag">Cotações reais · Monitoramento ao vivo</span>
      <h2>Arbitragem em tempo real</h2>
      <p>Pares diretos em SOL, cbBTC e WETH · USDC e USDT</p>
    </header>
    <div class="cc-trading-feed">
      <h3>Oportunidades na Solana</h3>
      <small class="cc-trading-coverage" data-trading-coverage hidden></small>
      <p data-trading-status role="status">Conectando ao monitor…</p>
      <div class="cc-trading-cards"></div>
      <template>
      <article class="cc-trading-opportunity">
        <p class="cc-trading-pair" data-trading-pair></p>
        <div class="cc-trading-route">
          <strong data-trading-buy></strong><span aria-label="para">→</span><strong data-trading-sell></strong>
        </div>
        <dl>
          <div><dt>Capital de referência</dt><dd data-trading-capital></dd></div>
          <div><dt>Margem estimada</dt><dd data-trading-margin></dd></div>
        </dl>
        <div class="cc-trading-expiry">Validade da cotação<progress max="3000" aria-label="Validade da cotação"></progress></div>
      </article>
      </template>
    </div>
    <section class="cc-trading-feed">
      <h3>Oportunidades multichain</h3>
      <small class="cc-trading-coverage">Cotações reais · DEXs em várias redes, com ponte nas rotas entre redes</small>
      <p data-trading-cross-status role="status">Buscando oportunidades…</p>
      <div class="cc-trading-cards" data-trading-cross-cards></div>
      <template data-trading-cross-template>
        <article class="cc-trading-opportunity">
          <p class="cc-trading-pair" data-cross-token></p>
          <strong class="cc-trading-route" data-cross-networks></strong>
          <div class="cc-trading-expiry" data-cross-providers></div>
          <dl>
            <div><dt>Capital de referência</dt><dd data-cross-capital></dd></div>
            <div><dt>Margem líquida estimada</dt><dd data-trading-margin></dd></div>
          </dl>
          <div class="cc-trading-expiry">Validade da cotação<progress max="20000" aria-label="Validade da cotação multichain"></progress></div>
        </article>
      </template>
    </section>
    <section class="cc-trading-feed cc-trading-demo" data-trading-demo-section hidden>
      <h3>Arbitragem multichain</h3>
      <small class="cc-trading-coverage">Buscando oportunidades…</small>
      <div class="cc-trading-cards" data-trading-demo-cards></div>
      <template data-trading-demo-template>
        <article class="cc-trading-opportunity">
          <p class="cc-trading-pair" data-demo-pair></p>
          <strong class="cc-trading-route" data-demo-networks></strong>
          <div class="cc-trading-expiry" data-demo-dexes></div>
          <dl>
            <div><dt>Capital</dt><dd data-demo-capital></dd></div>
            <div><dt>Custos</dt><dd data-demo-costs></dd></div>
            <div><dt>Lucro</dt><dd data-trading-margin></dd></div>
          </dl>
          <small class="cc-trading-coverage" style="font-weight:700">DevNet</small>
        </article>
      </template>
    </section>
    <dl class="cc-trading-metrics">
      <div><dt>Operações reais</dt><dd>0</dd></div>
      <div><dt>Receita real para o jogo</dt><dd>US$ 0,00</dd></div>
    </dl>
  </section>`];

function rankTradingCards(state, started, now) {
  const quoteGroups = [
    {kind:'solana', opportunities:state.opportunities ?? []},
    {kind:'multichain', opportunities:state.multichain?.opportunities ?? []}
  ];
  const offers = quoteGroups.flatMap(({kind,opportunities}) => opportunities.flatMap(opportunity => {
    const expiresAt = started + opportunity.remainingMs;
    const margin = Number(opportunity.estimatedNetAtomic) / Number(opportunity.notionalAtomic);
    return expiresAt > now && Number.isFinite(margin) && margin > 0 && Number(opportunity.notionalAtomic) > 0
      ? [{kind,opportunity,expiresAt,margin}] : [];
  }));
  offers.sort((a,b)=>b.margin-a.margin);
  return {
    solana:offers.some(({kind})=>kind==='solana'),
    multichain:offers.some(({kind})=>kind==='multichain'),
    top:offers.slice(0,tradingCardLimit)
  };
}

function tradingDemoFeed(panel) {
  const section = panel.querySelector('[data-trading-demo-section]');
  const list = section.querySelector('[data-trading-demo-cards]');
  const template = section.querySelector('[data-trading-demo-template]');
  let displayed = new Map();
  let lastSecond;
  let lastLimit;

  return limit => {
    const now = Date.now();
    const second = Math.floor(now/1000);
    if (second === lastSecond && limit === lastLimit) return;
    lastSecond = second;
    lastLimit = limit;
    const active = activeTradingDemos(now,limit);
    const next = new Map();
    for (const demo of active) {
      const {slot,route,capital,costs,profit} = demo;
      let card = displayed.get(slot);
      if (!card) {
        card = template.content.firstElementChild.cloneNode(true);
        const amount = cents => tradingDemoMoney.format(cents/100) + ' ' + route.currency;
        card.querySelector('[data-demo-pair]').textContent = route.currency + ' → ' + route.asset + ' → ' + route.currency;
        card.querySelector('[data-demo-networks]').textContent = route.from + ' → ' + route.to;
        card.querySelector('[data-demo-dexes]').textContent = route.buy + ' → ponte → ' + route.sell;
        card.querySelector('[data-demo-capital]').textContent = amount(capital);
        card.querySelector('[data-demo-costs]').textContent = amount(costs);
        card.querySelector('[data-trading-margin]').textContent = '+' + amount(profit);
      }
      next.set(slot,card);
    }
    if (next.size !== displayed.size || [...next.keys()].some(slot=>!displayed.has(slot))) {
      list.replaceChildren(...next.values());
    }
    displayed = next;
    section.hidden = !next.size;
  };
}

function startTradingPanel(panel) {
  const drawDemos = tradingDemoFeed(panel);
  const status = panel.querySelector('[data-trading-status]');
  const list = panel.querySelector('.cc-trading-cards');
  const coverage = panel.querySelector('[data-trading-coverage]');
  const template = panel.querySelector('template');
  const crossStatus = panel.querySelector('[data-trading-cross-status]');
  const crossList = panel.querySelector('[data-trading-cross-cards]');
  const crossTemplate = panel.querySelector('[data-trading-cross-template]');
  const isOpen = () => !modal.hidden && panel.isConnected;
  let animation;
  let cards = [];
  let crossCards = [];
  let healthy = false;

  function display(now) {
    if (!isOpen()) return;
    const update = ({card,progress,expiresAt}) => {
      const remaining = expiresAt - now;
      if (remaining <= 0) {
        card.remove();
        return false;
      }
      progress.value = remaining;
      return true;
    };
    const hadSolana = cards.length > 0;
    const hadMultichain = crossCards.length > 0;
    cards = cards.filter(update);
    crossCards = crossCards.filter(update);
    if (hadSolana && !cards.length && healthy) status.textContent = 'Cotação expirada. Aguardando nova oportunidade.';
    if (hadMultichain && !crossCards.length) crossStatus.textContent = 'Cotação expirada. Aguardando nova oportunidade.';
    status.hidden = cards.length > 0;
    crossStatus.hidden = crossCards.length > 0;
    drawDemos(cards.length || crossCards.length ? 0 : tradingCardLimit);
    if (cards.length || crossCards.length) animation = requestAnimationFrame(display);

  }

  async function refresh() {
    if (!isOpen()) return;
    const started = performance.now();
    let retryMs = 1000;
    try {
      const response = await fetch('/api/trading-status', {
        cache:'no-store', signal:AbortSignal.timeout(2500)
      });
      const state = await response.json();
      if (!response.ok) throw new Error(state.error);
      if (!isOpen()) return;
      healthy = state.healthy;
      coverage.hidden = !state.catalogueRoutes;
      coverage.textContent = tradingMoney.format(state.catalogueRoutes) + ' rotas no catálogo de varredura';
      const ranked = rankTradingCards(state, started, performance.now());
      cards = ranked.top.filter(({kind})=>kind==='solana').map(({opportunity,expiresAt}) => {
        const card = template.content.firstElementChild.cloneNode(true);
        card.querySelector('[data-trading-pair]').textContent = opportunity.symbol + '/' + opportunity.currency;
        card.querySelector('[data-trading-buy]').textContent = opportunity.buyDex;
        card.querySelector('[data-trading-sell]').textContent = opportunity.sellDex;
        card.querySelector('[data-trading-capital]').textContent = tradingMoney.format(Number(opportunity.notionalAtomic) / 10**(opportunity.decimals ?? 6)) + ' ' + opportunity.currency;
        card.querySelector('[data-trading-margin]').textContent = '+' + tradingMoney.format(Number(opportunity.estimatedNetAtomic) / 10**(opportunity.decimals ?? 6)) + ' ' + opportunity.currency;
        return {card,progress:card.querySelector('progress'),expiresAt};
      });
      list.replaceChildren(...cards.map(({card}) => card));
      const multichain = state.multichain;
      crossCards = ranked.top.filter(({kind})=>kind==='multichain').map(({opportunity,expiresAt}) => {
        const card = crossTemplate.content.firstElementChild.cloneNode(true);
        card.querySelector('[data-cross-token]').textContent = 'USDC → ' + opportunity.symbol + ' → USDC';
        card.querySelector('[data-cross-networks]').textContent = opportunity.fromNetwork === opportunity.toNetwork ? opportunity.fromNetwork : opportunity.fromNetwork + ' ↔ ' + opportunity.toNetwork;
        card.querySelector('[data-cross-providers]').textContent = 'DEXs: ' + opportunity.dexes.join(', ') + (opportunity.bridges.length ? ' · Pontes: ' + opportunity.bridges.join(', ') : '');
        card.querySelector('[data-cross-capital]').textContent = tradingMoney.format(Number(opportunity.notionalAtomic)/1e6) + ' USDC';
        card.querySelector('[data-trading-margin]').textContent = '+' + tradingMoney.format(Number(opportunity.estimatedNetAtomic)/1e6) + ' USDC';
        return {card,progress:card.querySelector('progress'),expiresAt};
      });
      crossList.replaceChildren(...crossCards.map(({card}) => card));
      crossStatus.textContent = multichain?.networks
        ? tradingMoney.format(multichain.networks) + ' redes no catálogo · ' + tradingMoney.format(multichain.quoted) +
          ' idas e voltas cotadas · ' + tradingMoney.format(multichain.compared) +
          ' combinações entre DEXs · ' + (multichain.rateLimited
            ? 'Provedor limitou as consultas. Aguardando nova cotação.' : ranked.multichain
              ? 'As cinco melhores margens aparecem no painel.' : 'Sem margem suficiente agora')
        : 'Aguardando o catálogo de redes.';
      status.textContent = ranked.solana
        ? 'O painel destaca até cinco oportunidades.'
        : healthy ? 'Nenhuma oportunidade válida agora.' : 'Aguardando cotações válidas.';
    } catch (error) {
      if (!isOpen()) return;
      retryMs = 3000;
      crossStatus.textContent = 'Aguardando conexão com o monitor multichain.';
      coverage.hidden = true;
      healthy = false;
      status.textContent = error.message === 'monitor_not_configured'
        ? 'Aguardando a ativação do monitor de cotações.'
        : 'Monitor de cotações indisponível. Tentando reconectar…';
    }
    cancelAnimationFrame(animation);
    display(performance.now());
    if (isOpen()) tradingTimer = setTimeout(refresh, Math.max(0, retryMs - (performance.now() - started)));
  }

  display(performance.now());
  refresh();
}
const panelDesign={"trading":["CYBER TRADING CENTER","Central de arbitragem automatizada"],"crypto":["EXCHANGE","Conversão de ativos"],"exchange":["EXCHANGE","Conversão de ativos"],"custody":["CARTEIRA INTERNA","Depósito e saque"],"liquidity":["LIQUIDEZ","Administração de pools"],"market":["CAIXAS","CyberPunks e laptops"],"inventory":["EQUIPE","Seus CyberPunks e equipamentos"],"servers":["MINERAÇÃO","Produção de HC"],"properties":["BASE DE OPERAÇÕES","Sua equipe de CyberPunks"],"shop":["LOJA","Equipamentos e infraestrutura"],"premium":["PREMIUM","Itens e melhorias"],"wallet":["CARTEIRA","Conexão e saldo Solana"],"profile":["PERFIL","Meus CyberPunks"],"team":["AFILIADOS","Indicações e comissões"],"referrals":["AFILIADOS","Convites e comissões"],"missions":["MISSÕES","Operações comunitárias"],"lab":["TECNOLOGIA","Pesquisa e desenvolvimento"],"ranking":["RANKING","Classificação e conquistas"],"clan":["CLÃ","Comunidade"],"arena":["ARENA PvP","Terminal de combate"],"admin":["ADMINISTRAÇÃO","Controles da economia"],"chain":["PROGRESSO","Conta Solana Devnet"],"energy":["ENERGIA","Gerenciamento de recursos"],"evolution":["EVOLUÇÃO","Melhorias e progressão"],"friends":["AMIGOS","Rede de jogadores"],"city":["CIDADE","Central de operações"]};
function panelHeading(key){const info=panelDesign[key];if(!info)return '';return '<header class="terminal-heading"><div><small>CYBERCITY / '+info[0]+'</small><h2>'+info[1]+'</h2></div><span class="terminal-network">● DEVNET</span></header>';}
function openPanel(key,note=''){clearTimeout(tradingTimer);settleMining();const d=data[key]||data.city;$('modalTitle').textContent=d[0];body.dataset.panel=key;body.innerHTML=(key==='trading'?'':panelHeading(key))+d[1]()+(["market","crypto","servers","shop","properties","energy","evolution","clan","missions","inventory"].includes(key)?`<div class="notice">Economia Devnet: caixas têm taxa de 2% incluída no preço; DEX cobra 2% por pool; saques e colheita têm taxa descontada. Compras premium têm taxa adicional. Nenhum token de teste tem valor garantido.</div>`:"")+`<div class="actions"><button class="action" id="back">Voltar à cidade</button></div>`+(note?`<div class="notice">${note}</div>`:'');modal.hidden=false;if(key==='trading')startTradingPanel(body.querySelector('.cc-trading'));body.querySelector('#back').onclick=()=>modal.hidden=true;body.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>openPanel(b.dataset.open));body.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>act(b.dataset.action));}
function toast(msg){$('toast').textContent='● '+msg;setTimeout(()=>$('toast').textContent='● SISTEMA CONECTADO · CIDADE ONLINE',2400);}
// Local demonstration only; never used as evidence of on-chain funds.
const fee2=n=>n*0.02, total2=n=>n+fee2(n);
function recordFee(currency,n){s.demoFees=s.demoFees||{hc:0,usdi:0};s.demoFees[currency]=(Number(s.demoFees[currency])||0)+n;}
function debit2(currency,n){s[currency]-=total2(n);recordFee(currency,fee2(n));}
function credit2(currency,n){s[currency]+=n-fee2(n);recordFee(currency,fee2(n));}
function feeConfirm(a){const prices={research:['hc',500],server:['hc',1000],gear:['hc',500],box:['usdi',1],tohc:['usdi',1],tousdi:['hc',1/quote],property:['hc',2000],recharge:['hc',100],train:['hc',300],clan:['hc',1000],'laptop-usdi':['usdi',boxPrice()],'laptop-hc':['hc',25000]};const q=prices[a];if(q)return confirm(`Simulação: ${fmt(q[1])} ${q[0].toUpperCase()} + 2% (${fmt(fee2(q[1]))}) = ${fmt(total2(q[1]))}. Confirmar?`);if(a==='harvest'&&s.pendingHC>0)return confirm(`Colheita: ${harvestFmt(s.pendingHC)} HC brutos; taxa 2%; líquido ${harvestFmt(s.pendingHC*.98)} HC.`);return true;}
function act(a){settleMining();if(!feeConfirm(a))return;if(laptopAction(a))return;let msg='Ação concluída.';switch(a){
case'mission':msg='As missões antigas foram encerradas. Conheça a Operação Gênesis na Central de Missões.';break;
case'research':if(s.hc>=total2(500)){debit2("hc",500);s.gear++;msg='Nova tecnologia desbloqueada.'}else msg='HC insuficiente.';break;
case'harvest':{const amount=s.pendingHC;s.pendingHC=0;credit2("hc",amount);msg=amount>0?'Colheita concluída: '+harvestFmt(amount*.98)+' HC líquidos adicionados ao saldo.':'Nenhum rendimento disponível.';break;}
case'server':if(s.hc>=total2(1000)){debit2("hc",1000);s.servers++;msg='Servidor instalado.'}else msg='HC insuficiente.';break;
case'gear':if(s.hc>=total2(500)){debit2("hc",500);s.gear++;msg='Kit adicionado aos equipamentos da equipe.'}else msg='HC insuficiente.';break;
case'box':if(s.usdi>=total2(1)){debit2("usdi",1);s.boxes=(s.boxes||0)+1;s.hackersPurchased=(Number(s.hackersPurchased)||0)+1;s.workers=s.hackersPurchased;s.hackerRarities.push(rollHacker());addCitizen();msg='Caixa aberta: novo CyberPunk disponível!'}else msg='USDI insuficiente.';break;
case'recruit':msg='Adquira uma caixa para desbloquear um hacker.';break;
case'tohc':if(s.usdi>=total2(1)){debit2("usdi",1);s.hc+=1/quote;msg='Conversão demonstrativa concluída.'}else msg='USDI insuficiente.';break;
case'tousdi':if(s.hc>=total2(1/quote)){debit2("hc",1/quote);s.usdi+=1;msg='Conversão demonstrativa concluída.'}else msg='HC insuficiente.';break;
case'property':if(s.hc>=total2(2000)){debit2("hc",2000);s.properties++;msg='Novo laboratório adquirido.'}else msg='HC insuficiente.';break;
case'recharge':if(s.hc>=total2(100)&&s.energy<100){debit2("hc",100);s.energy=100;msg='Energia restaurada.'}else msg='Confira o saldo e a energia.';break;
case'train':if(s.hc>=total2(300)){debit2("hc",300);s.xp+=200;if(s.xp>=10000){s.level++;s.xp-=10000;}msg='Treinamento concluído. XP aumentado.'}else msg='HC insuficiente.';break;
case'clan':if(!s.clan&&s.hc>=total2(1000)){s.clan=true;debit2("hc",1000);msg='Clã de demonstração criado!'}else msg='HC insuficiente.';break;
case'reset':if(confirm('Reiniciar todo o progresso salvo neste navegador?')){localStorage.removeItem('hacker-city-devnet-v20');location.reload();}return;
}refresh();openPanel(actionPanel(a),msg);toast(msg);}
function actionPanel(a){return ({harvest:'servers',mission:'missions',research:'lab',server:'servers',gear:'shop',box:'market',recruit:'market',tohc:'crypto',tousdi:'crypto',property:'properties',recharge:'energy',train:'evolution',clan:'clan'})[a]||'city';}

// Coordinates traced in the approved concept image, then converted to cropped map.
const cv=([x,y])=>[x/1000*100,y/610*100];
const nodes=[[405,356],[365,351],[320,337],[286,319],[263,299],[257,280],[270,260],[300,241],[337,227],[380,220],[425,219],[470,225],[510,239],[546,256],[575,280],[581,299],[565,321],[535,340],[500,352],[455,357],[205,292],[170,305],[110,326],[217,238],[243,230],[350,211],[375,202],[530,211],[550,210],[650,236],[671,235],[740,277],[775,270],[860,330],[890,338],[425,398],[410,410],[300,383],[260,378],[550,400],[585,414],[690,390],[710,386],
// Accessible southern boulevard: use the existing sidewalk artwork, not traffic lanes.
[435,411],[446,435],[461,470],[478,500],[495,535],[514,570],[533,598],
[568,407],[575,425],[598,458],[625,493],[652,525],[677,559],[699,593],
// Technology access: pedestrian route alongside the Exchange side lane.
[475,215],[484,202],[484,186],[480,171],[470,157],[459,145],[459,133],[469,124],[482,119],[495,119],[510,120],
// Clan approach: follow the left-side sidewalk around Trading to the rear building.
[197,244],[166,239],[137,227],[105,213],[80,194],[58,178],[57,163],[71,156],[91,149],[112,145]].map(cv);
const edges=[];function chain(...ids){for(let i=1;i<ids.length;i++)edges.push([ids[i-1],ids[i]]);}chain(0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0);chain(4,20,21,22);chain(6,23,24);chain(8,25,26);chain(12,27,28);chain(13,29,30);chain(30,31,32);chain(31,33,34);chain(0,35,36,37,38);chain(18,39,40,41,42);chain(35,43,44,45,46,47,48,49);chain(39,50,51,52,53,54,55,56);chain(11,57,58,59,60,61,62,63,64,65,66,67);chain(23,68,69,70,71,72,73,74,75,76,77);
const destinations={clan:77,market:24,shop:32,lab:67,servers:26,crypto:28,profile:30,team:30,inventory:34,hq:0,missions:38,properties:42,ranking:22,arena:30};
function distance(a,b){return Math.hypot((a[0]-b[0])*1416/864,a[1]-b[1]);}
function nearest(p){return nodes.reduce((best,n,i)=>distance(p,n)<distance(p,nodes[best])?i:best,0);}
function route(start,end){let d=nodes.map(()=>Infinity),prev=[],todo=new Set(nodes.map((_,i)=>i));d[start]=0;while(todo.size){let u=[...todo].reduce((a,b)=>d[a]<d[b]?a:b);todo.delete(u);if(u===end)break;for(let [a,b] of edges){let v=a===u?b:b===u?a:-1;if(!todo.has(v))continue;let nd=d[u]+distance(nodes[u],nodes[v]);if(nd<d[v]){d[v]=nd;prev[v]=u;}}}let out=[end];while(out[0]!==start){if(prev[out[0]]===undefined)return [];out.unshift(prev[out[0]]);}return out.map(i=>nodes[i]);}
const actors=[];let selected=null;const city=$('city'),vp=$('viewport');let zoom=1,camX=0,camY=0,following=false;
function cameraBounds(vw,vh,z,x,y){const w=Math.max(vw,1600)*z,h=w*864/1416;return {w,h,x:Math.min(0,Math.max(vw-w,x)),y:Math.min(0,Math.max(vh-h,y))};}
function camera(vw=vp.clientWidth,vh=vp.clientHeight){const b=cameraBounds(vw,vh,zoom,camX,camY);camX=b.x;camY=b.y;for(const [key,value] of [['left',camX],['top',camY],['width',b.w]]){const px=value+'px';if(city.style[key]!==px)city.style[key]=px;}}
function changeZoom(z){let old=zoom;zoom=Math.max(1,Math.min(Math.max(1,Math.min(1.65,4248/(Math.max(vp.clientWidth,1600)*Math.min(devicePixelRatio||1,2)))),z));camX=(camX-vp.clientWidth/2)*zoom/old+vp.clientWidth/2;camY=(camY-vp.clientHeight/2)*zoom/old+vp.clientHeight/2;camera();}
$('zoomIn').onclick=()=>changeZoom(zoom+.25);$('zoomOut').onclick=()=>changeZoom(zoom-.25);$('follow').onclick=()=>{following=!following;$('follow').textContent=following?'Parar de seguir':'Seguir CyberPunk';};vp.addEventListener('wheel',e=>{e.preventDefault();changeZoom(zoom+(e.deltaY<0?.15:-.15));},{passive:false});window.addEventListener('resize',()=>camera());
function spawn(vehicle,index){let el=document.createElement('div'),img=document.createElement('img');el.className='original-actor '+(vehicle?'original-vehicle':'original-person');el.append(img);$('citizens').append(el);let a={el,img,vehicle,index,pos:[...nodes[6]],queue:[],dir:1,speed:0,phase:0};actors.push(a);return a;}
function select(a){if(selected&&selected!==a)selected.arrival=null;selected?.el.classList.remove('selected-hacker');selected=a;a.el.classList.add('selected-hacker');}
function addCitizen(){let a=spawn(false,actors.filter(a=>!a.vehicle).length);a.pos=[...nodes[6+a.index%3]];a.el.style.pointerEvents='auto';a.el.tabIndex=0;a.el.onclick=e=>{e.stopPropagation();select(a);};a.el.onkeydown=e=>{if(e.key==='Enter')select(a);};select(a);}
for(let i=0;i<s.workers;i++)addCitizen();
function go(end){if(!selected)return;let a=selected;for(const b of actors)if(!b.vehicle)b.arrival=null;let best=null;for(const [u,v] of edges){const A=nodes[u],B=nodes[v],dx=B[0]-A[0],dy=B[1]-A[1],t=Math.max(0,Math.min(1,((a.pos[0]-A[0])*dx+(a.pos[1]-A[1])*dy)/(dx*dx+dy*dy)));const q=[A[0]+t*dx,A[1]+t*dy],err=distance(a.pos,q);if(!best||err<best.err)best={u,v,err};}const options=[best.u,best.v].map(i=>route(i,end)).filter(r=>r.length);const cost=r=>distance(a.pos,r[0])+r.slice(1).reduce((sum,p,i)=>sum+distance(r[i],p),0);options.sort((a,b)=>cost(a)-cost(b));a.queue=options[0]||[];a.arrival=null;}
function travel(key){if(!data[key])key='inventory';if(key==='clan'&&selected){go(destinations.clan);if(selected.queue.length){selected.arrival='clan';return;}}openPanel(key);if(selected&&key!=='clan')go(destinations[key]??6);}
let drag=null;vp.addEventListener('pointerdown',e=>{if(e.target.closest('button,.original-person'))return;drag={x:e.clientX,y:e.clientY,cx:camX,cy:camY,moved:false};vp.setPointerCapture(e.pointerId);});vp.addEventListener('pointermove',e=>{if(!drag)return;let dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.hypot(dx,dy)>5)drag.moved=true;if(drag.moved){following=false;camX=drag.cx+dx;camY=drag.cy+dy;camera();}});vp.addEventListener('pointerup',e=>{if(!drag)return;if(!drag.moved){let r=city.getBoundingClientRect();go(nearest([(e.clientX-r.left)/r.width*100,(e.clientY-r.top)/r.height*100]));}drag=null;});vp.addEventListener('pointercancel',()=>drag=null);
window.addEventListener('keydown',e=>{if(!selected||!modal.hidden||e.target.matches('input,textarea,button'))return;let v={w:[0,-1],a:[-1,0],s:[0,1],d:[1,0]}[e.key.toLowerCase()];if(!v)return;e.preventDefault();let n=nearest(selected.pos),adj=edges.filter(x=>x.includes(n)).map(x=>x[0]===n?x[1]:x[0]);let score=i=>{let dx=nodes[i][0]-nodes[n][0],dy=nodes[i][1]-nodes[n][1];return (dx*v[0]+dy*v[1])/Math.hypot(dx,dy);};adj.sort((a,b)=>score(b)-score(a));if(adj.length&&score(adj[0])>0)go(adj[0]);});
// Open route, entering and leaving the southern avenue on separate lanes.
const anchors=[[924.2618,946.4083],[862.4727,849.8361],[817.4182,779.0164],[772.3636,708.1967],[731.1709,650.2534],[710.5745,610.3368],[709.2873,584.5842],[727.3091,558.1192],[767.7891,527.7914],[809.5564,497.1759],[846.4618,464.9851],[872.7818,433.7943],[882.08,404.8912],[871.4945,377.2757],[847.4618,355.0984],[813.4182,334.4963],[770.3636,317.7571],[720.8727,305.8808],[669.3818,300.4426],[617.8909,299.155],[566.4,303.0179],[513.9091,312.3189],[462.7055,325.4829],[415.6509,344.7973],[366.1709,367.9747],[326.2764,394.0149],[325.76,415.72],[351.416,443.04],[398.728,473.192],[457.368,496.68],[516.84,516.92],[573.48,531.08],[616.96,542.992],[638.2,570.064],[664.104,618.792],[693.84,671.184],[736.32,740.568],[778.8,814.2],[835.44,913.32],[877.92,962.88]];
const ring=[anchors[0].map((v,k)=>v/(k?8.64:14.16))];for(let i=1;i<anchors.length-1;i++){let a=anchors[i-1],b=anchors[i],c=anchors[i+1];let u=b.map((v,k)=>v+(a[k]-v)*.16),w=b.map((v,k)=>v+(c[k]-v)*.16);for(let j=0;j<=8;j++){let t=j/8;ring.push(u.map((v,k)=>((1-t)**2*v+2*t*(1-t)*b[k]+t*t*w[k])/(k?8.64:14.16)));}}ring.push(anchors.at(-1).map((v,k)=>v/(k?8.64:14.16)));
function routeLength(r){return r.slice(1).reduce((sum,p,i)=>sum+distance(p,r[i]),0);}
// Cache arc length once: every car and crossing probe uses a binary search, not a full route scan.
const laneLengths=ring.map((p,i)=>i?distance(ring[i-1],p):0);
const laneEnds=[0];for(let i=1;i<ring.length;i++)laneEnds.push(laneEnds[i-1]+laneLengths[i]);
const lap=laneEnds.at(-1);
function laneAt(a,d){
 d=Math.max(0,Math.min(lap,d));let lo=1,hi=ring.length-1;
 while(lo<hi){const mid=(lo+hi)>>1;if(laneEnds[mid]<d)lo=mid+1;else hi=mid;}
 const p=ring[lo-1],q=ring[lo],t=laneLengths[lo]?(d-laneEnds[lo-1])/laneLengths[lo]:0;
 return [p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t];
}
// Look ahead along the actual lane, not a straight line through the plaza.
function crossingDistance(a){
  const radius=a.index===2?3.8:5.3,speed=Math.max(a.speed,4);
  const origin=laneAt(a,a.progress),maxTravel=18*7/speed;
  const people=[];
  for(const b of actors){
    if(b.vehicle)continue;
    const pos=b.pos,q=b.queue[0],len=q?distance(pos,q):0;
    // Triangle inequality: a distant pedestrian cannot reach this look-ahead zone.
    if(distance(origin,pos)>18+radius+Math.min(len,maxTravel))continue;
    people.push({x:pos[0],y:pos[1],dx:q?q[0]-pos[0]:0,dy:q?q[1]-pos[1]:0,len});
  }
  if(!people.length)return Infinity;
  const aspect=1416/864,limit=radius*radius;
  for(let d=0;d<=18;d+=.35){
    const p=laneAt(a,a.progress+d),travel=d*7/speed;
    for(const b of people){
      const dx=(p[0]-b.x)*aspect,dy=p[1]-b.y;
      if(dx*dx+dy*dy<limit)return d;
      if(b.len>0){const f=Math.min(1,travel/b.len),x=dx-b.dx*f*aspect,y=dy-b.dy*f;if(x*x+y*y<limit)return d;}
    }
  }
  return Infinity;
}
// Preload directional PNGs; never generate 3D meshes inside the animation loop.
let traffic=true;[2,0,2].forEach((type,j)=>{let a=spawn(true,type);a.paint=0;a.lap=lap;a.progress=-j*22;});
const trafficFrames=Object.fromEntries(['bike','car'].map(type=>[type,Array.from({length:32},(_,frame)=>{const img=new Image();img.decoding='async';img.onerror=()=>{img.onerror=null;img.src=`assets/sprites/3d-${type}-0-${frame}.png`;};img.src=`assets/sprites/premium-${type}-${frame}.png`;if(img.decode)img.decode().catch(()=>{});return img;})]));
// Foreground vegetation cutouts, sampled from the original scene.
const trees=[
{base:281,poly:[[271, 260], [276, 255], [284, 255], [290, 261], [288, 267], [282, 269], [282, 281], [278, 281], [278, 269], [271, 267]]},
{base:255,poly:[[297, 234], [302, 229], [310, 229], [316, 235], [314, 241], [308, 243], [308, 255], [304, 255], [304, 243], [297, 241]]},
{base:264,poly:[[315, 243], [320, 238], [328, 238], [334, 244], [332, 250], [326, 252], [326, 264], [322, 264], [322, 252], [315, 250]]},
{base:248,poly:[[468, 227], [473, 222], [481, 222], [487, 228], [485, 234], [479, 236], [479, 248], [475, 248], [475, 236], [468, 234]]},
{base:266,poly:[[539, 245], [544, 240], [552, 240], [558, 246], [556, 252], [550, 254], [550, 266], [546, 266], [546, 254], [539, 252]]},
{base:285,poly:[[561, 264], [566, 259], [574, 259], [580, 265], [578, 271], [572, 273], [572, 285], [568, 285], [568, 273], [561, 271]]},
{base:350,poly:[[614, 329], [619, 324], [627, 324], [633, 330], [631, 336], [625, 338], [625, 350], [621, 350], [621, 338], [614, 336]]},
{base:405,poly:[[574, 384], [579, 379], [587, 379], [593, 385], [591, 391], [585, 393], [585, 405], [581, 405], [581, 393], [574, 391]]},
{base:416,poly:[[394, 395], [399, 390], [407, 390], [413, 396], [411, 402], [405, 404], [405, 416], [401, 416], [401, 404], [394, 402]]},
{base:378,poly:[[323, 357], [328, 352], [336, 352], [342, 358], [340, 364], [334, 366], [334, 378], [330, 378], [330, 366], [323, 364]]},
{base:363,poly:[[283, 342], [288, 337], [296, 337], [302, 343], [300, 349], [294, 351], [294, 363], [290, 363], [290, 351], [283, 349]]},
{base:357,poly:[[245, 336], [250, 331], [258, 331], [264, 337], [262, 343], [256, 345], [256, 357], [252, 357], [252, 345], [245, 343]]},
{base:465,poly:[[407, 444], [412, 439], [420, 439], [426, 445], [424, 451], [418, 453], [418, 465], [414, 465], [414, 453], [407, 451]]},
{base:439,poly:[[595, 418], [600, 413], [608, 413], [614, 419], [612, 425], [606, 427], [606, 439], [602, 439], [602, 427], [595, 425]]},
{base:353,poly:[[218,304],[225,300],[232,304],[239,307],[242,314],[235,314],[241,322],[232,320],[226,316],[228,329],[225,349],[220,351],[221,328],[218,317],[211,326],[209,320],[199,324],[204,315],[198,313],[209,307]]},
{base:344,poly:[[369,285],[379,287],[384,292],[390,296],[386,301],[379,302],[376,308],[371,306],[369,321],[366,337],[363,337],[365,309],[357,308],[350,304],[346,298],[350,293],[357,290]]},
{base:325,poly:[[525,275],[535,275],[544,280],[550,286],[547,291],[552,296],[544,300],[537,300],[533,306],[530,323],[526,323],[528,304],[518,303],[512,298],[505,295],[506,287],[514,281]]},
{base:258,poly:[[502,212],[511,214],[519,218],[524,224],[521,230],[515,234],[509,235],[506,255],[502,255],[503,236],[494,236],[488,232],[485,226],[490,219]]},
{base:251,poly:[[353,210],[361,211],[369,215],[374,222],[370,227],[363,230],[359,249],[355,249],[356,230],[348,229],[342,225],[341,219],[346,214]]}
];
const foliageMasks=[["tree-0.png", 27.04802259887006, 41.74382716049383, 2.024482109227872, 4.436728395061729, 461], ["tree-1.png", 29.66101694915254, 37.461419753086425, 2.0009416195856873, 4.4753086419753085, 418], ["tree-2.png", 31.45009416195857, 38.92746913580247, 2.024482109227872, 4.4753086419753085, 433], ["tree-3.png", 46.75141242937853, 36.30401234567901, 2.024482109227872, 4.4753086419753085, 407], ["tree-4.png", 53.86064030131826, 39.2746913580247, 2.0009416195856873, 4.436728395061729, 436], ["tree-5.png", 56.04990583804144, 42.3996913580247, 2.024482109227872, 4.436728395061729, 467], ["tree-6.png", 61.346516007532955, 53.04783950617284, 2.024482109227872, 4.436728395061729, 574], ["tree-7.png", 57.34463276836158, 62.03703703703704, 2.024482109227872, 4.4753086419753085, 664], ["tree-8.png", 39.35969868173258, 63.8503086419753, 2.0009416195856873, 4.4753086419753085, 682], ["tree-9.png", 32.250470809792844, 57.638888888888886, 2.024482109227872, 4.436728395061729, 620], ["tree-10.png", 28.24858757062147, 55.169753086419746, 2.024482109227872, 4.436728395061729, 595], ["tree-11.png", 24.458568738229754, 54.166666666666664, 2.0009416195856873, 4.4753086419753085, 585], ["tree-12.png", 40.654425612052734, 71.875, 2.024482109227872, 4.4753086419753085, 762], ["tree-13.png", 59.463276836158194, 67.63117283950618, 2.0009416195856873, 4.436728395061729, 720], ["tree-14.png", 19.750470809792844, 49.11265432098765, 4.519774011299435, 8.526234567901234, 579], ["tree-15.png", 34.55743879472693, 46.64351851851852, 4.519774011299435, 8.719135802469136, 564], ["tree-16.png", 50.4472693032015, 45.023148148148145, 4.825800376647834, 8.024691358024691, 533], ["tree-17.png", 48.44632768361582, 34.683641975308646, 4.025423728813559, 7.253086419753087, 423], ["tree-18.png", 34.06308851224105, 34.336419753086425, 3.4133709981167613, 6.597222222222222, 411]];
for(const [name,x,y,w,h,z] of foliageMasks){const el=document.createElement('img');el.className='foliage-mask';el.src='assets/occlusion/'+name;Object.assign(el.style,{left:x+'%',top:y+'%',width:w+'%',height:h+'%',zIndex:z});$('citizens').append(el);}

for(const [poly,base] of [[[[435.677,245.264],[452.606,228.153],[485.837,230.549],[496.496,241.157],[497.75,245.264],[490.226,250.739],[477.686,251.424],[471.416,245.948],[460.757,245.948],[454.487,254.161],[454.487,274.01],[462.011,279.485],[471.416,279.485],[477.686,272.641],[488.972,271.956],[497.75,278.8],[485.837,293.858],[450.725,295.911],[435.677,280.169]], 300], [[[374, 249], [375, 239], [386, 234], [399, 235], [409, 242], [412, 250], [403, 257], [396, 258], [395, 273], [391, 273], [391, 258], [380, 256]], 273], [[[534, 248], [539, 240], [551, 235], [563, 237], [573, 244], [578, 253], [568, 259], [557, 259], [556, 275], [552, 275], [552, 259], [540, 257]], 275]].slice(0,1)){const el=document.createElement("div");el.className="traffic-tree";el.style.clipPath="polygon("+poly.map(([x,y])=>`${x/11}% ${y/6.71}%`).join(",")+")";el.style.zIndex=Math.round(base/6.71*10);$("citizens").append(el);}

// 4.24: additional plaza vegetation silhouettes, sorted by trunk ground contact.
for(const [base,poly] of [[365, [[378, 329], [382, 320], [391, 315], [401, 316], [408, 311], [418, 315], [425, 320], [433, 326], [430, 334], [422, 338], [414, 345], [408, 344], [409, 365], [403, 365], [402, 345], [393, 342], [384, 337]]], [356, [[552, 319], [560, 309], [571, 306], [580, 308], [588, 302], [598, 307], [607, 313], [609, 321], [604, 329], [595, 334], [587, 338], [585, 356], [580, 356], [580, 337], [570, 335], [561, 329]]], [278, [[369, 244], [377, 236], [387, 232], [395, 234], [403, 238], [413, 244], [410, 251], [402, 257], [396, 258], [396, 278], [391, 278], [390, 258], [380, 255], [372, 250]]], [279, [[532, 246], [539, 238], [549, 235], [558, 236], [568, 240], [577, 247], [574, 255], [564, 260], [558, 260], [558, 279], [553, 279], [552, 260], [541, 256]]], [382, [[212, 344], [219, 334], [230, 329], [240, 330], [250, 325], [260, 333], [268, 343], [264, 349], [251, 345], [260, 358], [252, 360], [242, 349], [242, 382], [237, 382], [236, 350], [225, 360], [218, 357], [228, 345]]], [401, [[668, 370], [677, 361], [687, 355], [697, 357], [707, 361], [714, 369], [710, 374], [700, 370], [707, 381], [701, 383], [691, 372], [692, 401], [687, 401], [686, 373], [676, 383], [671, 380], [679, 370]]], [353, [[509, 318], [517, 309], [526, 305], [535, 306], [545, 313], [548, 320], [542, 323], [532, 317], [539, 330], [534, 332], [528, 321], [528, 353], [523, 353], [523, 321], [513, 331], [508, 328], [517, 318]]], [322, [[318, 287], [326, 279], [336, 275], [346, 276], [356, 282], [359, 290], [353, 293], [343, 287], [350, 300], [345, 302], [340, 291], [340, 322], [335, 322], [334, 291], [325, 301], [320, 298], [328, 287]]]]){const el=document.createElement("div");el.className="traffic-tree";el.style.clipPath="polygon("+poly.map(([x,y])=>`${x/11}% ${y/6.71}%`).join(",")+")";el.style.zIndex=Math.round(base/6.71*10);$("citizens").append(el);}
$('trafficToggle').onclick=()=>{traffic=!traffic;$('trafficToggle').textContent='Trânsito: '+(traffic?'ligado':'desligado');};
let last=0;function animate(ms){let dt=Math.min(.05,(ms-last)/1000||0);last=ms;if(window.CCLoading?.active()){requestAnimationFrame(animate);return;}for(let a of actors){let src,flip=1;if(a.vehicle){a.el.hidden=!traffic;if(!traffic)continue;let gap=Infinity;for(const b of actors)if(b.vehicle&&b!==a&&b.progress>a.progress)gap=Math.min(gap,b.progress-a.progress);let obstacle=a.progress>=0?crossingDistance(a):Infinity;let clearance=Math.min(gap-10,obstacle-2.0);let target=Math.min(7,Math.sqrt(2*10*Math.max(0,clearance)));a.speed+=Math.max(-dt*14,Math.min(dt*5,target-a.speed));let advance=Math.min(a.speed*dt,Math.max(0,clearance));if(advance<a.speed*dt)a.speed=0;a.progress+=advance;if(a.progress>=lap){let restart=-24;for(const b of actors)if(b.vehicle&&b!==a)restart=Math.min(restart,b.progress-22);a.progress=restart;a.speed=0;}a.el.hidden=a.progress<0;if(a.progress<0)continue;a.pos=laneAt(a,a.progress);let next=laneAt(a,a.progress+.5),dx=(next[0]-a.pos[0])*12,dy=(next[1]-a.pos[1])*7.32;let bike=a.index===2;let angle=Math.atan2(dy/.65,dx);let frame=(Math.round(angle*32/(2*Math.PI))+32)%32;src=trafficFrames[bike?'bike':'car'][frame].src;flip=1;}else{const glow=(hackerTypes[a.teamRarity]||hackerType(a.index))[4];if(a.lastGlow!==glow){a.el.style.filter=`drop-shadow(0 0 4px ${glow})`;a.lastGlow=glow;}let moving=a.queue.length>0;if(moving){let t=a.queue[0],d=distance(a.pos,t),step=dt*(a===selected&&s.premium?.ride==='car'?12:a===selected&&s.premium?.ride==='bike'?10:7);if(d<=step){a.pos=[...t];a.queue.shift();if(!a.queue.length){const arrival=a.arrival;a.arrival=null;if(arrival==='clan'&&a===selected)openPanel(arrival);}}else{a.dir=Math.abs(t[0]-a.pos[0])>.02?Math.sign(t[0]-a.pos[0]):a.dir;a.pos=a.pos.map((v,i)=>v+(t[i]-v)*step/d);a.phase+=step;}}src=globalThis.CCCharacterCatalog?.sprite(a.teamCharacter,moving?Math.floor(a.phase*3)%8:0)||`assets/sprites/walk${a.teamSkin??a.index%3}-${moving?Math.floor(a.phase*3)%8:0}.png`;flip=a.dir;if(false&&moving&&a===selected&&['bike','car'].includes(s.premium?.ride)){src=`assets/sprites/3d-${s.premium.ride==='bike'?'bike':'car'}-0-${a.dir>=0?0:16}.png`;flip=1;}}
let [x,y]=a.pos;if(a.renderX!==x){a.el.style.left=x+'%';a.renderX=x;}if(a.renderY!==y){const scale=.65+Math.max(0,y)/100*.65;a.el.style.width=(a.vehicle?(a.index===2?6.0:8.25):2.6)*scale+'%';a.el.style.height=(a.vehicle?11.125:7)*scale+'%';a.el.style.top=y+'%';const z=Math.round(y*10);if(a.renderZ!==z){a.el.style.zIndex=z;a.renderZ=z;}a.renderY=y;}if(a.renderSrc!==src){a.img.src=src;a.renderSrc=src;}if(a.renderFlip!==flip){a.img.style.transform=`scaleX(${flip})`;a.renderFlip=flip;}}
if(following&&selected){const vw=vp.clientWidth,vh=vp.clientHeight,w=Math.max(vw,1600)*zoom,h=w*864/1416,k=Math.min(1,dt*5);camX+=(vw/2-selected.pos[0]/100*w-camX)*k;camY+=(vh/2-selected.pos[1]/100*h-camY)*k;camera(vw,vh);}requestAnimationFrame(animate);}camera();requestAnimationFrame(animate);
document.querySelectorAll('[data-panel]').forEach(b=>b.addEventListener('click',e=>{e.stopPropagation();const key=b.dataset.panel;if(b.classList.contains('building')||key==='team'||key==='lab'){if(key==='arena'||key==='trading'){openPanel(key);return;}travel(key);}else openPanel(key);}));
$('close').onclick=()=>modal.hidden=true;modal.addEventListener('click',e=>{if(e.target===modal)modal.hidden=true;});document.addEventListener('keydown',e=>{if(e.key==='Escape')modal.hidden=true;});
$('chatForm').addEventListener('submit',e=>{e.preventDefault();const v=$('chatInput').value.trim();if(!v)return;const p=document.createElement('p');p.innerHTML='<b>[Você]:</b> ';p.append(document.createTextNode(v));$('messages').append(p);$('chatInput').value='';$('messages').scrollTop=$('messages').scrollHeight;});
const laptopTypes=[['Ghost X1','Comum',55,5,100],['Cyber X3','Raro',28,8,250],['Phantom X7','Épico',12,12,600],['Dark Zero X','Lendário',4,20,1500],['Quantum X9','Mítico',1,30,3500]];
s.laptops=Array.isArray(s.laptops)?s.laptops:[];s.miningAt=Number(s.miningAt)||Date.now();
s.pendingHC=Math.max(0,Number(s.pendingHC)||0);
const harvestFmt=n=>Number(n).toLocaleString('pt-BR',{minimumFractionDigits:4,maximumFractionDigits:4});
function miningRate(){return s.servers*15+s.laptops.filter(l=>l.owner>=0&&l.owner<s.workers&&l.mode==='mine').reduce((sum,l)=>sum+laptopTypes[l.type][3]*(1+hackerType(l.owner)[2]/100),0);}
function settleMining(){const now=Date.now(),hours=Math.max(0,Math.min(8,(now-s.miningAt)/3600000));s.pendingHC+=hours*miningRate();s.miningAt=now;}
function updateHarvest(){const el=$('pendingHC'),rate=$('harvestRate'),btn=$('harvestButton');if(el)el.textContent=harvestFmt(s.pendingHC)+' HC';if(rate)rate.textContent=harvestFmt(miningRate())+' HC/h';if(btn)btn.disabled=s.pendingHC<=0;}
const oldServers=data.servers[1];data.servers[1]=()=>`<div class="harvest-panel"><small>RENDIMENTO DISPONÍVEL PARA COLHEITA</small><strong id="pendingHC">${harvestFmt(s.pendingHC)} HC</strong><p>Produção total: <b id="harvestRate">${harvestFmt(miningRate())} HC/h</b></p><button class="action harvest-button" id="harvestButton" data-action="harvest" ${s.pendingHC<=0?'disabled':''}>COLHER HC</button><p class="muted">O rendimento só entra no saldo após a colheita. Acúmulo offline limitado a 8 horas por ausência.</p></div>`+oldServers();

const oldMarket=data.market[1],oldInventory=data.inventory[1];
data.profile[1]=()=>`<p>Selecione um CyberPunk adquirido para controlar na cidade.</p>`+Array.from({length:s.workers},(_,i)=>`<div class="item">${hackerLabel(i)}<button class="action" data-action="select:${i}">Selecionar</button></div>`).join('')+`<button class="action" data-open="market">Adquirir CyberPunk</button>`;
const oldAct=act;act=function(a){if(boxRevealActive)return;if(a.startsWith('select:')){const actor=actors.filter(x=>!x.vehicle)[Number(a.split(':')[1])];if(actor){select(actor);modal.hidden=true;}return;}const before=s.workers;oldAct(a);if(a==='box'&&s.workers>before)showBoxReveal('hacker',s.workers-1);};
data.market[1]=()=>oldMarket()+`<h3>Raridades dos CyberPunks</h3>${hackerTypes.map(v=>`<div class="item"><span style="color:${v[4]}">${v[0]} · ${v[1]}%</span><strong>Mineração +${v[2]}% · ATQ +${v[3]}%</strong></div>`).join('')}<h3>Caixa Notebook</h3><p>Um notebook aleatório por caixa. Créditos de teste.</p>${laptopTypes.map(l=>`<div class="item">${l[0]} · ${l[1]} <strong>${l[2]}%</strong></div>`).join('')}<div class="actions"><button class="action" data-action="laptop-usdi">Abrir · ${fmt(boxPrice())} USDI</button><button class="action" data-action="laptop-hc">Abrir · 25.000 HC</button><button class="action" data-open="inventory">Meus laptops</button></div>`;
data.inventory[1]=()=>oldInventory()+`<h3>CyberPunks</h3>${Array.from({length:s.workers},(_,i)=>`<div class="item">${hackerLabel(i)}<strong>Mineração +${hackerType(i)[2]}% · ATQ +${hackerType(i)[3]}%</strong></div>`).join('')}<h3>Laptops (${s.laptops.length})</h3><p>Mineração offline limitada a 8 horas. Um laptop por hacker.</p>`+s.laptops.map((l,i)=>{let v=laptopTypes[l.type];return `<div class="item">${v[0]} · ${v[1]} <strong>${v[3]} HC/h · ATQ ${v[4]}</strong></div><p>${l.owner<0?'Não equipado':'CyberPunk '+(l.owner+1)+' · '+(l.mode==='mine'?'Minerando':'Em repouso')}</p><div class="actions">${l.owner<0?Array.from({length:s.workers},(_,h)=>`<button class="action" data-action="equip:${i}:${h}">Equipar CyberPunk ${h+1}</button>`).join(''):`<button class="action" data-action="mine:${i}">Minerar</button><button class="action" data-action="stop:${i}">Parar</button><button class="action" data-action="attack:${i}">Atacar rival simulado</button><button class="action" data-action="unequip:${i}">Desequipar</button>`}</div>`}).join('');
function laptopAction(a){let [cmd,ix,hx]=a.split(':'),i=Number(ix),h=Number(hx),l=s.laptops[i],msg='';if(cmd==='laptop-usdi'||cmd==='laptop-hc'){let currency=cmd==='laptop-usdi'?'usdi':'hc',cost=currency==='usdi'?boxPrice():25000;if(s[currency]<total2(cost))msg='Saldo insuficiente.';else{let r=crypto.getRandomValues(new Uint32Array(1))[0]/4294967296*100,type=laptopTypes.findIndex(v=>(r-=v[2])<0);debit2(currency,cost);s.laptops.push({type,owner:-1,mode:'idle'});msg='Você recebeu '+laptopTypes[type][0]+' — '+laptopTypes[type][1]+'!';}refresh();openPanel('market',msg);toast(msg);if(msg.startsWith('Você recebeu'))showBoxReveal('laptop',s.laptops[s.laptops.length-1].type);return true;}if(!['equip','mine','stop','attack','unequip'].includes(cmd))return false;if(!l)return true;if(cmd==='equip'){if(h>=0&&h<s.workers&&!s.laptops.some(x=>x.owner===h)){l.owner=h;l.mode='idle';msg='Laptop equipado.';}else msg='CyberPunk indisponível ou já equipado.';}else if(l.owner<0)msg='Equipe um CyberPunk primeiro.';else if(cmd==='mine'){l.mode='mine';msg='Mineração iniciada.';}else if(cmd==='stop'){l.mode='idle';msg='Mineração pausada.';}else if(cmd==='unequip'){l.owner=-1;l.mode='idle';msg='Laptop removido.';}else if(cmd==='attack'){if(s.energy<10)msg='Energia insuficiente.';else{l.mode='idle';s.energy-=10;let power=laptopTypes[l.type][4]*(1+hackerType(l.owner)[3]/100),win=Math.random()<power/(power+250);if(win){credit2("hc",50);s.xp+=100;if(s.xp>=10000){s.level++;s.xp-=10000;}}msg=win?'Vitória simulada: +49 HC líquidos e 100 XP.':'Rival simulado defendeu o ataque.';}}refresh();openPanel('inventory',msg);toast(msg);return true;}
refresh();
setInterval(()=>{if(modal.hidden){quote=Math.max(.00005,Math.min(.0002,quote*(.97+Math.random()*.06)));}},15000);
setInterval(()=>{refresh();},10000);

let connected=null,activeWallet=null,activeWalletChoice=null,walletConnecting=false,walletStatus='',walletAttempt=0;
const isSolanaProvider=p=>p&&typeof p.connect==='function'&&typeof p.signTransaction==='function';
const namedWallets=()=>({
 phantom:[window.phantom?.solana,window.solana?.isPhantom?window.solana:null].find(isSolanaProvider),
 solflare:[window.solflare,window.solana?.isSolflare?window.solana:null].find(isSolanaProvider),
 brave:[window.braveSolana,window.brave?.solana,window.solana?.isBraveWallet?window.solana:null].find(isSolanaProvider)
});
const walletCandidates=()=>Object.values(namedWallets()).filter(isSolanaProvider);
function setWalletGate(){
 const unlocked=!!connected&&!!activeWallet&&walletPublicKey(activeWallet.publicKey)===connected;
 document.body.classList.toggle('wallet-locked',!unlocked);
 const gate=$('walletGate');if(gate)gate.hidden=unlocked;
 const game=document.querySelector('main.game');if(game){game.inert=!unlocked;game.setAttribute('aria-hidden',String(!unlocked));}
 modal.inert=!unlocked;if(!unlocked)modal.hidden=true;
}
function gateButtons(disabled){document.querySelectorAll('[data-gate-wallet]').forEach(b=>b.disabled=disabled);}

const walletProvider=()=>activeWallet||walletCandidates()[0]||null;
const ccWalletPreferenceKey='cc.wallet.preference.v1';
function ccWalletRemember(choice){try{localStorage.setItem(ccWalletPreferenceKey,choice||'off');}catch{}}
function ccWalletPreference(){try{return localStorage.getItem(ccWalletPreferenceKey);}catch{return null;}}
async function ccRestoreWallet(){
 const splash=window.CCLoading;
 if(connected||walletConnecting){if(!connected)splash?.release();return;}
 const pref=ccWalletPreference();if(pref==='off'){splash?.finish();return;}
 walletConnecting=true;gateButtons(true);const attempt=++walletAttempt;
 try{
  let wallets=namedWallets();
  if(pref&&!wallets[pref]){for(let i=0;i<5&&!wallets[pref];i++){await new Promise(r=>setTimeout(r,100));wallets=namedWallets();}}
  const available=Object.entries(wallets).filter(([,p])=>p);
  const candidate=pref?available.find(([name])=>name===pref):available.find(([,p])=>p.isConnected===true&&p.publicKey)||(available.length===1?available[0]:null);
  if(!candidate){splash?.finish();return;}
  const [choice,provider]=candidate;
  splash?.set(40);
  let result;
  if(provider.isConnected===true&&provider.publicKey){result={publicKey:provider.publicKey};}
  else if(choice==='phantom'||choice==='brave'||choice==='solflare'){
   let timer;
   try{result=await Promise.race([provider.connect({onlyIfTrusted:true}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('silent connection timeout')),1800);})]);}finally{clearTimeout(timer);}
  }
  if(attempt!==walletAttempt||!splash?.active())return;
  const key=walletPublicKey(result?.publicKey||provider.publicKey);
  if(!key||walletPublicKey(provider.publicKey)!==key){splash?.finish();return;}
  watchWallet(provider);activeWallet=provider;activeWalletChoice=choice;connected=key;ccWalletRemember(choice);
  splash?.set(65);setWalletGate();void readBalance();
 }catch{if(attempt===walletAttempt)splash?.release();}
 finally{if(attempt===walletAttempt){walletConnecting=false;gateButtons(false);if(!connected&&splash?.active())splash.finish();}}
}
const walletPublicKey=v=>{try{const w=window.solanaWeb3;if(!v||!w?.PublicKey)return null;return new w.PublicKey(v.toString()).toBase58();}catch{return null;}};
function showWalletStatus(message){walletStatus=message;for(const id of ['walletConnectStatus','gateWalletStatus']){const el=$(id);if(el)el.textContent=message;}}
const watchedWallets=new WeakSet();
function watchWallet(provider){if(watchedWallets.has(provider)||typeof provider.on!=='function')return;watchedWallets.add(provider);
 provider.on('accountChanged',key=>{if(activeWallet!==provider)return;connected=walletPublicKey(key);$('solBalance').textContent='—';showWalletStatus(connected?'Conta alterada. Consulte o saldo.':'Carteira desconectada.');const address=$('walletAddress');if(address)address.textContent=connected?connected.slice(0,8)+'…'+connected.slice(-6):'Desconectada';if(connected)readBalance();else {ccWalletRemember(null);activeWallet=null;activeWalletChoice=null;}setWalletGate();});
 provider.on('disconnect',()=>{if(activeWallet!==provider)return;ccWalletRemember(null);connected=null;activeWallet=null;activeWalletChoice=null;$('solBalance').textContent='—';showWalletStatus('Carteira desconectada.');const address=$('walletAddress');if(address)address.textContent='Desconectada';const balance=$('walletBalance');if(balance)balance.textContent='—';setWalletGate();});
}
async function connectWallet(choice){
 if(walletConnecting)return;
 const button=$('connectWallet');walletConnecting=true;if(button)button.disabled=true;gateButtons(true);
 const attempt=++walletAttempt;
 try{
  const pick=()=>choice?namedWallets()[choice]:walletProvider();
  let provider=pick();
  if(!provider){showWalletStatus('Procurando a carteira selecionada…');for(let i=0;i<12&&!provider;i++){await new Promise(r=>setTimeout(r,150));provider=pick();}if(provider){showWalletStatus('Carteira detectada. Toque novamente para autorizar.');return;}throw Error(choice==='brave'?'Brave Wallet Solana não detectada. Ative a carteira integrada no Brave.':choice==='solflare'?'Solflare não detectada. Use a extensão ou o navegador interno da Solflare.':'Phantom não detectada. Use a extensão ou o navegador interno da Phantom.');}
  watchWallet(provider);
  showWalletStatus('Autorize a conexão na sua carteira.');
  // Invoke the injected provider directly from the user's click, before any awaited RPC.
  const result=await provider.connect();
  if(attempt!==walletAttempt)return;
  const key=walletPublicKey(result?.publicKey||provider.publicKey);
  if(!key)throw Error('A carteira não retornou um endereço Solana válido.');
  if(provider.publicKey&&walletPublicKey(provider.publicKey)!==key)throw Error('A conta da carteira mudou. Tente novamente.');
  activeWallet=provider;activeWalletChoice=choice||activeWalletChoice||Object.entries(namedWallets()).find(([,p])=>p===provider)?.[0]||null;connected=key;ccWalletRemember(activeWalletChoice);walletStatus='Carteira conectada. Consultando saldo na Devnet.';
  setWalletGate();if(choice){modal.hidden=true;}else openPanel('wallet');await readBalance();
 }catch(e){const msg=e?.code===4001?'Conexão recusada na carteira. Toque para tentar novamente.':String(e?.message||e||'Falha ao conectar.');showWalletStatus(msg);toast(msg);}
 finally{if(attempt===walletAttempt){walletConnecting=false;const current=$('connectWallet');if(current)current.disabled=false;gateButtons(false);}}
}
async function readBalance(){
 const owner=connected;if(!owner)return;try{const response=await fetch('https://api.devnet.solana.com',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getBalance',params:[owner,{commitment:'confirmed'}]})});const j=await response.json();if(j.error||!j.result)throw Error('RPC indisponível');if(connected!==owner)return;let value=(j.result.value/1e9).toFixed(5);$('solBalance').textContent=value+' SOL';if($('walletBalance'))$('walletBalance').textContent=value+' SOL';showWalletStatus('Carteira conectada · Solana Devnet.');}catch{if(connected!==owner)return;if($('walletBalance'))$('walletBalance').textContent='RPC indisponível; tente novamente.';showWalletStatus('Carteira conectada, mas a consulta de saldo da Devnet falhou.');}}
data.wallet=['Carteira Solana',()=>`<p>Solana Devnet · rede de teste. HC e USDI de teste não têm valor real.</p><div class="item">Carteira <strong id="walletAddress">${connected?connected.slice(0,8)+'…'+connected.slice(-6):'Desconectada'}</strong></div><div class="item">Saldo SOL <strong id="walletBalance">${connected?'Consultando…':'—'}</strong></div><p id="walletConnectStatus" role="status" aria-live="polite">Toque em Conectar carteira. No celular, abra o jogo no navegador interno da Phantom.</p><div class="actions"><button type="button" class="action" id="connectWallet">${connected?'Atualizar conexão':'Conectar carteira'}</button><button type="button" class="action" id="disconnectWallet">Desconectar</button><button type="button" class="action" id="refreshBalance">Atualizar saldo</button><a class="action" href="https://faucet.solana.com/" target="_blank" rel="noopener noreferrer">Obter SOL de teste</a></div>`];
body.addEventListener('click',async e=>{const btn=e.target.closest('#connectWallet,#refreshBalance,#disconnectWallet');if(!btn)return;if(btn.id==='connectWallet'){e.preventDefault();connectWallet();}if(btn.id==='refreshBalance'&&connected)readBalance();if(btn.id==='disconnectWallet'){ccWalletRemember(null);++walletAttempt;walletConnecting=false;try{await walletProvider()?.disconnect();}catch{}activeWallet=null;activeWalletChoice=null;connected=null;$('solBalance').textContent='—';setWalletGate();showWalletStatus('Carteira desconectada. Escolha sua carteira para entrar.');}});


let boxRevealActive=false;
function showBoxReveal(kind,index){
 if(boxRevealActive)return;boxRevealActive=true;
 const laptop=kind==='laptop',v=laptop?laptopTypes[index]:null;
 const color=laptop?['#a9c1ce','#39aaff','#bb70ff','#ffb340','#ff557d'][index]:hackerType(index)[4];
 const dialog=document.createElement('dialog');dialog.className='loot-dialog';dialog.style.setProperty('--loot-color',color);
 dialog.innerHTML=`<div class="loot-label">CyberCity / ${laptop?'TECNOLOGIA':'RECRUTAMENTO'} <span> • TERMINAL SEGURO</span></div><h2>Desbloqueando caixa</h2><div class="loot-stage"><div class="loot-floor"></div><div class="loot-ring"></div><div class="loot-beam"></div><div class="loot-crate"><div class="loot-lid"></div><div class="loot-front"><i></i><strong>C</strong><small>CyberCity / MK-01</small></div><div class="loot-side"></div></div><div class="loot-sparks">${Array.from({length:18},(_,i)=>`<i style="--a:${i*20}deg;--d:${90+i%4*25}px;--delay:${i%5*35}ms"></i>`).join('')}</div><div class="loot-prize">${laptop?`<div class="loot-machine"><div class="loot-screen"><b>${v[0]}</b><small>HASH COMPUTE SYSTEM</small><div class="loot-code">${Array.from({length:7},(_,i)=>`<i style="width:${35+(i*17)%60}%"></i>`).join('')}</div></div><div class="loot-keyboard"></div><div class="loot-trackpad"></div></div>`:`<img src="assets/sprites/walk${index%3}-0.png" alt="CyberPunk adquirido">`}</div><div class="loot-scan"></div></div><div class="loot-progress"><i></i></div><div class="loot-result" aria-live="polite"><span>${laptop?v[1]:hackerType(index)[0]}</span><h2>${laptop?v[0]:'CyberPunk '+(index+1)}</h2><p>${laptop?v[3]+' HC/h · Ataque '+v[4]:'Mineração +'+hackerType(index)[2]+'% · Ataque +'+hackerType(index)[3]+'%'}</p></div><button class="action loot-skip">Pular animação</button>`;
 document.body.append(dialog);let revealed=false,timer;
 const button=dialog.querySelector('button');function reveal(){if(revealed)return;revealed=true;clearTimeout(timer);dialog.classList.add('revealed');dialog.querySelector('h2').textContent='Caixa aberta';button.textContent='Continuar';button.focus();}
 function finish(){clearTimeout(timer);dialog.close();dialog.remove();boxRevealActive=false;openPanel('market');}
 button.onclick=()=>revealed?finish():reveal();dialog.addEventListener('cancel',e=>{e.preventDefault();revealed?finish():reveal();});dialog.showModal();timer=setTimeout(reveal,matchMedia('(prefers-reduced-motion: reduce)').matches?0:3400);
}
// Align the hover crop to the original city at every camera scale.
function alignBuildingCrops(){const w=city.clientWidth,h=city.clientHeight;if(!w||!h)return;document.querySelectorAll('.building').forEach(b=>{const bw=b.offsetWidth,bh=b.offsetHeight;if(!bw||!bh)return;b.style.setProperty('--map-left',`${-b.offsetLeft}px`);b.style.setProperty('--map-top',`${-b.offsetTop}px`);b.style.setProperty('--map-width',`${w}px`);b.style.setProperty('--map-height',`${h}px`);b.style.setProperty('--crop-size',`${w}px ${h}px`);b.style.setProperty('--crop-pos',`${-b.offsetLeft}px ${-b.offsetTop}px`);});}
new ResizeObserver(alignBuildingCrops).observe(city);alignBuildingCrops();

// Devnet only: wallet signs; transaction broadcast exclusively to Devnet RPC.
const premiumCatalog=[['base','Base particular',50000000,'Central de operações'],['advanced','Base avançada',150000000,'Central de operações avançada'],['bike','Moto particular',25000000,'Deslocamento mais rápido'],['car','Carro particular',75000000,'Deslocamento mais rápido'],['garage','Garagem',30000000,'Coleção de veículos'],['skin','Skin neon',10000000,'Personalização visual'],['vip','Passe VIP (30 dias)',300000000,'Identificação premium temporária']];
s.premium={balance:1000000000,owned:[],ledger:[],ride:'walk',vipUntil:0,...s.premium};
const solFmt=n=>(n/1e9).toLocaleString('pt-BR',{maximumFractionDigits:9})+' SOL';
const owned=id=>id==='vip'?s.premium.vipUntil>Date.now():s.premium.owned.includes(id);
const premiumLinks=()=>`<div class="actions"><button class="action" data-open="premium">Loja premium · SOL</button><button class="action" data-open="buyback">HC Buyback · 80/20</button></div>`;
const originalShop=data.shop[1], originalProperties=data.properties[1], originalInventoryPremium=data.inventory[1];
data.shop[1]=()=>originalShop()+premiumLinks();data.properties[1]=()=>originalProperties()+premiumLinks();
data.premium=['Loja premium · SOL',()=>`<div class="notice">DEVNET · SOL de teste real. Destinos temporários sem custódia; nenhuma recompra de HC executada.</div><div class="stat"><small>Saldo da carteira Devnet</small><b id="premiumBalance">${connected?$('solBalance').textContent:'Conecte sua carteira'}</b><button class="action" data-open="wallet">Carteira / obter SOL de teste</button></div><div class="premium-grid">${premiumCatalog.map(([id,name,price,desc])=>`<article class="premium-item">${id==='bike'||id==='car'?`<img src="assets/sprites/${id==='bike'?'bike':'purple-'}frontdiag.png" alt="">`:''}<h3>${name}</h3><p>${desc}</p><strong>${solFmt(total2(price))}</strong><small>Recompra ${solFmt(price*.8)} · Cofre ${solFmt(price*.2)} + taxa ${solFmt(fee2(price))}</small><button class="action" data-action="premium:${id}" ${owned(id)?'disabled':''}>${owned(id)?'Adquirido':'Comprar na Devnet'}</button></article>`).join('')}</div>${premiumLinks()}`];
data.buyback=['HC Buyback',()=>{const total=s.premium.ledger.filter(l=>l.signature).reduce((a,b)=>a+b.price,0);return `<div class="notice">Transferências Devnet confirmadas neste navegador. Recompra de HC ainda não executada.</div><div class="premium-split"><i></i><i></i></div><div class="stats"><div class="stat"><small>80% · Reserva de recompra</small><b>${solFmt(total*.8)}</b></div><div class="stat"><small>20% · Cofre</small><b>${solFmt(total*.2)}</b></div></div><h3>Histórico de compras</h3>${s.premium.ledger.slice().reverse().map(l=>`<div class="item">${premiumCatalog.find(p=>p[0]===l.id)?.[1]||'Item'}<strong>${solFmt(l.price)} ${l.signature?`<a target="_blank" rel="noopener noreferrer" href="https://explorer.solana.com/tx/${encodeURIComponent(l.signature)}?cluster=devnet">Ver transação</a>`:"(simulação anterior)"}</strong></div>`).join('')||'<p>Nenhuma compra.</p>'}<button class="action" data-open="premium">Loja premium</button>`;}];
data.inventory[1]=()=>originalInventoryPremium()+`<h3>Patrimônio premium</h3>${premiumCatalog.filter(p=>owned(p[0])).map(p=>`<div class="item">${p[1]} <strong>Adquirido</strong></div>`).join('')||'<p>Nenhum item premium.</p>'}<div class="actions">${['walk','bike','car'].filter(id=>id==='walk'||owned(id)).map(id=>`<button class="action" data-action="ride:${id}">${id==='walk'?'A pé':id==='bike'?'Usar moto':'Usar carro'}${s.premium.ride===id?' ✓':''}</button>`).join('')}</div>${premiumLinks()}`;
const previousAct=act;act=function(a){if(a.startsWith('premium:')){const id=a.split(':')[1],p=premiumCatalog.find(x=>x[0]===id);if(!p||owned(id))return;purchaseDevnet(p);return;}if(a.startsWith('ride:')){const id=a.split(':')[1];if(id==='walk'||(['bike','car'].includes(id)&&owned(id))){s.premium.ride=id;save();openPanel('inventory');}return;}return previousAct(a);};

const testDestinations={buyback:'3txM54v1hhujztaU63ZKhsEg6WTdHiF6J5xorA9v8k5N',treasury:'8pPd3ypT5UdUfs6rixPhqK1uACcZnjRdT6PN7bfdpSTp'};
// No direct payment fallback when chain.js is unavailable.
async function purchaseDevnet(){toast('Loja on-chain indisponível. Recarregue o jogo antes de comprar.');}


// Mission-side palms: depth sorted by trunk base, route unchanged.
for(const [base,poly] of [[398.75, [[315.0, 343.75], [318.75, 348.75], [323.75, 343.75], [328.0, 345.0], [323.5, 352.0], [333.75, 347.5], [335.0, 350.5], [326.25, 356.25], [334.5, 356.75], [337.0, 362.0], [327.75, 360.5], [334.25, 368.25], [332.0, 373.0], [323.75, 364.5], [320.0, 366.0], [318.5, 398.75], [315.0, 398.75], [315.0, 366.25], [311.25, 363.5], [304.25, 371.5], [301.25, 370.5], [306.25, 362.0], [296.0, 365.0], [295.25, 362.0], [304.75, 355.75], [298.5, 352.0], [301.25, 350.0], [310.75, 354.25], [307.25, 345.5], [310.0, 343.75]]], [423.0, [[361.25, 372.5], [365.0, 376.25], [370.0, 371.75], [373.75, 374.0], [370.5, 380.0], [376.75, 375.75], [379.5, 378.75], [372.25, 384.5], [382.5, 384.75], [384.5, 388.25], [373.75, 388.5], [381.0, 395.25], [379.75, 398.25], [370.75, 391.75], [366.75, 395.0], [366.0, 423.0], [363.25, 423.0], [363.25, 395.25], [360.0, 392.0], [352.5, 399.5], [350.25, 397.25], [355.5, 390.5], [346.0, 393.5], [345.0, 390.5], [355.5, 385.25], [348.5, 382.25], [350.0, 379.5], [358.75, 382.5], [356.0, 375.0], [358.5, 373.75]]], [443.75, [[401.25, 401.0], [404.25, 404.75], [408.25, 400.25], [411.5, 402.0], [408.0, 407.75], [415.0, 404.25], [417.25, 407.25], [410.75, 411.5], [419.0, 412.75], [419.75, 416.25], [411.25, 415.75], [417.25, 422.0], [415.25, 424.75], [407.5, 418.75], [404.75, 421.75], [404.0, 443.75], [401.25, 443.75], [401.5, 422.0], [398.25, 418.75], [391.75, 424.75], [390.0, 422.0], [395.0, 416.25], [388.25, 417.75], [387.5, 414.75], [395.75, 410.5], [390.5, 407.5], [392.25, 405.25], [399.0, 408.25], [397.5, 402.25]]]]){const el=document.createElement("div");el.className="traffic-tree";el.style.clipPath="polygon("+poly.map(([x,y])=>`${x/10}% ${y/6.1}%`).join(",")+")";el.style.zIndex=Math.round(base/6.1*10);$("citizens").append(el);}

// Entry screen does not request a signature or move funds; wallet authorization only.
document.querySelectorAll('[data-gate-wallet]').forEach(btn=>btn.addEventListener('click',()=>connectWallet(btn.dataset.gateWallet)));
setWalletGate();

let ccCatalogTier=null,ccCatalogQuery='',ccCatalogPage=0;
function ccCatalogResults(){
 const list=CCCharacterCatalog.filter(ccCatalogTier,ccCatalogQuery),size=20,max=Math.max(1,Math.ceil(list.length/size));ccCatalogPage=Math.min(ccCatalogPage,max-1);
 return '<p class="muted">'+list.length.toLocaleString('pt-BR')+' CyberPunks · página '+(ccCatalogPage+1)+' de '+max+'</p><div class="cc-catalog-grid">'+list.slice(ccCatalogPage*size,(ccCatalogPage+1)*size).map(c=>{
 const t=CCCharacterCatalog.tiers[c.rarity],s=c.stats,a=c.appearance;
 return '<article class="cc-catalog-card" style="--catalog-accent:'+t.color+'"><div class="cc-catalog-image"><img src="'+CCCharacterCatalog.sprite(c.id,0)+'" loading="lazy" decoding="async" alt=""><span>'+c.id+'</span></div><div class="cc-catalog-info"><small>'+t.name.toUpperCase()+' · '+c.role+'</small><h3>'+c.name+'</h3><div class="cc-catalog-stats">'+[['HP',s.vida],['ATQ',s.ataque],['DEF',s.defesa],['MANA',s.mana]].map(([k,v])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join('')+'</div><details><summary>Detalhes de aparência</summary><p>'+[a.face,a.hair,a.outfit,a.accessory,a.implant,a.palette].join(' · ')+'</p></details></div></article>';
 }).join('')+'</div>'+(list.length===0?'<p>Nenhum personagem encontrado.</p>':'')+'<div class="actions"><button type="button" class="action" data-cc-catalog-page="-1" '+(ccCatalogPage===0?'disabled':'')+'>Anterior</button><button type="button" class="action" data-cc-catalog-page="1" '+(ccCatalogPage+1>=max?'disabled':'')+'>Próxima</button></div>';
}
data.characterCatalog=['Catálogo CyberPunks · 1.200',()=>'<section class="cc-catalog"><h2>ARQUIVO DE OPERADORES</h2><p>1.200 identidades com HP, ataque, defesa e mana registrados nas novas caixas após upgrade e inicialização. Aparências individuais geradas sobre os três modelos originais, com os oito quadros de caminhada preservados. Peças modulares pintadas nos quadros originais: cortes de cabelo, detalhes faciais, roupas, acessórios e implantes. O contorno corporal original permanece igual. PvP ainda não disponível. Não representa seu inventário nem concede itens.</p><div class="cc-catalog-filter"><label>Raridade<select id="ccCatalogTier"><option value="">Todas · 1.200</option>'+CCCharacterCatalog.tiers.map((t,i)=>'<option value="'+i+'" '+(ccCatalogTier===i?'selected':'')+'>'+t.name+' · '+t.count+' · '+t.chance+'%</option>').join('')+'</select></label><label>Buscar<input id="ccCatalogQuery" placeholder="Nome, código ou classe" maxlength="60" autocomplete="off"></label></div><div id="ccCatalogResults">'+ccCatalogResults()+'</div><button class="action" data-open="arena">Voltar à Arena</button></section>'];
function ccCatalogRefresh(){const el=document.getElementById('ccCatalogResults');if(el)el.innerHTML=ccCatalogResults();}
document.addEventListener('change',e=>{if(e.target.id==='ccCatalogTier'){ccCatalogTier=e.target.value===''?null:Number(e.target.value);ccCatalogPage=0;ccCatalogRefresh();}});
document.addEventListener('input',e=>{if(e.target.id==='ccCatalogQuery'){ccCatalogQuery=e.target.value;ccCatalogPage=0;ccCatalogRefresh();}});
document.addEventListener('click',e=>{const b=e.target.closest('[data-cc-catalog-page]');if(!b||b.disabled)return;ccCatalogPage=Math.max(0,ccCatalogPage+Number(b.dataset.ccCatalogPage));ccCatalogRefresh();});
