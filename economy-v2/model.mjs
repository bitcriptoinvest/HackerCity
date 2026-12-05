// Mainnet V2 isolated model. Not a transaction builder or live reward authority.
export const economy = {
  "version": 2,
  "status": "proposal-not-live",
  "box": {
    "hc": 25000,
    "usdiMicros": 2500000
  },
  "tiers": [
    {
      "id": 0,
      "name": "Comum",
      "color": "#b7c8d6",
      "stock": 780,
      "weight": 650,
      "rate": 200,
      "bonusBps": 0,
      "life": 168,
      "repair": 1000
    },
    {
      "id": 1,
      "name": "Incomum",
      "color": "#55d990",
      "stock": 264,
      "weight": 220,
      "rate": 225,
      "bonusBps": 500,
      "life": 252,
      "repair": 1300
    },
    {
      "id": 2,
      "name": "Raro",
      "color": "#65b5ff",
      "stock": 108,
      "weight": 90,
      "rate": 255,
      "bonusBps": 1000,
      "life": 336,
      "repair": 1700
    },
    {
      "id": 3,
      "name": "Épico",
      "color": "#c597ff",
      "stock": 36,
      "weight": 30,
      "rate": 300,
      "bonusBps": 1500,
      "life": 504,
      "repair": 2600
    },
    {
      "id": 4,
      "name": "Lendário",
      "color": "#ffcf76",
      "stock": 11,
      "weight": 9,
      "rate": 375,
      "bonusBps": 2500,
      "life": 720,
      "repair": 4000
    },
    {
      "id": 5,
      "name": "Mítico",
      "color": "#ff829b",
      "stock": 1,
      "weight": 1,
      "rate": 450,
      "bonusBps": 4000,
      "life": 1080,
      "repair": 6000
    }
  ],
  "feeBps": 200,
  "maxProductiveHours": 16,
  "maxAdditionalBonusBps": 2000,
  "shop": {
    "tools": {
      "hc": 5000,
      "bonusBps": 50,
      "repairDiscountBps": 2000
    },
    "server": {
      "hc": 10000,
      "bonusBps": 100
    },
    "lab": {
      "hc": [
        25000,
        50000,
        75000,
        100000,
        125000
      ],
      "bonusBps": 100,
      "slots": 4
    },
    "consumables": [
      {
        "name": "Café",
        "hours": 2,
        "hc": 250
      },
      {
        "name": "Energético",
        "hours": 4,
        "hc": 450
      },
      {
        "name": "Café Neuro",
        "hours": 8,
        "hc": 800
      }
    ]
  },
  "premium": [
    {
      "name": "Skin Neon",
      "usd": 2.5,
      "bonusBps": 0
    },
    {
      "name": "Moto particular",
      "usd": 5,
      "bonusBps": 0
    },
    {
      "name": "Garagem",
      "usd": 7.5,
      "bonusBps": 0
    },
    {
      "name": "Base particular",
      "usd": 10,
      "bonusBps": 100
    },
    {
      "name": "Carro particular",
      "usd": 15,
      "bonusBps": 0
    },
    {
      "name": "Base avançada",
      "usd": 25,
      "bonusBps": 200
    },
    {
      "name": "VIP 30 dias",
      "usd": 10,
      "bonusBps": 300
    }
  ],
  "genesis": {
    "thresholdsUsd": [
      100,
      250,
      500,
      1000,
      2500,
      5000
    ],
    "bonusBps": [
      100,
      200,
      300,
      400,
      500,
      600
    ],
    "communityBps": 200,
    "communityDays": 30
  },
  "saleSplitBps": {
    "reward": 7000,
    "liquidity": 1000,
    "development": 1000,
    "affiliate": 1000
  },
  "idlehubHc": 100,
  "starterWithdrawable": false
};
const integer=(n,min,max)=>{if(!Number.isSafeInteger(n)||n<min||n>max)throw new RangeError('invalid integer');return n;};
export function tierForRoll(roll){integer(roll,0,999);let cursor=0;for(const t of economy.tiers){cursor+=t.weight;if(roll<cursor)return t.id;}throw Error('invalid weights');}
// Reference rejection sampler for independent notebook draws. Never use modulo on biased bytes.
// Real randomness must come from verified ORAO accounts on chain, not from this preview.
export function notebookTier(bytes){for(let i=0;i+1<bytes.length;i+=2){const n=bytes[i]*256+bytes[i+1];if(n<65000)return tierForRoll(n%1000);}throw Error('insufficient unbiased randomness');}
export function characterTier(id){integer(id,1,1200);let end=0;for(const t of economy.tiers){end+=t.stock;if(id<=end)return t.id;}throw Error('invalid catalogue');}
export function characterOdds(remaining){if(!Array.isArray(remaining)||remaining.length!==6)throw Error('invalid stock');const total=remaining.reduce((n,x,i)=>n+integer(x,0,economy.tiers[i].stock),0);return remaining.map(n=>total?n/total:0);}
export function projectedPair(notebook,character,hours=16,bonusBps=0){
 const n=economy.tiers[integer(notebook,0,5)],c=economy.tiers[integer(character,0,5)];
 if(!Number.isFinite(hours)||hours<0||hours>economy.maxProductiveHours)throw RangeError('hours');
 integer(bonusBps,0,economy.maxAdditionalBonusBps);
 const gross=n.rate*hours*(10000+c.bonusBps)/10000*(10000+bonusBps)/10000;
 const maintenance=n.repair*(1+economy.feeBps/10000)*hours/n.life;
 const net=gross*(1-economy.feeBps/10000)-maintenance;
 return {gross,maintenance,net,progressDays:net>0?2*economy.box.hc/net:Infinity};
}
export function projection(hours=16,bonusBps=0,remaining=economy.tiers.map(t=>t.stock)){
 const odds=characterOdds(remaining);if(!odds.some(Boolean))throw Error('sold out');
 let net=0,days=0,gross=0;
 for(const n of economy.tiers)for(const c of economy.tiers){const p=n.weight/1000*odds[c.id];if(!p)continue;const x=projectedPair(n.id,c.id,hours,bonusBps);net+=p*x.net;gross+=p*x.gross;days+=p*x.progressDays;}
 return {net,gross,days};
}
// All inputs are HC atomic units. New cash-backed rewards must be limited to BOTH
// spendable funds (after existing obligations) and realized non-deposit revenue budget.
// No new-player deposits, protected principal or forecast sales count as reward revenue.
export function rewardBudget({reserve,obligations,operatingBuffer,revenueAllocation,alreadyDistributed}){
 const all=[reserve,obligations,operatingBuffer,revenueAllocation,alreadyDistributed];
 if(all.some(x=>typeof x!=='bigint'||x<0n))throw Error('invalid atomic units');
 const a=reserve-obligations-operatingBuffer,b=revenueAllocation-alreadyDistributed;
 return a<=0n||b<=0n?0n:a<b?a:b;
}
export function saleSplit(amount,referred){if(typeof amount!=='bigint'||amount<0n)throw Error('invalid amount');const liquidity=amount/10n,development=amount/10n,affiliate=referred?amount/10n:0n;return {reward:amount-liquidity-development-affiliate,liquidity,development,affiliate};}
