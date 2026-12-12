use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};
use anchor_lang::system_program::{self, Transfer};
declare_id!("7CeVcqbzf9tvemcu4zoz3UhVVkfm2qNRkzWK9FRHN9ZP");
pub const OFFICIAL_CREATOR: Pubkey = anchor_lang::solana_program::pubkey!("434WAtCaHtNTnkuRuGf7shyyM3khH4ytDW3HXPL2JGkt");
#[program]
pub mod hc_store {
    use super::*;
    // The administrator signs initialization; configuration is isolated by administrator key.
    pub fn initialize(ctx: Context<Initialize>) -> Result<()> {
        require_keys_neq!(ctx.accounts.buyback.key(), ctx.accounts.treasury.key(), StoreError::InvalidDestinations);
        let c = &mut ctx.accounts.config;
        c.admin = ctx.accounts.admin.key(); c.buyback = ctx.accounts.buyback.key(); c.treasury = ctx.accounts.treasury.key(); c.paused = true; c.mint = Pubkey::default(); c.creator = OFFICIAL_CREATOR; Ok(())
    }
    // Bootstrap authority attests the creator after independent verification of the launch transaction.
    // This is NOT an automatic Pump.fun proof. Binding is permanent in this prototype.
    pub fn bind_creator(ctx: Context<BindCreator>, mint: Pubkey) -> Result<()> {
        let c = &mut ctx.accounts.config;
        require!(c.paused && c.mint == Pubkey::default(), StoreError::CreatorAlreadyBound);
        require!(mint != Pubkey::default(), StoreError::InvalidCreator);
        require_keys_eq!(ctx.accounts.creator.key(), OFFICIAL_CREATOR, StoreError::InvalidCreator);
        c.mint = mint; Ok(())
    }
    pub fn set_paused(ctx: Context<Manage>, paused: bool) -> Result<()> { ctx.accounts.config.paused = paused; Ok(()) }
    // Destination changes require the administrator and a paused economy.
    pub fn set_destinations(ctx: Context<Manage>, buyback: Pubkey, treasury: Pubkey) -> Result<()> {
        require!(ctx.accounts.config.paused, StoreError::Paused);
        require_keys_neq!(buyback, treasury, StoreError::InvalidDestinations);
        require!(buyback != Pubkey::default() && treasury != Pubkey::default(), StoreError::InvalidDestinations);
        ctx.accounts.config.buyback = buyback; ctx.accounts.config.treasury = treasury; Ok(())
    }
    // Preserve Player's deployed layout. Migration is owner-signed and credits the
    // existing shop purchase exactly once without charging HC again.
    pub fn initialize_laboratories(ctx: Context<InitializeLaboratories>) -> Result<()> {
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        let info = ctx.accounts.shop.to_account_info();
        let labs = if info.owner == ctx.program_id {
            let data = info.try_borrow_data()?;
            let shop = ShopInventory::try_deserialize(&mut &data[..])?;
            require_keys_eq!(shop.owner, ctx.accounts.owner.key(), StoreError::InvalidDestinations);
            require_keys_eq!(shop.config, ctx.accounts.config.key(), StoreError::InvalidDestinations);
            require!(shop.counts[2] <= 5, StoreError::InvalidItem);
            shop.counts[2] as u8
        } else {
            require!(info.owner == &system_program::ID && info.data_is_empty(), StoreError::InvalidItem);
            0
        };
        settle(&mut ctx.accounts.player, Clock::get()?.unix_timestamp,reward_start)?;
        ctx.accounts.laboratories.labs = labs;
        Ok(())
    }
    pub fn check_laboratories_v1(_ctx: Context<CheckBoxLayoutV2>) -> Result<()> { Ok(()) }
    pub fn check_mining_bonuses_v1(_ctx: Context<CheckBoxLayoutV2>) -> Result<()> { Ok(()) }
    pub fn check_mining_cycle_v1(_ctx: Context<CheckBoxLayoutV2>) -> Result<()> { Ok(()) }
    pub fn initialize_mining_cycle(ctx: Context<InitializeMiningCycle>) -> Result<()> {
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        let p=&mut ctx.accounts.player;
        let labs=&ctx.accounts.laboratories;
        settle_with_bonuses(p,labs,&ctx.accounts.bonuses,Clock::get()?.unix_timestamp,reward_start)?;
        for (i,e) in p.equipment.iter().chain(labs.extra.iter()).enumerate() {
            if e.active { ctx.accounts.cycle.slots[i]=fresh_condition(e.laptop)?; }
        }
        Ok(())
    }
    pub fn initialize_item_condition(ctx: Context<InitializeItemCondition>) -> Result<()> {
        let item=&ctx.accounts.item;
        require!(item.kind<2 && item.rarity<5,StoreError::InvalidEquipment);
        ctx.accounts.condition.remaining=if item.kind==0 { ENERGY_MAX } else { notebook_lifetime(item.rarity)? };
        Ok(())
    }
    // Rest is exclusively in the BASE; 255 applies to all equipped hackers.
    pub fn set_base_rest(ctx: Context<SetBaseRest>, slot:u8, resting:bool) -> Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps,ctx.remaining_accounts)?;
        if !resting { require!(!ctx.accounts.config.paused,StoreError::Paused); }
        let p=&mut ctx.accounts.player; let labs=&ctx.accounts.laboratories; let cycle=&mut ctx.accounts.cycle;
        require!(slot<24 || slot==255,StoreError::InvalidEquipment);
        settle_cycle_with_technology(p,labs,&ctx.accounts.bonuses,cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps)?;
        let mut found=false;
        for (i,e) in p.equipment.iter().chain(labs.extra.iter()).enumerate() {
            if e.active && (slot==255 || i==slot as usize) {
                let state=&mut cycle.slots[i];
                if resting || (state.energy>0 && state.wear>0) { state.resting=resting; found=true; }
            }
        }
        require!(found,StoreError::InvalidEquipment); Ok(())
    }
    // Direct use of one consumable or full maintenance. Price is enforced on-chain.
    pub fn service_equipment(ctx:Context<ServiceEquipment>,slot:u8,service:u8) -> Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps,ctx.remaining_accounts)?;
        require!(!ctx.accounts.config.paused,StoreError::Paused);
        require!(slot<24 && service<4,StoreError::InvalidItem);
        let p=&mut ctx.accounts.player;let labs=&ctx.accounts.laboratories;let b=&ctx.accounts.bonuses;let cycle=&mut ctx.accounts.cycle;
        let e=if slot<16 {p.equipment[slot as usize]} else {labs.extra[slot as usize-16]};
        require!(e.active,StoreError::InvalidEquipment);
        settle_cycle_with_technology(p,labs,b,cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps)?;
        let state=&mut cycle.slots[slot as usize];
        let price=if service<3 {
            require!(state.energy<ENERGY_MAX,StoreError::InvalidEquipment);
            state.energy=state.energy.saturating_add([7200u32,14400,28800][service as usize]).min(ENERGY_MAX);
            [100_000_000u64,180_000_000,300_000_000][service as usize]
        } else {
            let max=notebook_lifetime(e.laptop)?;
            require!(state.wear<max,StoreError::InvalidEquipment);
            state.wear=max;
            let base=[100_000_000u64,200_000_000,350_000_000,600_000_000,1_000_000_000][e.laptop as usize];
            if b.tools {base*80/100} else {base}
        };
        let total=price.checked_add(game_fee(price)).ok_or(StoreError::Overflow)?;
        require!(ctx.accounts.source.amount>=total,StoreError::InsufficientReserve);
        let bump=[ctx.bumps.config];let seeds:&[&[u8]]=&[b"config",OFFICIAL_CREATOR.as_ref(),&bump];
        token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(),TransferChecked {
            from:ctx.accounts.source.to_account_info(),mint:ctx.accounts.mint.to_account_info(),
            to:ctx.accounts.reserve.to_account_info(),authority:ctx.accounts.config.to_account_info()
        },&[seeds]),total,6)?;
        Ok(())
    }
    pub fn initialize_mining_bonuses(ctx: Context<InitializeMiningBonuses>) -> Result<()> {
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        let info = ctx.accounts.shop.to_account_info();
        let flags = if info.owner == ctx.program_id {
            let data = info.try_borrow_data()?;
            let shop = ShopInventory::try_deserialize(&mut &data[..])?;
            require_keys_eq!(shop.owner, ctx.accounts.owner.key(), StoreError::InvalidDestinations);
            require_keys_eq!(shop.config, ctx.accounts.config.key(), StoreError::InvalidDestinations);
            require!(shop.counts[2] == u32::from(ctx.accounts.laboratories.labs), StoreError::InvalidItem);
            [shop.counts[0] > 0, shop.counts[1] > 0]
        } else {
            require!(info.owner == &system_program::ID && info.data_is_empty() && ctx.accounts.laboratories.labs == 0, StoreError::InvalidItem);
            [false, false]
        };
        // Accrue the old rate before enabling bonuses; never backdate purchases.
        settle_labs(&mut ctx.accounts.player, &ctx.accounts.laboratories, Clock::get()?.unix_timestamp,reward_start)?;
        ctx.accounts.bonuses.tools = flags[0];
        ctx.accounts.bonuses.server = flags[1];
        Ok(())
    }
    pub fn recover_vip_bonus(ctx: Context<RecoverVipBonus>) -> Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps,ctx.remaining_accounts)?;
        let now = Clock::get()?.unix_timestamp;
        let r = &ctx.accounts.receipt;
        require!(r.item == 6 && r.timestamp <= now && ctx.accounts.player.premium[6] > 0, StoreError::InvalidItem);
        let bps = match r.price { 51_000_000 => 500, 306_000_000 => 3000, _ => return err!(StoreError::InvalidItem) };
        let until = r.timestamp.checked_add(2_592_000).ok_or(StoreError::Overflow)?;
        require!(until > now && until > ctx.accounts.bonuses.vip_until, StoreError::InvalidItem);
        settle_cycle_with_technology(&mut ctx.accounts.player, &ctx.accounts.laboratories, &ctx.accounts.bonuses, &mut ctx.accounts.cycle, now,reward_start,tech_bps)?;
        ctx.accounts.bonuses.vip_until = until;
        ctx.accounts.bonuses.vip_bps = (ctx.accounts.bonuses.vip_bps & 0x7000) | bps;
        Ok(())
    }
    pub fn register_player(ctx: Context<RegisterPlayer>) -> Result<()> {
        let p = &mut ctx.accounts.player;
        p.owner = ctx.accounts.owner.key(); p.config = ctx.accounts.config.key();
        p.last_update = Clock::get()?.unix_timestamp; Ok(())
    }
    // Test-only provisioning by the configured administrator, never from local saves.
    pub fn grant_equipment(ctx: Context<GrantEquipment>, slot: u8, hacker: u8, laptop: u8) -> Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps,ctx.remaining_accounts)?;
        require!(!ctx.accounts.config.paused, StoreError::Paused);
        require!(hacker < 5 && laptop < 5, StoreError::InvalidEquipment);
        let p = &mut ctx.accounts.player;
        let labs = &mut ctx.accounts.laboratories;
        require_free_slot(p, labs, slot)?;
        settle_cycle_with_technology(p, labs, &ctx.accounts.bonuses, &mut ctx.accounts.cycle, Clock::get()?.unix_timestamp,reward_start,tech_bps)?;
        *mining_slot_mut(p, labs, slot)? = Equipment { active: true, hacker, laptop }; ctx.accounts.cycle.slots[slot as usize]=fresh_condition(laptop)?; Ok(())
    }
    // Devnet onboarding: one deterministic starter pair per newly registered player.
    // Separate PDA prevents repeat grants, even if equipment is subsequently replaced.
    pub fn claim_starter(ctx: Context<ClaimStarter>) -> Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps,ctx.remaining_accounts)?;
        require!(!ctx.accounts.config.paused, StoreError::Paused);
        let p = &mut ctx.accounts.player;
        let labs = &mut ctx.accounts.laboratories;
        require!(active_slots(p, labs) == 0, StoreError::InvalidEquipment);
        settle_cycle_with_technology(p, labs, &ctx.accounts.bonuses, &mut ctx.accounts.cycle, Clock::get()?.unix_timestamp,reward_start,tech_bps)?;
        p.equipment[0] = Equipment { active: true, hacker: 0, laptop: 0 };
        ctx.accounts.cycle.slots[0]=fresh_condition(0)?;
        ctx.accounts.starter.owner = ctx.accounts.owner.key();
        Ok(())
    }
    // Immutable, single-level referral; both parties must be registered.
    pub fn bind_referral(_ctx: Context<BindReferral>) -> Result<()> { Err(error!(StoreError::InvalidItem)) }
    // A referral is bound only during creation of a new player account.
    pub fn register_referred(ctx: Context<RegisterReferred>) -> Result<()> {
        require!(!ctx.accounts.config.paused, StoreError::Paused);
        require_keys_neq!(ctx.accounts.owner.key(),ctx.accounts.referrer.owner,StoreError::InvalidDestinations);
        let p=&mut ctx.accounts.player;
        p.owner=ctx.accounts.owner.key();p.config=ctx.accounts.config.key();p.last_update=Clock::get()?.unix_timestamp;
        ctx.accounts.referral.owner=p.owner;ctx.accounts.referral.referrer=ctx.accounts.referrer.owner;
        Ok(())
    }
    // Quote arithmetic shared by future oracle-verified settlement.
    // No payment instruction is enabled until the oracle is integrated.
    // Independent exchange inventory; no access to mining reserves.
    pub fn initialize_exchange(ctx: Context<InitializeExchange>, currency: u8) -> Result<()> {
        require!(ctx.accounts.config.paused, StoreError::Paused);
        require!(currency < 2 && ctx.accounts.mint.decimals == 6, StoreError::InvalidMint);
        let expected = if currency == 0 { ctx.accounts.config.mint } else {
            let info = ctx.accounts.usdi.to_account_info();
            let (key, _) = Pubkey::find_program_address(&[b"usdi", ctx.accounts.config.key().as_ref()], ctx.program_id);
            require_keys_eq!(info.key(), key, StoreError::InvalidMint);
            require_keys_eq!(*info.owner, *ctx.program_id, StoreError::InvalidMint);
            let data = info.try_borrow_data()?;
            UsdiConfig::try_deserialize(&mut &data[..])?.mint
        };
        require_keys_eq!(ctx.accounts.mint.key(), expected, StoreError::InvalidMint);
        Ok(())
    }
    // Devnet operator quote, not a decentralized oracle. Expires after 60 seconds.
    pub fn publish_test_quote(ctx: Context<PublishTestQuote>, sol_usd_micro: u64, hc_sol_lamports_per_token: u64) -> Result<()> {
        require_keys_eq!(ctx.accounts.config.mint, anchor_lang::solana_program::pubkey!("J2Uh2yB9FYjbAH9rCqC14sgRUvuiBtBnP4G6ZiCYPSua"), StoreError::InvalidMint);
        require!(sol_usd_micro > 0 && hc_sol_lamports_per_token > 0, StoreError::InvalidItem);
        ctx.accounts.quote.hc_sol_lamports_per_token = hc_sol_lamports_per_token;
        ctx.accounts.quote.sol_usd_micro = sol_usd_micro;
        ctx.accounts.quote.timestamp = Clock::get()?.unix_timestamp;
        Ok(())
    }
    pub fn initialize_test_quote(ctx: Context<InitializeTestQuote>) -> Result<()> {
        Ok(())
    }
    pub fn exchange_buy_test(ctx: Context<ExchangeBuyTest>, currency: u8, lamports: u64, min_units: u64, max_total: u64) -> Result<()> {
        Err(error!(StoreError::InvalidItem))
    }
    // Separate USDI mint and vault; existing Config and Player layouts are unchanged.
    pub fn initialize_usdi(ctx: Context<InitializeUsdi>) -> Result<()> {
        require!(ctx.accounts.config.paused, StoreError::Paused);
        require_keys_neq!(ctx.accounts.mint.key(), ctx.accounts.config.mint, StoreError::InvalidMint);
        require!(ctx.accounts.mint.decimals == 6, StoreError::InvalidMint);
        ctx.accounts.usdi.mint = ctx.accounts.mint.key();
        Ok(())
    }
    // Devnet-only manual fulfillment by the official operator.
    // Not a random draw: paid box sales remain disabled until verifiable randomness is integrated.
    pub fn fulfill_test_box(_ctx:Context<FulfillTestBox>,_rarity:u8)->Result<()> {Err(error!(StoreError::InvalidItem))}
    // Equip two owned inventory items in an unused mining slot.
    pub fn equip_pair(ctx: Context<EquipPair>, slot: u8) -> Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps,ctx.remaining_accounts)?;
        require!(!ctx.accounts.config.paused, StoreError::Paused);
        let p = &mut ctx.accounts.player;
        let labs = &mut ctx.accounts.laboratories;
        require_free_slot(p, labs, slot)?;
        let h = &mut ctx.accounts.hacker;
        let l = &mut ctx.accounts.laptop;
        require!(h.kind == 0 && l.kind == 1 && h.rarity < 5 && l.rarity < 5 && !h.equipped && !l.equipped, StoreError::InvalidEquipment);
        require_keys_neq!(h.key(), l.key(), StoreError::InvalidEquipment);
        settle_cycle_with_technology(p, labs, &ctx.accounts.bonuses, &mut ctx.accounts.cycle, Clock::get()?.unix_timestamp,reward_start,tech_bps)?;
        *mining_slot_mut(p, labs, slot)? = Equipment { active: true, hacker: h.rarity, laptop: l.rarity };
        ctx.accounts.cycle.slots[slot as usize]=SlotCondition { energy:ctx.accounts.hacker_condition.remaining.min(ENERGY_MAX),wear:ctx.accounts.laptop_condition.remaining.min(notebook_lifetime(l.rarity)?),resting:false };
        h.equipped = true;
        l.equipped = true;
        ctx.accounts.assignment.hacker = h.key();
        ctx.accounts.assignment.laptop = l.key();
        Ok(())
    }
    // Convert an existing legacy pair into individual inventory items atomically.
    // The canonical assignment must not exist; only the owner can clear an active slot.
    // No extra rewards, fresh durability, or token transfers are created.
    pub fn check_legacy_equipment_v1(_ctx: Context<CheckBoxLayoutV2>) -> Result<()> { Ok(()) }
    pub fn unequip_legacy_pair(ctx: Context<UnequipLegacyPair>, slot: u8, _nonce: [u8;8]) -> Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps,ctx.remaining_accounts)?;
        let assignment=ctx.accounts.assignment.to_account_info();
        require!(assignment.owner==&system_program::ID && assignment.data_is_empty(), StoreError::InvalidEquipment);
        let p=&mut ctx.accounts.player;
        let labs=&mut ctx.accounts.laboratories;
        let cycle=&mut ctx.accounts.cycle;
        let (equipment,state)=release_legacy_slot_with_technology(p,labs,&ctx.accounts.bonuses,cycle,slot,Clock::get()?.unix_timestamp,reward_start,tech_bps)?;
        let owner=ctx.accounts.owner.key();
        let h=&mut ctx.accounts.hacker;
        h.owner=owner; h.kind=0; h.rarity=equipment.hacker; h.equipped=false;
        let l=&mut ctx.accounts.laptop;
        l.owner=owner; l.kind=1; l.rarity=equipment.laptop; l.equipped=false;
        ctx.accounts.hacker_condition.remaining=state.energy;
        ctx.accounts.laptop_condition.remaining=state.wear;
        Ok(())
    }
    pub fn unequip_pair(ctx: Context<UnequipPair>, slot: u8) -> Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps,ctx.remaining_accounts)?;
        let p = &mut ctx.accounts.player;
        let labs = &mut ctx.accounts.laboratories;
        require!(mining_slot_mut(p, labs, slot)?.active && ctx.accounts.hacker.equipped && ctx.accounts.laptop.equipped, StoreError::InvalidEquipment);
        settle_cycle_with_technology(p, labs, &ctx.accounts.bonuses, &mut ctx.accounts.cycle, Clock::get()?.unix_timestamp,reward_start,tech_bps)?;
        let state=ctx.accounts.cycle.slots[slot as usize];
        ctx.accounts.hacker_condition.remaining=state.energy;
        ctx.accounts.laptop_condition.remaining=state.wear;
        ctx.accounts.cycle.slots[slot as usize]=SlotCondition::default();
        *mining_slot_mut(p, labs, slot)? = Equipment::default();
        ctx.accounts.hacker.equipped = false;
        ctx.accounts.laptop.equipped = false;
        Ok(())
    }
    // Purchase an unopened box. Opening is deliberately separate from payment.
    pub fn buy_box(ctx: Context<BuyBox>, kind: u8, currency: u8, order: u64) -> Result<()> {
        Err(error!(StoreError::InvalidItem))
    }
    // Map an oracle's uniformly distributed bytes to exact rarity weights.
    // Reject 200..255 rather than introducing modulo bias.
    // This helper does not authenticate an oracle; callers must do that separately.
    pub fn buy_box_internal(_ctx: Context<BuyBoxInternal>, _kind:u8,_currency:u8,_order:u64)->Result<()> {Err(error!(StoreError::InvalidItem))}
    pub fn buy_box_random(_ctx: Context<BuyBoxRandom>, _kind:u8, _currency:u8, _order:u64)->Result<()> {Err(error!(StoreError::InvalidItem))}
    pub fn buy_box_orao(ctx: Context<BuyBoxOrao>, kind: u8, currency: u8, order: u64, seed: [u8;32]) -> Result<()> {
        require!(!ctx.accounts.config.paused, StoreError::Paused);
        require!(currency < 2 && ctx.accounts.config.mint == anchor_lang::solana_program::pubkey!("J2Uh2yB9FYjbAH9rCqC14sgRUvuiBtBnP4G6ZiCYPSua"), StoreError::InvalidMint);
        let price = box_price(kind, currency)?;
        if kind==0 { reserve_character(&mut ctx.accounts.character_registry)?; }
        let config_key = ctx.accounts.config.key();
        let owner_key = ctx.accounts.owner.key();
        let (referral_key, _) = Pubkey::find_program_address(&[b"referral", config_key.as_ref(), owner_key.as_ref()], ctx.program_id);
        require_keys_eq!(ctx.accounts.referral.key(), referral_key, StoreError::InvalidDestinations);
        let referral_info = ctx.accounts.referral.to_account_info();
        let referred = referral_info.owner == ctx.program_id;
        if referred {
            let data = referral_info.try_borrow_data()?;
            let link = Referral::try_deserialize(&mut &data[..])?;
            require_keys_eq!(link.owner, owner_key, StoreError::InvalidDestinations);
            require_keys_eq!(ctx.accounts.affiliate.owner, link.referrer, StoreError::InvalidDestinations);
        } else {
            require!(referral_info.data_is_empty() && referral_info.owner == &system_program::ID, StoreError::InvalidDestinations);
        }
        let mint_key = ctx.accounts.mint.key();
        let reserve_seed: &[u8] = if currency == 0 {
            require_keys_eq!(mint_key, ctx.accounts.config.mint, StoreError::InvalidMint);
            b"reserve"
        } else {
            let (key, _) = Pubkey::find_program_address(&[b"usdi", config_key.as_ref()], ctx.program_id);
            require_keys_eq!(ctx.accounts.usdi.key(), key, StoreError::InvalidMint);
            let info = ctx.accounts.usdi.to_account_info();
            require_keys_eq!(*info.owner, *ctx.program_id, StoreError::InvalidMint);
            let data = info.try_borrow_data()?;
            let usdi = UsdiConfig::try_deserialize(&mut &data[..])?;
            require_keys_eq!(mint_key, usdi.mint, StoreError::InvalidMint);
            b"reserve-usdi"
        };
        let (vault, _) = Pubkey::find_program_address(&[reserve_seed, config_key.as_ref()], ctx.program_id);
        require_keys_eq!(ctx.accounts.vault.key(), vault, StoreError::InvalidDestinations);
        require_keys_neq!(ctx.accounts.source.key(), ctx.accounts.ecosystem.key(), StoreError::InvalidDestinations);
        let (affiliate, reserve, ecosystem) = box_split(price, referred);
        let fee = price / 50 + u64::from(price % 50 != 0);
        require!(ctx.accounts.source.amount >= price, StoreError::InsufficientReserve);
        let reserve = reserve.checked_add(fee).ok_or(StoreError::Overflow)?;
        let ecosystem = ecosystem.checked_sub(fee).ok_or(StoreError::Overflow)?;
        let bump = [ctx.bumps.config];
        let seeds: &[&[u8]] = &[b"config", OFFICIAL_CREATOR.as_ref(), &bump];
        for (to, amount) in [(ctx.accounts.affiliate.to_account_info(), affiliate), (ctx.accounts.vault.to_account_info(), reserve), (ctx.accounts.ecosystem.to_account_info(), ecosystem)] {
            if amount > 0 {
                token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
                    from: ctx.accounts.source.to_account_info(), mint: ctx.accounts.mint.to_account_info(),
                    to, authority: ctx.accounts.config.to_account_info(),
                }, &[seeds]), amount, 6)?;
            }
        }
        let receipt = &mut ctx.accounts.box_receipt;
        receipt.owner = owner_key; receipt.kind = kind; receipt.currency = currency;
        receipt.order = order; receipt.price = price; receipt.opened = false;
        request_orao(&ctx.accounts.owner.to_account_info(), &ctx.accounts.network.to_account_info(), &ctx.accounts.oracle_treasury.to_account_info(), &ctx.accounts.randomness.to_account_info(), &ctx.accounts.system_program.to_account_info(), &ctx.accounts.orao_program.to_account_info(), seed)?;
        ctx.accounts.orao_request.receipt=receipt.key();
        ctx.accounts.orao_request.seed=seed;
        ctx.accounts.orao_request.randomness=ctx.accounts.randomness.key();
        Ok(())
    }
    pub fn reveal_box_random(ctx: Context<RevealBoxRandom>) -> Result<()> {
        require!(ctx.accounts.orao_request.data_is_empty() && ctx.accounts.orao_request.owner==&system_program::ID,StoreError::InvalidItem);
        let receipt=&mut ctx.accounts.box_receipt;
        let sb=read_switchboard(&ctx.accounts.randomness.to_account_info())?;
        let request=&ctx.accounts.request;
        let rarity=validated_box_rarity(receipt.opened, request, &sb, ctx.accounts.owner.key(), Clock::get()?.slot)?;
        let item=&mut ctx.accounts.item;
        item.owner=receipt.owner;item.kind=receipt.kind;item.rarity=rarity;item.equipped=false;
        receipt.opened=true;
        Ok(())
    }
    pub fn migrate_box_orao(ctx: Context<MigrateBoxOrao>, seed:[u8;32])->Result<()> {
        require!(!ctx.accounts.box_receipt.opened,StoreError::InvalidItem);
        let sb=read_switchboard(&ctx.accounts.old_randomness.to_account_info())?;
        let old=&ctx.accounts.old_request;
        require!(sb.seed==old.seed && sb.hash==old.hash && sb.oracle==old.oracle && sb.reveal<=sb.seed,StoreError::InvalidItem);
        require_keys_eq!(sb.authority,ctx.accounts.owner.key(),StoreError::InvalidDestinations);
        request_orao(&ctx.accounts.owner.to_account_info(),&ctx.accounts.network.to_account_info(),&ctx.accounts.oracle_treasury.to_account_info(),&ctx.accounts.randomness.to_account_info(),&ctx.accounts.system_program.to_account_info(),&ctx.accounts.orao_program.to_account_info(),seed)?;
        let request=&mut ctx.accounts.orao_request;
        request.receipt=ctx.accounts.box_receipt.key();request.seed=seed;request.randomness=ctx.accounts.randomness.key();
        Ok(())
    }
    pub fn reveal_box_orao(ctx:Context<RevealBoxOrao>)->Result<()> {
        let receipt=&mut ctx.accounts.box_receipt;
        require!(!receipt.opened,StoreError::InvalidItem);
        let request=&ctx.accounts.orao_request;
        require!(receipt.kind!=0 || request.to_account_info().data_len()==104,StoreError::InvalidItem);
        let info=ctx.accounts.randomness.to_account_info();
        require_keys_eq!(*info.owner,ORAO_ID,StoreError::InvalidItem);
        require_keys_eq!(orao_address(&request.seed),info.key(),StoreError::InvalidItem);
        let rarity=orao_rarity(&info.try_borrow_data()?,ctx.accounts.owner.key(),&request.seed)?;
        let item=&mut ctx.accounts.item;
        item.owner=receipt.owner;item.kind=receipt.kind;item.rarity=rarity;item.equipped=false;receipt.opened=true;
        Ok(())
    }

    pub fn initialize_character_registry(ctx:Context<InitializeCharacterRegistry>)->Result<()> {
        ctx.accounts.registry.issued=[0;150];
        ctx.accounts.registry.pending=0;
        Ok(())
    }
    // Devnet-only, one-time pool of 40 genuine catalog identities for paid creators.
    // Mark them in the existing registry so normal box draws can never issue them.
    pub fn initialize_creator_epic_pool(ctx:Context<InitializeCreatorEpicPool>)->Result<()> {
        ctx.accounts.pool.ids=reserve_creator_epics(&mut ctx.accounts.registry)?;
        ctx.accounts.pool.next=0;
        Ok(())
    }
    // A genuine receipt from the independent Creator Rewards program is required.
    // The recipient is immutable, even when a third party pays the account rent.
    pub fn claim_creator_epic(ctx:Context<ClaimCreatorEpic>)->Result<()> {
        require!(!ctx.accounts.config.paused,StoreError::Paused);
        let wallet=ctx.accounts.recipient.key();
        require_keys_neq!(wallet,OFFICIAL_CREATOR,StoreError::InvalidCreator);
        let receipt=ctx.accounts.creator_receipt.to_account_info();
        let data=receipt.try_borrow_data()?;
        require!(data.len()==152 && data[..8]==[82,79,45,221,84,142,2,49] && data[8..40]==wallet.to_bytes() && data[144..152]==25_000_000_000u64.to_le_bytes(),StoreError::InvalidItem);
        let pool=&mut ctx.accounts.pool;
        require!(pool.next<40,StoreError::InsufficientReserve);
        let id=pool.ids[pool.next as usize];
        require!((851..=1050).contains(&id),StoreError::InvalidItem);
        pool.next=pool.next.checked_add(1).ok_or(StoreError::Overflow)?;
        let item=&mut ctx.accounts.item;
        item.owner=wallet; item.kind=0; item.rarity=2; item.equipped=false;
        let [hp,attack,defense,mana]=CHARACTER_STATS[id as usize-1];
        let identity=&mut ctx.accounts.identity;
        identity.item=item.key(); identity.id=id; identity.hp=hp; identity.attack=attack; identity.defense=defense; identity.mana=mana;
        ctx.accounts.condition.remaining=ENERGY_MAX;
        Ok(())
    }
    pub fn reveal_character_orao(ctx:Context<RevealCharacterOrao>)->Result<()> {
        let receipt=&mut ctx.accounts.box_receipt;
        require!(!receipt.opened && receipt.kind==0,StoreError::InvalidItem);
        let request=&ctx.accounts.orao_request;
        require!(request.to_account_info().data_len()==105,StoreError::InvalidItem);
        let info=ctx.accounts.randomness.to_account_info();
        require_keys_eq!(*info.owner,ORAO_ID,StoreError::InvalidItem);
        require_keys_eq!(orao_address(&request.seed),info.key(),StoreError::InvalidItem);
        let data=info.try_borrow_data()?;
        require!(data.len()>=137 && data[..8]==[139,239,184,215,227,86,191,226] && data[8]==1,StoreError::InvalidItem);
        require!(data[9..41]==ctx.accounts.owner.key().to_bytes() && data[41..73]==request.seed[..],StoreError::InvalidItem);
        let (id,rarity)=issue_character(&mut ctx.accounts.registry,&data[73..137])?;
        let item=&mut ctx.accounts.item;
        item.owner=receipt.owner;item.kind=0;item.rarity=rarity;item.equipped=false;
        let [hp,attack,defense,mana]=CHARACTER_STATS[id as usize-1];
        let identity=&mut ctx.accounts.identity;
        identity.item=item.key();identity.id=id;identity.hp=hp;identity.attack=attack;identity.defense=defense;identity.mana=mana;
        receipt.opened=true;
        Ok(())
    }
    // Personal custody is isolated from mining rewards.
    pub fn initialize_sol_wallet(ctx: Context<InitializeSolWallet>) -> Result<()> {
        ctx.accounts.wallet.owner = ctx.accounts.owner.key();
        Ok(())
    }
    pub fn deposit_sol(ctx: Context<PersonalSol>, amount: u64) -> Result<()> {
        require!(!ctx.accounts.config.paused && amount > 0, StoreError::InvalidItem);
        system_program::transfer(CpiContext::new(ctx.accounts.system_program.to_account_info(), Transfer {
            from: ctx.accounts.owner.to_account_info(), to: ctx.accounts.wallet.to_account_info(),
        }), amount)?;
        Ok(())
    }
    pub fn withdraw_sol(ctx: Context<PersonalSol>, amount: u64) -> Result<()> {
        require!(!ctx.accounts.config.paused && amount > 0, StoreError::InvalidItem);
        let wallet = ctx.accounts.wallet.to_account_info();
        let owner = ctx.accounts.owner.to_account_info();
        let rent = Rent::get()?.minimum_balance(wallet.data_len());
        let remaining = wallet.lamports().checked_sub(amount).ok_or(StoreError::InsufficientReserve)?;
        require!(remaining >= rent, StoreError::InsufficientReserve);
        let fee = amount / 50 + u64::from(amount % 50 != 0);
        require!(amount > fee, StoreError::InvalidItem);
        let treasury = ctx.accounts.treasury.to_account_info();
        if owner.key()==treasury.key() {
            let after=owner.lamports().checked_add(amount).ok_or(StoreError::Overflow)?;
            **wallet.try_borrow_mut_lamports()?=remaining;
            **owner.try_borrow_mut_lamports()?=after;
            return Ok(());
        }
        **wallet.try_borrow_mut_lamports()? = remaining;
        let owner_after = owner.lamports().checked_add(amount-fee).ok_or(StoreError::Overflow)?;
        let treasury_after = treasury.lamports().checked_add(fee).ok_or(StoreError::Overflow)?;
        **owner.try_borrow_mut_lamports()? = owner_after;
        **treasury.try_borrow_mut_lamports()? = treasury_after;
        Ok(())
    }
    pub fn initialize_personal_usdi(_ctx: Context<InitializePersonalUsdi>) -> Result<()> { Ok(()) }
    pub fn deposit_usdi(ctx: Context<PersonalUsdi>, amount: u64) -> Result<()> {
        require!(!ctx.accounts.config.paused && amount > 0, StoreError::InvalidItem);
        token::transfer_checked(CpiContext::new(ctx.accounts.token_program.to_account_info(), TransferChecked {
            from: ctx.accounts.external.to_account_info(), mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.vault.to_account_info(), authority: ctx.accounts.owner.to_account_info(),
        }), amount, 6)
    }
    pub fn withdraw_usdi(ctx: Context<PersonalUsdi>, amount: u64) -> Result<()> {
        require!(!ctx.accounts.config.paused, StoreError::Paused);
        let fee = amount / 50 + u64::from(amount % 50 != 0);
        require!(amount > fee && ctx.accounts.vault.amount >= amount, StoreError::InsufficientReserve);
        let bump = [ctx.bumps.config];
        let seeds: &[&[u8]] = &[b"config", OFFICIAL_CREATOR.as_ref(), &bump];
        for (to, units) in [(ctx.accounts.external.to_account_info(), amount-fee), (ctx.accounts.reserve.to_account_info(), fee)] {
            token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
                from: ctx.accounts.vault.to_account_info(), mint: ctx.accounts.mint.to_account_info(),
                to, authority: ctx.accounts.config.to_account_info(),
            }, &[seeds]), units, 6)?;
        }
        Ok(())
    }
    pub fn initialize_sol_pool(ctx: Context<InitializeSolPool>, currency:u8) -> Result<()> {
        require!(ctx.accounts.config.paused, StoreError::Paused);
        require!(currency < 2, StoreError::InvalidItem);
        ctx.accounts.pool.owner = ctx.accounts.admin.key();
        Ok(())
    }
    // Genesis contributions go straight to the canonical USDI/SOL pool.
    pub fn initialize_genesis(ctx:Context<InitializeGenesis>)->Result<()>{
        require_keys_eq!(ctx.accounts.config.mint,anchor_lang::solana_program::pubkey!("J2Uh2yB9FYjbAH9rCqC14sgRUvuiBtBnP4G6ZiCYPSua"),StoreError::InvalidMint);
        require_keys_eq!(ctx.accounts.pool.owner,OFFICIAL_CREATOR,StoreError::InvalidDestinations);
        let m=&mut ctx.accounts.mission;
        m.enabled=false;m.total_sol=0;m.total_usd=0;m.contributors=0;Ok(())
    }
    pub fn set_genesis_enabled(ctx:Context<SetGenesisEnabled>,enabled:bool)->Result<()>{
        // The former donation-only flow must not accept funds under the redeemable-liquidity rules.
        require!(!enabled,StoreError::InvalidItem);
        ctx.accounts.mission.enabled=enabled;Ok(())
    }
    pub fn initialize_genesis_contributor(ctx:Context<InitializeGenesisContributor>)->Result<()>{
        require!(GENESIS_REDEMPTION_READY&&!ctx.accounts.config.paused&&ctx.accounts.mission.enabled,StoreError::Paused);
        ctx.accounts.contributor.owner=ctx.accounts.owner.key();Ok(())
    }
    pub fn contribute_genesis(ctx:Context<ContributeGenesis>,lamports:u64,expected_sol:u64)->Result<()>{
        require!(GENESIS_REDEMPTION_READY&&!ctx.accounts.config.paused&&ctx.accounts.mission.enabled,StoreError::Paused);
        require_keys_eq!(ctx.accounts.config.mint,anchor_lang::solana_program::pubkey!("J2Uh2yB9FYjbAH9rCqC14sgRUvuiBtBnP4G6ZiCYPSua"),StoreError::InvalidMint);
        require_keys_eq!(ctx.accounts.pool.owner,OFFICIAL_CREATOR,StoreError::InvalidDestinations);
        let m=&mut ctx.accounts.mission;let donor=&mut ctx.accounts.contributor;
        require!(m.total_usd<GENESIS_GOAL&&donor.total_sol==expected_sol,StoreError::InvalidItem);
        let value=genesis_usd(lamports,read_sol_usd(&ctx.accounts.oracle.to_account_info(),Clock::get()?.unix_timestamp)?)?;
        let next=donor.total_sol.checked_add(lamports).ok_or(StoreError::Overflow)?;
        let sol=m.total_sol.checked_add(lamports).ok_or(StoreError::Overflow)?;
        let usd=m.total_usd.checked_add(value).ok_or(StoreError::Overflow)?;
        if donor.total_sol==0 {m.contributors=m.contributors.checked_add(1).ok_or(StoreError::Overflow)?;}
        system_program::transfer(CpiContext::new(ctx.accounts.system_program.to_account_info(),Transfer{from:ctx.accounts.owner.to_account_info(),to:ctx.accounts.pool.to_account_info()}),lamports)?;
        donor.total_sol=next;m.total_sol=sol;m.total_usd=usd;
        if usd>=GENESIS_GOAL {m.enabled=false;} Ok(())
    }
    // Redeemable Genesis v2. Legacy donation instructions remain disabled.
    pub fn initialize_genesis_liquidity(ctx:Context<InitializeGenesisLiquidity>)->Result<()> {
        require!(ctx.accounts.config.paused,StoreError::Paused);
        require_keys_eq!(ctx.accounts.config.mint,anchor_lang::solana_program::pubkey!("J2Uh2yB9FYjbAH9rCqC14sgRUvuiBtBnP4G6ZiCYPSua"),StoreError::InvalidMint);
        let old=ctx.accounts.legacy.to_account_info();
        if old.owner==ctx.program_id {
            let d=old.try_borrow_data()?;
            let legacy=GenesisMission::try_deserialize(&mut &d[..])?;
            require!(!legacy.enabled&&legacy.total_sol==0&&legacy.total_usd==0&&legacy.contributors==0,StoreError::InvalidItem);
        } else {
            require!(old.owner==&system_program::ID&&old.data_is_empty(),StoreError::InvalidItem);
        }
        ctx.accounts.mission.enabled=false;
        Ok(())
    }
    pub fn set_genesis_liquidity_enabled(ctx:Context<ManageGenesisLiquidity>,enabled:bool)->Result<()> {
        ctx.accounts.mission.enabled=enabled;Ok(())
    }
    pub fn initialize_genesis_position(ctx:Context<InitializeGenesisPosition>)->Result<()> {
        require!(ctx.accounts.mission.enabled&&!ctx.accounts.config.paused,StoreError::Paused);
        ctx.accounts.position.owner=ctx.accounts.owner.key();Ok(())
    }
    // External deposits deliberately disabled. Use the player's internal SOL and USDI vaults.
    pub fn deposit_genesis_liquidity(_ctx:Context<ChangeGenesisLiquidity>,_lamports:u64,_usdi_units:u64,_min_shares:u64)->Result<()> {
        Err(error!(StoreError::InvalidItem))
    }
    // Legacy shared-pool deposits are retired. Existing positions may still redeem.
    pub fn deposit_genesis_internal(_ctx:Context<DepositGenesisInternal>,_lamports:u64,_usdi_units:u64,_min_shares:u64)->Result<()> {
        Err(error!(StoreError::InvalidItem))
    }
    // Principal is held in an owner-specific program PDA and SPL vault, never in the DEX.
    pub fn initialize_genesis_principal(ctx:Context<InitializeGenesisPrincipal>)->Result<()> {
        require!(ctx.accounts.mission.enabled&&!ctx.accounts.config.paused,StoreError::Paused);
        require!(ctx.accounts.mission.community_shares==0&&ctx.accounts.mission.total_shares==0,StoreError::InvalidItem);
        ctx.accounts.principal.owner=ctx.accounts.owner.key();
        Ok(())
    }
    // One-time, Devnet-only correction for the audited sole legacy contributor.
    // The creator is both pool administrator and position owner. No arbitrary
    // beneficiary or amount is accepted. Initializing the PDA prevents replay.
    pub fn migrate_genesis_creator_principal(ctx:Context<MigrateGenesisCreatorPrincipal>)->Result<()> {
        require!(ctx.accounts.config.paused&&!ctx.accounts.mission.enabled,StoreError::Paused);
        require_keys_eq!(ctx.accounts.config.admin,ctx.accounts.owner.key(),StoreError::InvalidDestinations);
        require_keys_eq!(ctx.accounts.pool.owner,OFFICIAL_CREATOR,StoreError::InvalidDestinations);
        let m=&mut ctx.accounts.mission;let old=&mut ctx.accounts.legacy_position;
        let (sol,units)=genesis_creator_migration_amount(m,old)?;
        let pool=ctx.accounts.pool.to_account_info();
        let vault=ctx.accounts.principal.to_account_info();
        let remaining=pool.lamports().checked_sub(sol).ok_or(StoreError::InsufficientReserve)?;
        require!(remaining>=Rent::get()?.minimum_balance(pool.data_len())&&ctx.accounts.token_pool.amount>=units,StoreError::InsufficientReserve);
        let after=vault.lamports().checked_add(sol).ok_or(StoreError::Overflow)?;
        let principal=&mut ctx.accounts.principal;
        principal.owner=ctx.accounts.owner.key();
        principal.sol=sol;principal.usdi=units;principal.active_usd=old.active_usd;
        old.shares=0;old.active_usd=0;
        m.total_shares=0;m.community_shares=0;
        // The contributor, USD cost basis, tier and community reward stay unchanged.
        **pool.try_borrow_mut_lamports()?=remaining;
        **vault.try_borrow_mut_lamports()?=after;
        let bump=[ctx.bumps.config];let seeds:&[&[u8]]=&[b"config",OFFICIAL_CREATOR.as_ref(),&bump];
        token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(),TransferChecked{from:ctx.accounts.token_pool.to_account_info(),to:ctx.accounts.principal_usdi.to_account_info(),mint:ctx.accounts.mint.to_account_info(),authority:ctx.accounts.config.to_account_info()},&[seeds]),units,6)?;
        Ok(())
    }
    // The oracle determines actual USDI at execution, bounded by the signed quote.
    pub fn deposit_genesis_principal(ctx:Context<ChangeGenesisPrincipal>,lamports:u64,min_usdi:u64,max_usdi:u64)->Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,ctx.accounts.mission.reward_start,tech_bps,ctx.remaining_accounts)?;
        require!(ctx.accounts.mission.enabled&&!ctx.accounts.config.paused,StoreError::Paused);
        require!(ctx.accounts.mission.community_shares==0&&ctx.accounts.mission.total_shares==0,StoreError::InvalidItem);
        let now=Clock::get()?.unix_timestamp;
        let price=read_sol_usd(&ctx.accounts.oracle.to_account_info(),now)?;
        let units=genesis_bounded_pair(lamports,price,min_usdi,max_usdi)?;
        let value=units.checked_mul(2).ok_or(StoreError::Overflow)?;
        let wallet=ctx.accounts.personal_sol.to_account_info();
        let vault=ctx.accounts.principal.to_account_info();
        let remaining=wallet.lamports().checked_sub(lamports).ok_or(StoreError::InsufficientReserve)?;
        require!(remaining>=Rent::get()?.minimum_balance(wallet.data_len())&&ctx.accounts.personal_usdi.amount>=units,StoreError::InsufficientReserve);
        let m=&mut ctx.accounts.mission;let pos=&mut ctx.accounts.principal;
        settle_cycle_with_technology(&mut ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&mut ctx.accounts.cycle,now,m.reward_start,tech_bps)?;
        if pos.sol==0&&pos.usdi==0 {m.contributors=m.contributors.checked_add(1).ok_or(StoreError::Overflow)?;}
        pos.sol=pos.sol.checked_add(lamports).ok_or(StoreError::Overflow)?;
        pos.usdi=pos.usdi.checked_add(units).ok_or(StoreError::Overflow)?;
        pos.active_usd=pos.active_usd.checked_add(value).ok_or(StoreError::Overflow)?;
        m.active_usd=m.active_usd.checked_add(value).ok_or(StoreError::Overflow)?;
        if m.reward_start==0&&m.active_usd>=GENESIS_GOAL {m.reward_start=now.max(1);}
        genesis_set_tier(&mut ctx.accounts.bonuses,pos.active_usd);
        let after=vault.lamports().checked_add(lamports).ok_or(StoreError::Overflow)?;
        **wallet.try_borrow_mut_lamports()?=remaining;
        **vault.try_borrow_mut_lamports()?=after;
        let bump=[ctx.bumps.config];let seeds:&[&[u8]]=&[b"config",OFFICIAL_CREATOR.as_ref(),&bump];
        token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(),TransferChecked{from:ctx.accounts.personal_usdi.to_account_info(),to:ctx.accounts.principal_usdi.to_account_info(),mint:ctx.accounts.mint.to_account_info(),authority:ctx.accounts.config.to_account_info()},&[seeds]),units,6)?;
        Ok(())
    }
    // A percentage of each recorded principal, independent of price, DEX reserves,
    // admin pause, or oracle availability. 10000 bps returns every remaining unit.
    pub fn withdraw_genesis_principal(ctx:Context<ChangeGenesisPrincipal>,bps:u16,min_sol:u64,min_usdi:u64)->Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,ctx.accounts.mission.reward_start,tech_bps,ctx.remaining_accounts)?;
        require!(ctx.accounts.mission.community_shares==0&&ctx.accounts.mission.total_shares==0,StoreError::InvalidItem);
        let m=&mut ctx.accounts.mission;let pos=&mut ctx.accounts.principal;
        let (sol,units,cost)=genesis_principal_quote(pos.sol,pos.usdi,pos.active_usd,bps)?;
        require!(sol>=min_sol&&units>=min_usdi,StoreError::InsufficientReserve);
        let vault=pos.to_account_info();let wallet=ctx.accounts.personal_sol.to_account_info();
        let remaining=vault.lamports().checked_sub(sol).ok_or(StoreError::InsufficientReserve)?;
        require!(remaining>=Rent::get()?.minimum_balance(vault.data_len())&&ctx.accounts.principal_usdi.amount>=units,StoreError::InsufficientReserve);
        settle_cycle_with_technology(&mut ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&mut ctx.accounts.cycle,Clock::get()?.unix_timestamp,m.reward_start,tech_bps)?;
        pos.sol=pos.sol.checked_sub(sol).ok_or(StoreError::Overflow)?;
        pos.usdi=pos.usdi.checked_sub(units).ok_or(StoreError::Overflow)?;
        pos.active_usd=pos.active_usd.checked_sub(cost).ok_or(StoreError::Overflow)?;
        m.active_usd=m.active_usd.checked_sub(cost).ok_or(StoreError::Overflow)?;
        if pos.sol==0&&pos.usdi==0 {require!(pos.active_usd==0,StoreError::InvalidItem);m.contributors=m.contributors.checked_sub(1).ok_or(StoreError::Overflow)?;}
        genesis_set_tier(&mut ctx.accounts.bonuses,pos.active_usd);
        let after=wallet.lamports().checked_add(sol).ok_or(StoreError::Overflow)?;
        **vault.try_borrow_mut_lamports()?=remaining;
        **wallet.try_borrow_mut_lamports()?=after;
        if units>0 {
            let bump=[ctx.bumps.config];let seeds:&[&[u8]]=&[b"config",OFFICIAL_CREATOR.as_ref(),&bump];
            token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(),TransferChecked{from:ctx.accounts.principal_usdi.to_account_info(),to:ctx.accounts.personal_usdi.to_account_info(),mint:ctx.accounts.mint.to_account_info(),authority:ctx.accounts.config.to_account_info()},&[seeds]),units,6)?;
        }
        Ok(())
    }
    // Withdrawals do not require a live oracle, mission enabled, or unpaused economy.
    pub fn withdraw_genesis_liquidity(ctx:Context<ChangeGenesisLiquidity>,shares:u64,min_sol:u64,min_usdi:u64)->Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,ctx.accounts.mission.reward_start,tech_bps,ctx.remaining_accounts)?;
        require!(shares>0,StoreError::InvalidItem);
        require_keys_eq!(ctx.accounts.pool.owner,OFFICIAL_CREATOR,StoreError::InvalidDestinations);
        let pool=ctx.accounts.pool.to_account_info();
        let owner=ctx.accounts.owner.to_account_info();
        let sol=pool.lamports().checked_sub(Rent::get()?.minimum_balance(pool.data_len())).ok_or(StoreError::InsufficientReserve)?;
        let m=&mut ctx.accounts.mission;let pos=&mut ctx.accounts.position;
        require!(shares<=pos.shares&&pos.shares<=m.community_shares&&m.community_shares<=m.total_shares,StoreError::InvalidItem);
        let out_sol=genesis_share_amount(sol,shares,m.total_shares).ok_or(StoreError::InvalidItem)?;
        let out_usdi=genesis_share_amount(ctx.accounts.token_pool.amount,shares,m.total_shares).ok_or(StoreError::InvalidItem)?;
        require!((out_sol>0||out_usdi>0)&&out_sol>=min_sol&&out_usdi>=min_usdi,StoreError::InsufficientReserve);
        let cost=genesis_redeemed_cost(pos.active_usd,shares,pos.shares).ok_or(StoreError::InvalidItem)?;
        settle_cycle_with_technology(&mut ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&mut ctx.accounts.cycle,Clock::get()?.unix_timestamp,m.reward_start,tech_bps)?;
        pos.shares=pos.shares.checked_sub(shares).ok_or(StoreError::Overflow)?;
        pos.active_usd=pos.active_usd.checked_sub(cost).ok_or(StoreError::Overflow)?;
        m.community_shares=m.community_shares.checked_sub(shares).ok_or(StoreError::Overflow)?;
        m.total_shares=m.total_shares.checked_sub(shares).ok_or(StoreError::Overflow)?;
        m.active_usd=m.active_usd.checked_sub(cost).ok_or(StoreError::Overflow)?;
        if pos.shares==0 {m.contributors=m.contributors.checked_sub(1).ok_or(StoreError::Overflow)?;}
        if m.community_shares==0 {require!(m.active_usd==0&&m.contributors==0,StoreError::InvalidItem);m.total_shares=0;}
        genesis_set_tier(&mut ctx.accounts.bonuses,pos.active_usd);
        let remaining=pool.lamports().checked_sub(out_sol).ok_or(StoreError::InsufficientReserve)?;
        let after=owner.lamports().checked_add(out_sol).ok_or(StoreError::Overflow)?;
        **pool.try_borrow_mut_lamports()?=remaining;
        **owner.try_borrow_mut_lamports()?=after;
        if out_usdi>0 {
            let bump=[ctx.bumps.config];
            let seeds:&[&[u8]]=&[b"config",OFFICIAL_CREATOR.as_ref(),&bump];
            token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(),TransferChecked{from:ctx.accounts.token_pool.to_account_info(),to:ctx.accounts.destination.to_account_info(),mint:ctx.accounts.mint.to_account_info(),authority:ctx.accounts.config.to_account_info()},&[seeds]),out_usdi,6)?;
        }
        Ok(())
    }
    // Redeem into the same validated personal vaults used for the deposit.
    // Existing positions and legacy withdrawal ABI remain compatible.
    pub fn withdraw_genesis_internal(ctx:Context<DepositGenesisInternal>,shares:u64,min_sol:u64,min_usdi:u64)->Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,ctx.accounts.mission.reward_start,tech_bps,ctx.remaining_accounts)?;
        require!(shares>0,StoreError::InvalidItem);
        require_keys_eq!(ctx.accounts.pool.owner,OFFICIAL_CREATOR,StoreError::InvalidDestinations);
        let pool=ctx.accounts.pool.to_account_info();
        let personal_sol=ctx.accounts.personal_sol.to_account_info();
        let sol=pool.lamports().checked_sub(Rent::get()?.minimum_balance(pool.data_len())).ok_or(StoreError::InsufficientReserve)?;
        let m=&mut ctx.accounts.mission;let pos=&mut ctx.accounts.position;
        require!(shares<=pos.shares&&pos.shares<=m.community_shares&&m.community_shares<=m.total_shares,StoreError::InvalidItem);
        let out_sol=genesis_share_amount(sol,shares,m.total_shares).ok_or(StoreError::InvalidItem)?;
        let out_usdi=genesis_share_amount(ctx.accounts.token_pool.amount,shares,m.total_shares).ok_or(StoreError::InvalidItem)?;
        require!((out_sol>0||out_usdi>0)&&out_sol>=min_sol&&out_usdi>=min_usdi,StoreError::InsufficientReserve);
        let cost=genesis_redeemed_cost(pos.active_usd,shares,pos.shares).ok_or(StoreError::InvalidItem)?;
        settle_cycle_with_technology(&mut ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&mut ctx.accounts.cycle,Clock::get()?.unix_timestamp,m.reward_start,tech_bps)?;
        pos.shares=pos.shares.checked_sub(shares).ok_or(StoreError::Overflow)?;
        pos.active_usd=pos.active_usd.checked_sub(cost).ok_or(StoreError::Overflow)?;
        m.community_shares=m.community_shares.checked_sub(shares).ok_or(StoreError::Overflow)?;
        m.total_shares=m.total_shares.checked_sub(shares).ok_or(StoreError::Overflow)?;
        m.active_usd=m.active_usd.checked_sub(cost).ok_or(StoreError::Overflow)?;
        if pos.shares==0 {m.contributors=m.contributors.checked_sub(1).ok_or(StoreError::Overflow)?;}
        if m.community_shares==0 {require!(m.active_usd==0&&m.contributors==0,StoreError::InvalidItem);m.total_shares=0;}
        genesis_set_tier(&mut ctx.accounts.bonuses,pos.active_usd);
        let remaining=pool.lamports().checked_sub(out_sol).ok_or(StoreError::InsufficientReserve)?;
        let after=personal_sol.lamports().checked_add(out_sol).ok_or(StoreError::Overflow)?;
        **pool.try_borrow_mut_lamports()?=remaining;
        **personal_sol.try_borrow_mut_lamports()?=after;
        if out_usdi>0 {
            let bump=[ctx.bumps.config];
            let seeds:&[&[u8]]=&[b"config",OFFICIAL_CREATOR.as_ref(),&bump];
            token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(),TransferChecked{from:ctx.accounts.token_pool.to_account_info(),to:ctx.accounts.personal_usdi.to_account_info(),mint:ctx.accounts.mint.to_account_info(),authority:ctx.accounts.config.to_account_info()},&[seeds]),out_usdi,6)?;
        }
        Ok(())
    }
    // Administrative withdrawals cannot deplete community-backed USDI/SOL liquidity.
    pub fn withdraw_pool_liquidity(ctx: Context<WithdrawPoolLiquidity>, currency:u8, sol:u64, units:u64) -> Result<()> {
        require!(ctx.accounts.config.paused && currency < 2, StoreError::InvalidItem);
        if currency==1 {
            let mission=ctx.remaining_accounts.first().ok_or(StoreError::InvalidItem)?;
            let (key,_)=Pubkey::find_program_address(&[b"genesis-liquidity-v2",ctx.accounts.config.key().as_ref()],ctx.program_id);
            require_keys_eq!(mission.key(),key,StoreError::InvalidDestinations);
            if mission.owner==ctx.program_id {
                let d=mission.try_borrow_data()?;let m=GenesisLiquidity::try_deserialize(&mut &d[..])?;
                require!(m.community_shares==0,StoreError::InsufficientReserve);
            } else {require!(mission.owner==&system_program::ID&&mission.data_is_empty(),StoreError::InvalidItem);}
        }
        require_keys_eq!(ctx.accounts.config.mint, anchor_lang::solana_program::pubkey!("J2Uh2yB9FYjbAH9rCqC14sgRUvuiBtBnP4G6ZiCYPSua"), StoreError::InvalidMint);
        let pool=ctx.accounts.pool.to_account_info();
        let admin=ctx.accounts.admin.to_account_info();
        let remaining=pool.lamports().checked_sub(sol).ok_or(StoreError::InsufficientReserve)?;
        require!(remaining>=Rent::get()?.minimum_balance(pool.data_len()) && units<=ctx.accounts.token_pool.amount, StoreError::InsufficientReserve);
        let after=admin.lamports().checked_add(sol).ok_or(StoreError::Overflow)?;
        **pool.try_borrow_mut_lamports()?=remaining;
        **admin.try_borrow_mut_lamports()?=after;
        let bump=[ctx.bumps.config];
        let seeds:&[&[u8]]=&[b"config",OFFICIAL_CREATOR.as_ref(),&bump];
        if units>0 {token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(),TransferChecked{from:ctx.accounts.token_pool.to_account_info(),to:ctx.accounts.destination.to_account_info(),mint:ctx.accounts.mint.to_account_info(),authority:ctx.accounts.config.to_account_info()},&[seeds]),units,6)?;}
        Ok(())
    }
    pub fn swap_sol_internal(ctx: Context<SwapSolInternal>, currency: u8, sell_sol: bool, input: u64, minimum: u64) -> Result<()> {
        require!(!ctx.accounts.config.paused && currency == 0, StoreError::InvalidItem);
        require_keys_eq!(ctx.accounts.config.mint, anchor_lang::solana_program::pubkey!("J2Uh2yB9FYjbAH9rCqC14sgRUvuiBtBnP4G6ZiCYPSua"), StoreError::InvalidMint);
        let pool_info = ctx.accounts.pool.to_account_info();
        let sol_reserve = pool_info.lamports().checked_sub(Rent::get()?.minimum_balance(pool_info.data_len())).ok_or(StoreError::InsufficientReserve)?;
        let token_reserve = ctx.accounts.token_pool.amount;
        let (rin,rout) = if sell_sol {(sol_reserve,token_reserve)} else {(token_reserve,sol_reserve)};
        let (output,_) = amm_output(rin,rout,input).ok_or(StoreError::InsufficientReserve)?;
        require!(minimum > 0 && output >= minimum, StoreError::InvalidItem);
        let (sol_source,sol_dest,sol_amount,token_source,token_dest,token_amount,available) = if sell_sol {
            (ctx.accounts.wallet.to_account_info(),ctx.accounts.pool.to_account_info(),input,ctx.accounts.token_pool.to_account_info(),ctx.accounts.personal.to_account_info(),output,ctx.accounts.token_pool.amount)
        } else {
            (ctx.accounts.pool.to_account_info(),ctx.accounts.wallet.to_account_info(),output,ctx.accounts.personal.to_account_info(),ctx.accounts.token_pool.to_account_info(),input,ctx.accounts.personal.amount)
        };
        let remaining = sol_source.lamports().checked_sub(sol_amount).ok_or(StoreError::InsufficientReserve)?;
        require!(remaining >= Rent::get()?.minimum_balance(sol_source.data_len()) && available >= token_amount, StoreError::InsufficientReserve);
        let dest_after = sol_dest.lamports().checked_add(sol_amount).ok_or(StoreError::Overflow)?;
        **sol_source.try_borrow_mut_lamports()? = remaining;
        **sol_dest.try_borrow_mut_lamports()? = dest_after;
        let bump = [ctx.bumps.config];
        let seeds: &[&[u8]] = &[b"config",OFFICIAL_CREATOR.as_ref(),&bump];
        token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(),TransferChecked {
            from:token_source,to:token_dest,mint:ctx.accounts.mint.to_account_info(),authority:ctx.accounts.config.to_account_info()
        }, &[seeds]),token_amount,6)?;
        Ok(())
    }
    pub fn swap_usdi_internal(ctx: Context<SwapSolInternal>, currency: u8, sell_sol: bool, input: u64, minimum: u64) -> Result<()> {
        require!(!ctx.accounts.config.paused && currency == 1, StoreError::InvalidItem);
        require_keys_eq!(ctx.accounts.config.mint, anchor_lang::solana_program::pubkey!("J2Uh2yB9FYjbAH9rCqC14sgRUvuiBtBnP4G6ZiCYPSua"), StoreError::InvalidMint);
        let pool_info = ctx.accounts.pool.to_account_info();
        let sol_reserve = pool_info.lamports().checked_sub(Rent::get()?.minimum_balance(pool_info.data_len())).ok_or(StoreError::InsufficientReserve)?;
        let token_reserve = ctx.accounts.token_pool.amount;
        let oracle = ctx.remaining_accounts.first().ok_or(StoreError::InvalidItem)?;
        let price = read_sol_usd(oracle, Clock::get()?.unix_timestamp)?;
        let output = usdi_fixed_output(sell_sol, input, price).ok_or(StoreError::InsufficientReserve)?;
        require!(output <= if sell_sol {token_reserve} else {sol_reserve}, StoreError::InsufficientReserve);
        require!(minimum > 0 && output >= minimum, StoreError::InvalidItem);
        let (sol_source,sol_dest,sol_amount,token_source,token_dest,token_amount,available) = if sell_sol {
            (ctx.accounts.wallet.to_account_info(),ctx.accounts.pool.to_account_info(),input,ctx.accounts.token_pool.to_account_info(),ctx.accounts.personal.to_account_info(),output,ctx.accounts.token_pool.amount)
        } else {
            (ctx.accounts.pool.to_account_info(),ctx.accounts.wallet.to_account_info(),output,ctx.accounts.personal.to_account_info(),ctx.accounts.token_pool.to_account_info(),input,ctx.accounts.personal.amount)
        };
        let remaining = sol_source.lamports().checked_sub(sol_amount).ok_or(StoreError::InsufficientReserve)?;
        require!(remaining >= Rent::get()?.minimum_balance(sol_source.data_len()) && available >= token_amount, StoreError::InsufficientReserve);
        let dest_after = sol_dest.lamports().checked_add(sol_amount).ok_or(StoreError::Overflow)?;
        **sol_source.try_borrow_mut_lamports()? = remaining;
        **sol_dest.try_borrow_mut_lamports()? = dest_after;
        let bump = [ctx.bumps.config];
        let seeds: &[&[u8]] = &[b"config",OFFICIAL_CREATOR.as_ref(),&bump];
        token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(),TransferChecked {
            from:token_source,to:token_dest,mint:ctx.accounts.mint.to_account_info(),authority:ctx.accounts.config.to_account_info()
        }, &[seeds]),token_amount,6)?;
        Ok(())
    }
    pub fn swap_tokens_internal(ctx: Context<SwapTokensInternal>, from: u8, to: u8, input: u64, minimum: u64) -> Result<()> {
        Err(error!(StoreError::InvalidItem))
    }
    pub fn initialize_personal(ctx: Context<InitializePersonal>) -> Result<()> {
        Ok(())
    }
    pub fn deposit_hc(ctx: Context<DepositHc>, amount: u64) -> Result<()> {
        require!(!ctx.accounts.config.paused, StoreError::Paused);
        require!(amount > 0, StoreError::InvalidItem);
        token::transfer_checked(CpiContext::new(ctx.accounts.token_program.to_account_info(), TransferChecked {
            from: ctx.accounts.source.to_account_info(), mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.vault.to_account_info(), authority: ctx.accounts.owner.to_account_info(),
        }), amount, 6)?;
        Ok(())
    }
    // One-time Devnet correction, authorized by the original depositor.
    // Historical transfer must be independently verified before signing.
    pub fn migrate_creator_deposit(ctx: Context<MigrateCreatorDeposit>) -> Result<()> {
        require_keys_eq!(ctx.accounts.mint.key(), anchor_lang::solana_program::pubkey!("J2Uh2yB9FYjbAH9rCqC14sgRUvuiBtBnP4G6ZiCYPSua"), StoreError::InvalidMint);
        let amount = 100_000_000_000u64;
        require!(ctx.accounts.reserve.amount >= amount, StoreError::InsufficientReserve);
        let bump = [ctx.bumps.config];
        let seeds: &[&[u8]] = &[b"config", OFFICIAL_CREATOR.as_ref(), &bump];
        token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
            from: ctx.accounts.reserve.to_account_info(), mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.vault.to_account_info(), authority: ctx.accounts.config.to_account_info(),
        }, &[seeds]), amount, 6)?;
        ctx.accounts.migration.owner = ctx.accounts.owner.key();
        Ok(())
    }
    pub fn withdraw_personal(ctx: Context<WithdrawPersonal>, amount: u64) -> Result<()> {
        require!(!ctx.accounts.config.paused, StoreError::Paused);
        let fee = amount / 50 + u64::from(amount % 50 != 0);
        require!(amount > fee && ctx.accounts.vault.amount >= amount, StoreError::InsufficientReserve);
        let bump = [ctx.bumps.config];
        let seeds: &[&[u8]] = &[b"config", OFFICIAL_CREATOR.as_ref(), &bump];
        for (to, units) in [(ctx.accounts.destination.to_account_info(), amount-fee), (ctx.accounts.reserve.to_account_info(), fee)] {
            token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
                from: ctx.accounts.vault.to_account_info(), mint: ctx.accounts.mint.to_account_info(),
                to, authority: ctx.accounts.config.to_account_info(),
            }, &[seeds]), units, 6)?;
        }
        Ok(())
    }
    pub fn harvest(ctx: Context<Harvest>) -> Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps,ctx.remaining_accounts)?;
        require!(!ctx.accounts.config.paused, StoreError::Paused);
        let p = &mut ctx.accounts.player;
        settle_cycle_with_technology(p, &ctx.accounts.laboratories, &ctx.accounts.bonuses, &mut ctx.accounts.cycle, Clock::get()?.unix_timestamp,reward_start,tech_bps)?;
        p.internal_hc = p.internal_hc.checked_add(p.pending_hc - game_fee(p.pending_hc)).ok_or(StoreError::Overflow)?;
        p.pending_hc = 0; Ok(())
    }
    // Credit the canonical spendable game vault; migrate already-taxed legacy rewards once.
    pub fn collect_hc(ctx: Context<CollectHc>) -> Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps,ctx.remaining_accounts)?;
        require!(!ctx.accounts.config.paused, StoreError::Paused);
        let p=&mut ctx.accounts.player;
        settle_cycle_with_technology(p,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&mut ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps)?;
        let amount=p.internal_hc.checked_add(p.pending_hc-game_fee(p.pending_hc)).ok_or(StoreError::Overflow)?;
        require!(amount>0 && ctx.accounts.reserve.amount>=amount,StoreError::InsufficientReserve);
        let bump=[ctx.bumps.config];
        let seeds:&[&[u8]]=&[b"config",OFFICIAL_CREATOR.as_ref(),&bump];
        token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(),TransferChecked {
            from:ctx.accounts.reserve.to_account_info(),mint:ctx.accounts.mint.to_account_info(),
            to:ctx.accounts.personal.to_account_info(),authority:ctx.accounts.config.to_account_info(),
        },&[seeds]),amount,6)?;
        p.internal_hc=0;
        p.pending_hc=0;
        Ok(())
    }
    // Permissionless funding uses a standard SPL transfer into the canonical vault.
    pub fn initialize_reserve(ctx: Context<InitializeReserve>) -> Result<()> {
        require!(ctx.accounts.config.paused, StoreError::Paused);
        require!(ctx.accounts.mint.decimals == 6, StoreError::InvalidMint);
        require!(ctx.accounts.mint.mint_authority.is_none() && ctx.accounts.mint.freeze_authority.is_none(), StoreError::InvalidMint);
        Ok(())
    }
    // Settle and pay atomically: insufficient funds roll back all state changes.
    pub fn claim_tokens(ctx: Context<ClaimTokens>) -> Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps,ctx.remaining_accounts)?;
        require!(!ctx.accounts.config.paused, StoreError::Paused);
        let p = &mut ctx.accounts.player;
        settle_cycle_with_technology(p, &ctx.accounts.laboratories, &ctx.accounts.bonuses, &mut ctx.accounts.cycle, Clock::get()?.unix_timestamp,reward_start,tech_bps)?;
        let gross = p.internal_hc.checked_add(p.pending_hc - game_fee(p.pending_hc)).ok_or(StoreError::Overflow)?;
        let amount = gross - game_fee(gross);
        require!(amount > 0 && ctx.accounts.vault.amount >= amount, StoreError::InsufficientReserve);
        let bump = [ctx.bumps.config];
        let seeds: &[&[u8]] = &[b"config", OFFICIAL_CREATOR.as_ref(), &bump];
        token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
            from: ctx.accounts.vault.to_account_info(), mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.destination.to_account_info(), authority: ctx.accounts.config.to_account_info(),
        }, &[seeds]), amount, 6)?;
        p.internal_hc = 0; p.pending_hc = 0;
        Ok(())
    }
    // Independent PDA: preserves the deployed Player account layout.
    pub fn initialize_shop(ctx: Context<InitializeShop>) -> Result<()> {
        ctx.accounts.shop.owner = ctx.accounts.owner.key();
        ctx.accounts.shop.config = ctx.accounts.config.key();
        Ok(())
    }
    pub fn purchase_shop(ctx: Context<PurchaseShop>, item: u8, order: u64, expected_count: u32) -> Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps,ctx.remaining_accounts)?;
        require!(!ctx.accounts.config.paused, StoreError::Paused);
        require!(item < 3, StoreError::InvalidItem);
        let shop = &mut ctx.accounts.shop;
        let labs = &mut ctx.accounts.laboratories;
        require!(shop.counts[2] == labs.labs as u32 && shop.counts[item as usize] == expected_count, StoreError::InvalidItem);
        let total = shop_total(item, expected_count)?;
        require!(item == 2 || expected_count == 0, StoreError::InvalidItem);
        let bonuses = &mut ctx.accounts.bonuses;
        require!(bonuses.tools == (shop.counts[0] > 0) && bonuses.server == (shop.counts[1] > 0), StoreError::InvalidItem);
        settle_cycle_with_technology(&mut ctx.accounts.player, labs, bonuses, &mut ctx.accounts.cycle, Clock::get()?.unix_timestamp,reward_start,tech_bps)?;
        let next = shop.counts[item as usize].checked_add(1).ok_or(StoreError::Overflow)?;
        require!(ctx.accounts.source.amount >= total, StoreError::InsufficientReserve);
        let bump = [ctx.bumps.config];
        let seeds: &[&[u8]] = &[b"config", OFFICIAL_CREATOR.as_ref(), &bump];
        token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
            from: ctx.accounts.source.to_account_info(), mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.reserve.to_account_info(), authority: ctx.accounts.config.to_account_info(),
        }, &[seeds]), total, 6)?;
        shop.counts[item as usize] = next;
        if item == 2 { labs.labs = next as u8; } else if item == 0 { bonuses.tools = true; } else { bonuses.server = true; }
        let receipt = &mut ctx.accounts.receipt;
        receipt.owner = ctx.accounts.owner.key();
        receipt.item = item;
        receipt.order = order;
        receipt.total = total;
        Ok(())
    }
    pub fn purchase(ctx: Context<Purchase>, item: u8, order: u64) -> Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps,ctx.remaining_accounts)?;
        require!(!ctx.accounts.config.paused, StoreError::Paused);
        let price = price_for(item)?;
        // Permanent premium items may only be purchased once. VIP receipts are renewable.
        require!(item == 6 || ctx.accounts.player.premium[item as usize] == 0, StoreError::InvalidItem);
        require_keys_neq!(ctx.accounts.buyer.key(), ctx.accounts.buyback.key(), StoreError::InvalidDestinations);
        require_keys_neq!(ctx.accounts.buyer.key(), ctx.accounts.treasury.key(), StoreError::InvalidDestinations);
        let now = Clock::get()?.unix_timestamp;
        settle_cycle_with_technology(&mut ctx.accounts.player, &ctx.accounts.laboratories, &ctx.accounts.bonuses, &mut ctx.accounts.cycle, now,reward_start,tech_bps)?;
        let buyback = price * 80 / 100; let treasury = price - buyback + game_fee(price);
        for (to, amount) in [(ctx.accounts.buyback.to_account_info(), buyback), (ctx.accounts.treasury.to_account_info(), treasury)] {
            system_program::transfer(CpiContext::new(ctx.accounts.system_program.to_account_info(), Transfer { from: ctx.accounts.buyer.to_account_info(), to }), amount)?;
        }
        let p = &mut ctx.accounts.player;
        p.premium[item as usize] = p.premium[item as usize].checked_add(1).ok_or(StoreError::Overflow)?;
        if item == 6 { ctx.accounts.bonuses.vip_until = now.checked_add(2_592_000).ok_or(StoreError::Overflow)?; ctx.accounts.bonuses.vip_bps = (ctx.accounts.bonuses.vip_bps & 0x7000) | 3000; }
        let r = &mut ctx.accounts.receipt; r.buyer = ctx.accounts.buyer.key(); r.config = ctx.accounts.config.key(); r.item = item; r.order = order; r.price = price + game_fee(price); r.timestamp = Clock::get()?.unix_timestamp;
        emit!(Purchased { buyer: r.buyer, item, order, buyback, treasury }); Ok(())
    }
    // Read-only capability probe: clients must check before paying to create randomness.
    pub fn check_box_layout_v2(_ctx: Context<CheckBoxLayoutV2>) -> Result<()> { Ok(()) }
    // Separate PDA preserves legacy Player and MiningCycle layouts.
    pub fn initialize_technology(ctx:Context<InitializeTechnology>)->Result<()> {
        let t=&mut ctx.accounts.technology;
        t.owner=ctx.accounts.owner.key();
        t.discoveries=0;t.attempts=0;t.pending=false;t.seed=[0;32];
        Ok(())
    }
    pub fn start_technology(ctx:Context<StartTechnology>,seed:[u8;32])->Result<()> {
        require!(!ctx.accounts.config.paused,StoreError::Paused);
        let t=&mut ctx.accounts.technology;
        require!(!t.pending && t.discoveries<TECHNOLOGY_MAX_LEVEL,StoreError::InvalidItem);
        let price=technology_price(t.discoveries);
        require!(ctx.accounts.personal.amount>=price,StoreError::InsufficientReserve);
        let bump=[ctx.bumps.config];
        let seeds:&[&[u8]]=&[b"config",OFFICIAL_CREATOR.as_ref(),&bump];
        token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(),TransferChecked{
            from:ctx.accounts.personal.to_account_info(),mint:ctx.accounts.mint.to_account_info(),
            to:ctx.accounts.reserve.to_account_info(),authority:ctx.accounts.config.to_account_info()
        },&[seeds]),price,6)?;
        request_orao(&ctx.accounts.owner.to_account_info(),&ctx.accounts.network.to_account_info(),&ctx.accounts.oracle_treasury.to_account_info(),&ctx.accounts.randomness.to_account_info(),&ctx.accounts.system_program.to_account_info(),&ctx.accounts.orao_program.to_account_info(),seed)?;
        t.attempts=t.attempts.checked_add(1).ok_or(StoreError::Overflow)?;
        t.pending=true;t.seed=seed;
        Ok(())
    }
    pub fn reveal_technology(ctx:Context<RevealTechnology>)->Result<()> {
        let t=&mut ctx.accounts.technology;
        require!(t.pending && t.discoveries<TECHNOLOGY_MAX_LEVEL,StoreError::InvalidItem);
        let info=ctx.accounts.randomness.to_account_info();
        require_keys_eq!(*info.owner,ORAO_ID,StoreError::InvalidItem);
        require_keys_eq!(orao_address(&t.seed),info.key(),StoreError::InvalidItem);
        let roll=technology_roll(&info.try_borrow_data()?,t.owner,&t.seed)?;
        if roll<technology_chance(t.discoveries) {
            // Settle all accrued production at the OLD bonus before unlocking the new level.
            let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
            credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,technology_bonus_bps(t.discoveries),ctx.remaining_accounts)?;
            settle_cycle_with_technology(&mut ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&mut ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,technology_bonus_bps(t.discoveries))?;
            t.discoveries=t.discoveries.checked_add(1).ok_or(StoreError::Overflow)?;
        }
        t.pending=false;t.seed=[0;32];Ok(())
    }
    pub fn create_military_clan(ctx:Context<CreateMilitaryClan>,name:String,tag:String,_nonce:[u8;8])->Result<()> {
        require!(!ctx.accounts.config.paused,StoreError::Paused);
        require!(!name.trim().is_empty() && name.as_bytes().len()<=32 && (2..=6).contains(&tag.len()) && tag.bytes().all(|b|b.is_ascii_uppercase()||b.is_ascii_digit()),StoreError::InvalidItem);
        require!(ctx.accounts.personal.amount>=CLAN_CREATION_PRICE,StoreError::InsufficientReserve);
        let bump=[ctx.bumps.config];
        let seeds:&[&[u8]]=&[b"config",OFFICIAL_CREATOR.as_ref(),&bump];
        token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(),TransferChecked{
            from:ctx.accounts.personal.to_account_info(),mint:ctx.accounts.mint.to_account_info(),
            to:ctx.accounts.reserve.to_account_info(),authority:ctx.accounts.config.to_account_info()
        },&[seeds]),CLAN_CREATION_PRICE,6)?;
        let c=&mut ctx.accounts.clan;c.leader=ctx.accounts.owner.key();c.name=name;c.tag=tag;c.members=1;
        let m=&mut ctx.accounts.membership;m.owner=ctx.accounts.owner.key();m.clan=c.key();m.hacker=ctx.accounts.hacker.key();m.joined_at=Clock::get()?.unix_timestamp;
        Ok(())
    }
    pub fn invite_military_member(ctx:Context<InviteMilitaryMember>)->Result<()> {
        require!(!ctx.accounts.config.paused,StoreError::Paused);
        require!(ctx.accounts.clan.members>0 && ctx.accounts.clan.members<20,StoreError::InvalidItem);
        let i=&mut ctx.accounts.invite;i.clan=ctx.accounts.clan.key();i.recipient=ctx.accounts.recipient.key();i.payer=ctx.accounts.leader.key();
        Ok(())
    }
    pub fn accept_military_invite(ctx:Context<AcceptMilitaryInvite>)->Result<()> {
        require!(!ctx.accounts.config.paused,StoreError::Paused);
        let c=&mut ctx.accounts.clan;require!(c.members>0 && c.members<20,StoreError::InvalidItem);c.members+=1;
        let m=&mut ctx.accounts.membership;m.owner=ctx.accounts.owner.key();m.clan=c.key();m.hacker=ctx.accounts.hacker.key();m.joined_at=Clock::get()?.unix_timestamp;Ok(())
    }
    pub fn leave_military_clan(ctx:Context<LeaveMilitaryClan>)->Result<()> {
        let c=&mut ctx.accounts.clan;
        require_keys_neq!(c.leader,ctx.accounts.owner.key(),StoreError::InvalidItem);
        c.members=c.members.checked_sub(1).ok_or(StoreError::Overflow)?;Ok(())
    }
    pub fn kick_military_member(ctx:Context<KickMilitaryMember>)->Result<()> {
        require_keys_neq!(ctx.accounts.leader.key(),ctx.accounts.membership.owner,StoreError::InvalidItem);
        ctx.accounts.clan.members=ctx.accounts.clan.members.checked_sub(1).ok_or(StoreError::Overflow)?;
        Ok(())
    }
    pub fn transfer_military_leadership(ctx:Context<TransferMilitaryLeadership>)->Result<()> {
        require_keys_neq!(ctx.accounts.leader.key(),ctx.accounts.membership.owner,StoreError::InvalidItem);
        ctx.accounts.clan.leader=ctx.accounts.membership.owner;Ok(())
    }
    pub fn disband_military_clan(ctx:Context<DisbandMilitaryClan>)->Result<()> {
        require!(ctx.accounts.clan.members==1,StoreError::InvalidItem);ctx.accounts.clan.members=0;Ok(())
    }
    pub fn cancel_military_invite(ctx:Context<CancelMilitaryInvite>)->Result<()> {
        require!(ctx.accounts.actor.key()==ctx.accounts.invite.recipient || ctx.accounts.actor.key()==ctx.accounts.invite.payer,StoreError::InvalidItem);Ok(())
    }
    pub fn initialize_character_experience(ctx:Context<InitializeCharacterExperience>)->Result<()> {
        require!(ctx.accounts.hacker.kind==0,StoreError::InvalidEquipment);
        let x=&mut ctx.accounts.experience;x.hacker=ctx.accounts.hacker.key();x.mined_numerator=0;
        Ok(())
    }
    // Remaining accounts: membership, representative assignment and writable XP PDA,
    // followed by the canonical genesis account.
    pub fn checkpoint_mining_experience(ctx:Context<CheckpointMiningExperience>)->Result<()> {
        let tech_bps=technology_bps_from_accounts(ctx.program_id,&ctx.accounts.player.key(),&ctx.accounts.player.owner,ctx.remaining_accounts)?;
        require!(!ctx.accounts.config.paused,StoreError::Paused);
        let reward_start=genesis_reward_start(ctx.program_id,&ctx.accounts.config.key(),ctx.remaining_accounts)?;
        credit_mining_experience(ctx.program_id,&ctx.accounts.player,&ctx.accounts.laboratories,&ctx.accounts.bonuses,&ctx.accounts.cycle,Clock::get()?.unix_timestamp,reward_start,tech_bps,ctx.remaining_accounts)?;
        let p=&mut ctx.accounts.player;let labs=&ctx.accounts.laboratories;
        let cycle=&mut ctx.accounts.cycle;let now=Clock::get()?.unix_timestamp;
        settle_cycle_with_technology(p,labs,&ctx.accounts.bonuses,cycle,now,reward_start,tech_bps)
    }
    pub fn check_box_layout_v3(_ctx: Context<CheckBoxLayoutV2>) -> Result<()> { Ok(()) }
}
#[derive(Accounts)]
pub struct CheckBoxLayoutV2<'info> {
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
}
fn game_fee(amount: u64) -> u64 { amount / 50 }
fn price_for(item: u8) -> Result<u64> { Ok(match item {0=>50_000_000,1=>150_000_000,2=>25_000_000,3=>75_000_000,4=>30_000_000,5=>10_000_000,6=>300_000_000,_=>return err!(StoreError::InvalidItem)}) }
#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut, address=OFFICIAL_CREATOR)] pub admin: Signer<'info>,
    #[account(init, payer=admin, space=8+161, seeds=[b"config", admin.key().as_ref()], bump)] pub config: Account<'info, Config>,
    pub buyback: SystemAccount<'info>, pub treasury: SystemAccount<'info>, pub system_program: Program<'info, System>,
}
#[derive(Accounts)]
pub struct BindCreator<'info> {
    #[account(address=OFFICIAL_CREATOR)] pub admin: Signer<'info>,
    #[account(address=OFFICIAL_CREATOR)] pub creator: Signer<'info>,
    #[account(mut, has_one=admin, seeds=[b"config", admin.key().as_ref()], bump)] pub config: Account<'info, Config>,
}
#[derive(Accounts)]
pub struct Manage<'info> { pub admin: Signer<'info>, #[account(mut, constraint=admin.key() == OFFICIAL_CREATOR && config.creator == admin.key() @ StoreError::InvalidCreator, seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config> }
#[derive(Accounts)]
#[instruction(item: u8, order: u64)]
pub struct Purchase<'info> {
    #[account(mut)] pub buyer: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump, has_one=buyback, has_one=treasury)] pub config: Account<'info, Config>,
    #[account(mut, seeds=[b"player", config.key().as_ref(), buyer.key().as_ref()], bump, constraint=player.owner == buyer.key(), constraint=player.config == config.key())] pub player: Account<'info, Player>,
    #[account(mut)] pub buyback: SystemAccount<'info>, #[account(mut)] pub treasury: SystemAccount<'info>,
    #[account(init, payer=buyer, space=8+89, seeds=[b"receipt", config.key().as_ref(), buyer.key().as_ref(), &order.to_le_bytes()], bump)] pub receipt: Account<'info, Receipt>,
    pub system_program: Program<'info, System>,
    #[account(seeds=[b"laboratories", player.key().as_ref()], bump)] pub laboratories: Account<'info, MiningLaboratories>,
    #[account(mut, seeds=[b"mining-bonuses", player.key().as_ref()], bump)] pub bonuses: Account<'info, MiningBonuses>,
    #[account(mut, seeds=[b"mining-cycle", player.key().as_ref()], bump)] pub cycle: Account<'info, MiningCycle>,
}
#[account] pub struct Config { pub admin: Pubkey, pub buyback: Pubkey, pub treasury: Pubkey, pub paused: bool, pub mint: Pubkey, pub creator: Pubkey }
#[account] pub struct Receipt { pub buyer: Pubkey, pub config: Pubkey, pub item: u8, pub order: u64, pub price: u64, pub timestamp: i64 }
#[event] pub struct Purchased { pub buyer: Pubkey, pub item: u8, pub order: u64, pub buyback: u64, pub treasury: u64 }
#[error_code] pub enum StoreError { Paused, InvalidItem, InvalidDestinations, InvalidEquipment, Overflow, InvalidCreator, CreatorAlreadyBound, InvalidMint, InsufficientReserve }
#[cfg(test)] mod tests { use super::*; #[test] fn prices_and_split() { for i in 0..7 { let p=price_for(i).unwrap(); assert_eq!(p*80/100+p*20/100,p); } assert!(price_for(7).is_err()); assert_eq!(game_fee(10000),200); assert_eq!(game_fee(u64::MAX),u64::MAX/50); } }

// HC accounting in millionths; not redeemable SPL tokens in this prototype.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default)]
pub struct Equipment { pub active: bool, pub hacker: u8, pub laptop: u8 }
#[account]
pub struct Player {
    pub owner: Pubkey, pub config: Pubkey, pub last_update: i64,
    pub pending_hc: u64, pub internal_hc: u64, pub remainder: u64,
    pub equipment: [Equipment; 16], pub premium: [u32; 7],
}
impl Player { pub const SPACE: usize = 8+64+8+8+8+8+48+28; }
#[derive(Accounts)]
pub struct RegisterPlayer<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    #[account(init, payer=owner, space=Player::SPACE, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    pub system_program: Program<'info, System>,
}
#[derive(Accounts)]
pub struct GrantEquipment<'info> {
    pub admin: Signer<'info>,
    #[account(constraint=admin.key() == OFFICIAL_CREATOR && config.creator == admin.key() @ StoreError::InvalidCreator, seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    #[account(mut, seeds=[b"player", config.key().as_ref(), player.owner.as_ref()], bump, constraint=player.config == config.key())] pub player: Account<'info, Player>,
    #[account(mut, seeds=[b"laboratories", player.key().as_ref()], bump)] pub laboratories: Account<'info, MiningLaboratories>,
    #[account(seeds=[b"mining-bonuses", player.key().as_ref()], bump)] pub bonuses: Account<'info, MiningBonuses>,
    #[account(mut, seeds=[b"mining-cycle", player.key().as_ref()], bump)] pub cycle: Account<'info, MiningCycle>,
}
#[derive(Accounts)]
pub struct Harvest<'info> {
    pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    #[account(mut, has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    #[account(seeds=[b"laboratories", player.key().as_ref()], bump)] pub laboratories: Account<'info, MiningLaboratories>,
    #[account(seeds=[b"mining-bonuses", player.key().as_ref()], bump)] pub bonuses: Account<'info, MiningBonuses>,
    #[account(mut, seeds=[b"mining-cycle", player.key().as_ref()], bump)] pub cycle: Account<'info, MiningCycle>,
}
#[account]
pub struct MiningLaboratories { pub labs: u8, pub extra: [Equipment; 8] }

#[derive(Accounts)]
pub struct InitializeLaboratories<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    #[account(mut, has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    /// CHECK: canonical PDA; owner and serialized contents checked in handler.
    #[account(seeds=[b"shop", player.key().as_ref()], bump)] pub shop: UncheckedAccount<'info>,
    #[account(init, payer=owner, space=8+1+24, seeds=[b"laboratories", player.key().as_ref()], bump)] pub laboratories: Account<'info, MiningLaboratories>,
    pub system_program: Program<'info, System>,
}
// Preserve all existing deployed account layouts.
#[account]
pub struct MiningBonuses { pub tools: bool, pub server: bool, pub vip_until: i64, pub vip_bps: u16 }
#[derive(Accounts)]
pub struct InitializeMiningBonuses<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    #[account(mut, has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    #[account(seeds=[b"laboratories", player.key().as_ref()], bump)] pub laboratories: Account<'info, MiningLaboratories>,
    /// CHECK: canonical PDA, owner and data checked in handler.
    #[account(seeds=[b"shop", player.key().as_ref()], bump)] pub shop: UncheckedAccount<'info>,
    #[account(init, payer=owner, space=8+2+8+2, seeds=[b"mining-bonuses", player.key().as_ref()], bump)] pub bonuses: Account<'info, MiningBonuses>,
    pub system_program: Program<'info, System>,
}
#[derive(Accounts)]
pub struct RecoverVipBonus<'info> {
    pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    #[account(mut, has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    #[account(seeds=[b"laboratories", player.key().as_ref()], bump)] pub laboratories: Account<'info, MiningLaboratories>,
    #[account(mut, seeds=[b"mining-bonuses", player.key().as_ref()], bump)] pub bonuses: Account<'info, MiningBonuses>,
    #[account(seeds=[b"receipt", config.key().as_ref(), owner.key().as_ref(), &receipt.order.to_le_bytes()], bump, constraint=receipt.buyer == owner.key(), constraint=receipt.config == config.key())] pub receipt: Account<'info, Receipt>,
    #[account(mut, seeds=[b"mining-cycle", player.key().as_ref()], bump)] pub cycle: Account<'info, MiningCycle>,
}
const ENERGY_MAX:u32=28_800;
#[derive(AnchorSerialize,AnchorDeserialize,Clone,Copy,Default)]
pub struct SlotCondition {pub energy:u32,pub wear:u32,pub resting:bool}
#[account]
pub struct MiningCycle {pub slots:[SlotCondition;24]}
#[account]
pub struct ItemCondition {pub remaining:u32}
#[derive(Accounts)]
pub struct InitializeMiningCycle<'info> {
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(mut,has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Account<'info,Player>,
    #[account(seeds=[b"laboratories",player.key().as_ref()],bump)] pub laboratories:Account<'info,MiningLaboratories>,
    #[account(seeds=[b"mining-bonuses",player.key().as_ref()],bump)] pub bonuses:Account<'info,MiningBonuses>,
    #[account(init,payer=owner,space=8+24*9,seeds=[b"mining-cycle",player.key().as_ref()],bump)] pub cycle:Account<'info,MiningCycle>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct InitializeItemCondition<'info> {
    #[account(mut)] pub owner:Signer<'info>,
    #[account(has_one=owner)] pub item:Account<'info,InventoryItem>,
    #[account(init,payer=owner,space=12,seeds=[b"item-condition",item.key().as_ref()],bump)] pub condition:Account<'info,ItemCondition>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct SetBaseRest<'info> {
    pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(mut,has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Account<'info,Player>,
    #[account(seeds=[b"laboratories",player.key().as_ref()],bump)] pub laboratories:Account<'info,MiningLaboratories>,
    #[account(seeds=[b"mining-bonuses",player.key().as_ref()],bump)] pub bonuses:Account<'info,MiningBonuses>,
    #[account(mut,seeds=[b"mining-cycle",player.key().as_ref()],bump)] pub cycle:Account<'info,MiningCycle>,
}
#[derive(Accounts)]
pub struct ServiceEquipment<'info> {
    pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump,has_one=mint)] pub config:Account<'info,Config>,
    #[account(mut,has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Account<'info,Player>,
    #[account(seeds=[b"laboratories",player.key().as_ref()],bump)] pub laboratories:Account<'info,MiningLaboratories>,
    #[account(seeds=[b"mining-bonuses",player.key().as_ref()],bump)] pub bonuses:Account<'info,MiningBonuses>,
    #[account(mut,seeds=[b"mining-cycle",player.key().as_ref()],bump)] pub cycle:Account<'info,MiningCycle>,
    #[account(constraint=mint.decimals==6 @ StoreError::InvalidMint)] pub mint:Account<'info,Mint>,
    #[account(mut,seeds=[b"personal",player.key().as_ref()],bump,token::mint=mint,token::authority=config)] pub source:Account<'info,TokenAccount>,
    #[account(mut,seeds=[b"reserve",config.key().as_ref()],bump,token::mint=mint,token::authority=config)] pub reserve:Account<'info,TokenAccount>,
    pub token_program:Program<'info,Token>,
}
fn notebook_lifetime(rarity:u8)->Result<u32>{
    [168u32,336,504,720,1080].get(rarity as usize).map(|n|n*3600).ok_or_else(||error!(StoreError::InvalidEquipment))
}
fn fresh_condition(rarity:u8)->Result<SlotCondition>{
    Ok(SlotCondition {energy:ENERGY_MAX,wear:notebook_lifetime(rarity)?,resting:false})
}
fn settle_cycle(p:&mut Player,labs:&MiningLaboratories,b:&MiningBonuses,cycle:&mut MiningCycle,now:i64,reward_start:i64)->Result<()>{
    settle_cycle_with_technology(p,labs,b,cycle,now,reward_start,0)
}
fn settle_cycle_with_technology(p:&mut Player,labs:&MiningLaboratories,b:&MiningBonuses,cycle:&mut MiningCycle,now:i64,reward_start:i64,tech_bps:u64)->Result<()>{
    let elapsed=now.saturating_sub(p.last_update).max(0) as u64;
    let window=elapsed.min(28_800);
    let vip_window=b.vip_until.saturating_sub(p.last_update).clamp(0,window as i64) as u64;
    let bonus=permanent_bonus_bps(p,labs,b).checked_add(tech_bps.min(5000)).ok_or(StoreError::Overflow)?;
    let mut numerator=p.remainder;
    for (i,e) in p.equipment.iter().chain(labs.extra.iter()).enumerate(){
        if !e.active {continue;}
        let state=&mut cycle.slots[i];
        if state.resting {
            state.energy=(u64::from(state.energy)+elapsed.min(14_400)*2).min(u64::from(ENERGY_MAX)) as u32;
            continue;
        }
        let seconds=window.min(u64::from(state.energy)).min(u64::from(state.wear));
        state.energy-=seconds as u32;state.wear-=seconds as u32;
        let vip_seconds=seconds.min(vip_window);
        let reward_seconds=genesis_reward_seconds(reward_start,p.last_update,seconds);
        numerator=numerator.checked_add(slot_mining_numerator(e,b,bonus,seconds,vip_seconds,reward_seconds)?).ok_or(StoreError::Overflow)?;
    }
    p.pending_hc=p.pending_hc.checked_add(numerator/3600).ok_or(StoreError::Overflow)?;
    p.remainder=numerator%3600;p.last_update=p.last_update.max(now);Ok(())
}
fn permanent_bonus_bps(p: &Player, labs: &MiningLaboratories, b: &MiningBonuses) -> u64 {
    let premium: u64 = [500u64,1500,250,750,300,100].iter().zip(p.premium.iter()).filter_map(|(bps,n)| if *n>0 {Some(*bps)} else {None}).sum();
    premium + 800*u64::from((b.vip_bps>>12).min(6)) + 200*u64::from(labs.labs.min(5)) + if b.tools {50} else {0} + if b.server {100} else {0}
}
fn settle_with_bonuses(p: &mut Player, labs: &MiningLaboratories, b: &MiningBonuses, now: i64,reward_start:i64) -> Result<()> {
    let elapsed = now.saturating_sub(p.last_update).clamp(0, 28800) as u64;
    let vip_seconds = b.vip_until.saturating_sub(p.last_update).clamp(0, elapsed as i64) as u64;
    let rate = base_mining_rate(p,labs)?;
    let permanent_rate = rate.checked_mul(10000+permanent_bonus_bps(p,labs,b)).ok_or(StoreError::Overflow)? / 10000;
    let vip_rate = rate.checked_mul(10000+permanent_bonus_bps(p,labs,b)+u64::from((b.vip_bps & 0x0fff).min(3000))).ok_or(StoreError::Overflow)? / 10000;
    let numerator = permanent_rate.checked_mul(elapsed-vip_seconds)
        .and_then(|n| vip_rate.checked_mul(vip_seconds).and_then(|v| n.checked_add(v)))
        .and_then(|n| n.checked_add(p.remainder)).and_then(|n| (rate/10).checked_mul(genesis_reward_seconds(reward_start,p.last_update,elapsed)).and_then(|v|n.checked_add(v))).ok_or(StoreError::Overflow)?;
    p.pending_hc = p.pending_hc.checked_add(numerator/3600).ok_or(StoreError::Overflow)?;
    p.remainder = numerator%3600;
    p.last_update = p.last_update.max(now);
    Ok(())
}
fn capacity(labs: &MiningLaboratories) -> usize { 4 + 4 * usize::from(labs.labs.min(5)) }
fn active_slots(p: &Player, labs: &MiningLaboratories) -> usize {
    p.equipment.iter().chain(labs.extra.iter()).filter(|e| e.active).count()
}
fn mining_slot_mut<'a>(p: &'a mut Player, labs: &'a mut MiningLaboratories, slot: u8) -> Result<&'a mut Equipment> {
    if slot < 16 { Ok(&mut p.equipment[slot as usize]) }
    else { labs.extra.get_mut(slot as usize - 16).ok_or_else(|| error!(StoreError::InvalidEquipment)) }
}
fn release_legacy_slot(p:&mut Player,labs:&mut MiningLaboratories,b:&MiningBonuses,cycle:&mut MiningCycle,slot:u8,now:i64,reward_start:i64)->Result<(Equipment,SlotCondition)>{
    release_legacy_slot_with_technology(p,labs,b,cycle,slot,now,reward_start,0)
}
fn release_legacy_slot_with_technology(p:&mut Player,labs:&mut MiningLaboratories,b:&MiningBonuses,cycle:&mut MiningCycle,slot:u8,now:i64,reward_start:i64,tech_bps:u64)->Result<(Equipment,SlotCondition)>{
    let e=*mining_slot_mut(p,labs,slot)?;
    require!(e.active && e.hacker<5 && e.laptop<5,StoreError::InvalidEquipment);
    settle_cycle_with_technology(p,labs,b,cycle,now,reward_start,tech_bps)?;
    let state=cycle.slots[slot as usize];
    cycle.slots[slot as usize]=SlotCondition::default();
    *mining_slot_mut(p,labs,slot)?=Equipment::default();
    Ok((e,state))
}
fn require_free_slot(p: &Player, labs: &MiningLaboratories, slot: u8) -> Result<()> {
    require!((slot as usize) < capacity(labs) && active_slots(p, labs) < capacity(labs), StoreError::InvalidEquipment);
    let e = if slot < 16 { &p.equipment[slot as usize] } else { &labs.extra[slot as usize - 16] };
    require!(!e.active, StoreError::InvalidEquipment);
    Ok(())
}
fn base_mining_rate(p: &Player, labs: &MiningLaboratories) -> Result<u64> {
    let rate = p.equipment.iter().chain(labs.extra.iter()).filter(|e| e.active).try_fold(0u64, |sum, e| {
        let base = [5u64,8,12,20,30].get(e.laptop as usize).ok_or(StoreError::InvalidEquipment)?;
        let mult = [100u64,105,110,120,130].get(e.hacker as usize).ok_or(StoreError::InvalidEquipment)?;
        sum.checked_add(base * mult * 10_000).ok_or(StoreError::Overflow)
    })?;
    Ok(rate)
}
fn settle_labs(p: &mut Player, labs: &MiningLaboratories, now: i64,reward_start:i64) -> Result<()> {
    let base = base_mining_rate(p,labs)?;
    let rate = base.checked_mul(100 + 2 * u64::from(labs.labs.min(5))).ok_or(StoreError::Overflow)? / 100;
    settle_rate(p, now, rate,base,reward_start)
}
fn settle(p: &mut Player, now: i64,reward_start:i64) -> Result<()> {
    let mut rate = 0u64;
    for e in p.equipment.iter().filter(|e| e.active) {
        let base = [5u64,8,12,20,30][e.laptop as usize];
        let multiplier = [100u64,105,110,120,130][e.hacker as usize];
        rate += base * multiplier * 10_000;
    }
    settle_rate(p, now, rate,rate,reward_start)
}
fn settle_rate(p: &mut Player, now: i64, rate: u64,base:u64,reward_start:i64) -> Result<()> {
    let elapsed = now.saturating_sub(p.last_update).clamp(0, 28800) as u64;
    let numerator = rate.checked_mul(elapsed).and_then(|n| n.checked_add(p.remainder)).and_then(|n|(base/10).checked_mul(genesis_reward_seconds(reward_start,p.last_update,elapsed)).and_then(|v|n.checked_add(v))).ok_or(StoreError::Overflow)?;
    p.pending_hc = p.pending_hc.checked_add(numerator / 3600).ok_or(StoreError::Overflow)?;
    p.remainder = numerator % 3600;
    p.last_update = p.last_update.max(now); Ok(())
}

#[derive(Accounts)]
pub struct InitializeReserve<'info> {
    #[account(mut, address=OFFICIAL_CREATOR)] pub admin: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump, has_one=admin, has_one=mint)] pub config: Account<'info, Config>,
    pub mint: Account<'info, Mint>,
    #[account(init, payer=admin, seeds=[b"reserve", config.key().as_ref()], bump, token::mint=mint, token::authority=config)] pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}
#[derive(Accounts)]
pub struct CollectHc<'info> {
    pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump, has_one=mint)] pub config: Account<'info, Config>,
    #[account(mut, has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    #[account(constraint=mint.decimals == 6 @ StoreError::InvalidMint)] pub mint: Account<'info, Mint>,
    #[account(mut, seeds=[b"reserve", config.key().as_ref()], bump, token::mint=mint, token::authority=config)] pub reserve: Account<'info, TokenAccount>,
    #[account(mut, seeds=[b"personal", player.key().as_ref()], bump, token::mint=mint, token::authority=config)] pub personal: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    #[account(seeds=[b"laboratories", player.key().as_ref()], bump)] pub laboratories: Account<'info, MiningLaboratories>,
    #[account(seeds=[b"mining-bonuses", player.key().as_ref()], bump)] pub bonuses: Account<'info, MiningBonuses>,
    #[account(mut, seeds=[b"mining-cycle", player.key().as_ref()], bump)] pub cycle: Account<'info, MiningCycle>,
}
#[derive(Accounts)]
pub struct ClaimTokens<'info> {
    pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump, has_one=mint)] pub config: Account<'info, Config>,
    #[account(mut, has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    #[account(constraint=mint.decimals == 6 @ StoreError::InvalidMint)] pub mint: Account<'info, Mint>,
    #[account(mut, seeds=[b"reserve", config.key().as_ref()], bump, token::mint=mint, token::authority=config)] pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint=mint, token::authority=owner)] pub destination: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    #[account(seeds=[b"laboratories", player.key().as_ref()], bump)] pub laboratories: Account<'info, MiningLaboratories>,
    #[account(seeds=[b"mining-bonuses", player.key().as_ref()], bump)] pub bonuses: Account<'info, MiningBonuses>,
    #[account(mut, seeds=[b"mining-cycle", player.key().as_ref()], bump)] pub cycle: Account<'info, MiningCycle>,
}

#[account]
pub struct StarterReceipt { pub owner: Pubkey }
#[derive(Accounts)]
pub struct ClaimStarter<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    #[account(mut, has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    #[account(init, payer=owner, space=8+32, seeds=[b"starter", config.key().as_ref(), owner.key().as_ref()], bump)] pub starter: Account<'info, StarterReceipt>,
    pub system_program: Program<'info, System>,
    #[account(mut, seeds=[b"laboratories", player.key().as_ref()], bump)] pub laboratories: Account<'info, MiningLaboratories>,
    #[account(seeds=[b"mining-bonuses", player.key().as_ref()], bump)] pub bonuses: Account<'info, MiningBonuses>,
    #[account(mut, seeds=[b"mining-cycle", player.key().as_ref()], bump)] pub cycle: Account<'info, MiningCycle>,
}

#[account]
pub struct Referral { pub owner: Pubkey, pub referrer: Pubkey }
#[derive(Accounts)]
pub struct BindReferral<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    #[account(has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    #[account(has_one=config, seeds=[b"player", config.key().as_ref(), referrer.owner.as_ref()], bump)] pub referrer: Account<'info, Player>,
    #[account(init, payer=owner, space=8+64, seeds=[b"referral", config.key().as_ref(), owner.key().as_ref()], bump)] pub referral: Account<'info, Referral>,
    pub system_program: Program<'info, System>,
}
#[account]
pub struct UsdiConfig { pub mint: Pubkey }
#[derive(Accounts)]
pub struct InitializeUsdi<'info> {
    #[account(mut, address=OFFICIAL_CREATOR)] pub admin: Signer<'info>,
    #[account(has_one=admin, seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    pub mint: Account<'info, Mint>,
    #[account(init, payer=admin, space=8+32, seeds=[b"usdi", config.key().as_ref()], bump)] pub usdi: Account<'info, UsdiConfig>,
    #[account(init, payer=admin, seeds=[b"reserve-usdi", config.key().as_ref()], bump, token::mint=mint, token::authority=config)] pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}
// Base price in six-decimal units. General transaction fees are intentionally
// not included here until the box fee policy is finalized.
fn box_price(kind: u8, currency: u8) -> Result<u64> {
    Ok(match (kind, currency) {
        (0,0)=>25_000_000_000, (1,0)=>25_000_000_000,
        (0,1)=>2_500_000, (1,1)=>2_500_000,
        _=>return err!(StoreError::InvalidItem),
    })
}
fn box_split(price: u64, referred: bool) -> (u64,u64,u64) {
    let affiliate = if referred {price/10} else {0};
    let remainder = price-affiliate;
    let reserve = remainder/5;
    (affiliate,reserve,remainder-reserve)
}
#[cfg(test)]
mod box_tests {
    use super::*;
    #[test] fn approved_splits() {
        assert_eq!(box_split(box_price(0,0).unwrap(),true),(2_500_000_000,4_500_000_000,18_000_000_000));
        assert_eq!(box_split(box_price(1,0).unwrap(),true),(2_500_000_000,4_500_000_000,18_000_000_000));
        assert_eq!(box_split(box_price(0,1).unwrap(),true),(250_000,450_000,1_800_000));
        assert_eq!(box_split(box_price(1,1).unwrap(),true),(250_000,450_000,1_800_000));
        for kind in 0..2 { for currency in 0..2 {
            let price=box_price(kind,currency).unwrap();
            assert_eq!(box_split(price,false),(0,price/5,price-price/5));
        }}
        assert!(box_price(2,0).is_err());
    }
}

#[account]
pub struct BoxReceipt {
    pub owner: Pubkey, pub kind: u8, pub currency: u8, pub order: u64, pub price: u64, pub opened: bool,
}
#[derive(Accounts)]
#[instruction(kind: u8, currency: u8, order: u64)]
pub struct BuyBox<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    #[account(has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    /// CHECK: canonical referral PDA and account contents checked in handler.
    pub referral: UncheckedAccount<'info>,
    /// CHECK: canonical USDI config validated for USDI purchases.
    pub usdi: UncheckedAccount<'info>,
    #[account(constraint=mint.decimals == 6 @ StoreError::InvalidMint)] pub mint: Account<'info, Mint>,
    #[account(mut, token::mint=mint, token::authority=owner)] pub source: Account<'info, TokenAccount>,
    #[account(mut, token::mint=mint, token::authority=config)] pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint=mint, constraint=ecosystem.owner == config.treasury @ StoreError::InvalidDestinations)] pub ecosystem: Account<'info, TokenAccount>,
    #[account(mut, token::mint=mint)] pub affiliate: Account<'info, TokenAccount>,
    #[account(init, payer=owner, space=8+32+1+1+8+8+1, seeds=[b"box", config.key().as_ref(), owner.key().as_ref(), &order.to_le_bytes()], bump)] pub box_receipt: Account<'info, BoxReceipt>,
    #[account(init, payer=owner, space=8+32+3, seeds=[b"item", box_receipt.key().as_ref()], bump)] pub item: Account<'info, InventoryItem>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}


#[account]
pub struct InventoryItem {
    pub owner: Pubkey, pub kind: u8, pub rarity: u8, pub equipped: bool,
}
#[derive(Accounts)]
pub struct FulfillTestBox<'info> {
    #[account(mut, address=OFFICIAL_CREATOR)] pub admin: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump, has_one=admin)] pub config: Account<'info, Config>,
    #[account(mut, seeds=[b"box", config.key().as_ref(), box_receipt.owner.as_ref(), &box_receipt.order.to_le_bytes()], bump)] pub box_receipt: Account<'info, BoxReceipt>,
    #[account(init, payer=admin, space=8+32+3, seeds=[b"item", box_receipt.key().as_ref()], bump)] pub item: Account<'info, InventoryItem>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(slot: u8)]
pub struct EquipPair<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    #[account(mut, has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    #[account(mut, has_one=owner)] pub hacker: Account<'info, InventoryItem>,
    #[account(mut, has_one=owner)] pub laptop: Account<'info, InventoryItem>,
    #[account(init, payer=owner, space=8+64, seeds=[b"assignment", player.key().as_ref(), &[slot]], bump)] pub assignment: Account<'info, EquipmentAssignment>,
    pub system_program: Program<'info, System>,
    #[account(mut, seeds=[b"laboratories", player.key().as_ref()], bump)] pub laboratories: Account<'info, MiningLaboratories>,
    #[account(seeds=[b"mining-bonuses", player.key().as_ref()], bump)] pub bonuses: Account<'info, MiningBonuses>,
    #[account(mut, seeds=[b"mining-cycle", player.key().as_ref()], bump)] pub cycle: Account<'info, MiningCycle>,
    #[account(seeds=[b"item-condition", hacker.key().as_ref()], bump)] pub hacker_condition: Account<'info, ItemCondition>,
    #[account(seeds=[b"item-condition", laptop.key().as_ref()], bump)] pub laptop_condition: Account<'info, ItemCondition>,
}

#[derive(Accounts)]
#[instruction(slot:u8, nonce:[u8;8])]
pub struct UnequipLegacyPair<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config: Box<Account<'info,Config>>,
    #[account(mut,has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player: Box<Account<'info,Player>>,
    /// CHECK: canonical assignment PDA; handler requires empty system-owned account.
    #[account(seeds=[b"assignment",player.key().as_ref(),&[slot]],bump)] pub assignment: UncheckedAccount<'info>,
    #[account(mut,seeds=[b"laboratories",player.key().as_ref()],bump)] pub laboratories: Box<Account<'info,MiningLaboratories>>,
    #[account(seeds=[b"mining-bonuses",player.key().as_ref()],bump)] pub bonuses: Box<Account<'info,MiningBonuses>>,
    #[account(mut,seeds=[b"mining-cycle",player.key().as_ref()],bump)] pub cycle: Box<Account<'info,MiningCycle>>,
    #[account(init,payer=owner,space=43,seeds=[b"legacy-item",player.key().as_ref(),&[slot],nonce.as_ref(),&[0u8]],bump)] pub hacker: Box<Account<'info,InventoryItem>>,
    #[account(init,payer=owner,space=43,seeds=[b"legacy-item",player.key().as_ref(),&[slot],nonce.as_ref(),&[1u8]],bump)] pub laptop: Box<Account<'info,InventoryItem>>,
    #[account(init,payer=owner,space=12,seeds=[b"item-condition",hacker.key().as_ref()],bump)] pub hacker_condition: Box<Account<'info,ItemCondition>>,
    #[account(init,payer=owner,space=12,seeds=[b"item-condition",laptop.key().as_ref()],bump)] pub laptop_condition: Box<Account<'info,ItemCondition>>,
    pub system_program: Program<'info,System>,
}
#[account]
pub struct EquipmentAssignment { pub hacker: Pubkey, pub laptop: Pubkey }
#[derive(Accounts)]
#[instruction(slot: u8)]
pub struct UnequipPair<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    #[account(mut, has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    #[account(mut, has_one=owner)] pub hacker: Account<'info, InventoryItem>,
    #[account(mut, has_one=owner)] pub laptop: Account<'info, InventoryItem>,
    #[account(mut, close=owner, has_one=hacker, has_one=laptop, seeds=[b"assignment", player.key().as_ref(), &[slot]], bump)] pub assignment: Account<'info, EquipmentAssignment>,
    #[account(mut, seeds=[b"laboratories", player.key().as_ref()], bump)] pub laboratories: Account<'info, MiningLaboratories>,
    #[account(seeds=[b"mining-bonuses", player.key().as_ref()], bump)] pub bonuses: Account<'info, MiningBonuses>,
    #[account(mut, seeds=[b"mining-cycle", player.key().as_ref()], bump)] pub cycle: Account<'info, MiningCycle>,
    #[account(mut, seeds=[b"item-condition", hacker.key().as_ref()], bump)] pub hacker_condition: Account<'info, ItemCondition>,
    #[account(mut, seeds=[b"item-condition", laptop.key().as_ref()], bump)] pub laptop_condition: Account<'info, ItemCondition>,
}

#[derive(Accounts)]
#[instruction(currency: u8)]
pub struct InitializeExchange<'info> {
    #[account(mut, address=OFFICIAL_CREATOR)] pub admin: Signer<'info>,
    #[account(has_one=admin, seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    pub mint: Account<'info, Mint>,
    /// CHECK: canonical USDI configuration validated in handler when currency is USDI.
    pub usdi: UncheckedAccount<'info>,
    #[account(init, payer=admin, seeds=[b"exchange", config.key().as_ref(), &[currency]], bump, token::mint=mint, token::authority=config)] pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

fn exchange_quote(lamports: u64, sol_usd_micro: u64, hc_sol_lamports_per_token: u64, currency: u8) -> Result<(u64,u64)> {
    require!(lamports > 0 && sol_usd_micro > 0 && hc_sol_lamports_per_token > 0 && currency < 2, StoreError::InvalidItem);
    let units = if currency == 0 {
        (lamports as u128) * 1_000_000 / (hc_sol_lamports_per_token as u128)
    } else {
        (lamports as u128) * (sol_usd_micro as u128) / 1_000_000_000
    };
    require!(units > 0 && units <= u64::MAX as u128, StoreError::Overflow);
    let fee = lamports / 50 + u64::from(lamports % 50 != 0);
    Ok((units as u64,lamports.checked_add(fee).ok_or(StoreError::Overflow)?))
}
#[cfg(test)]
mod exchange_tests {
    use super::*;
    #[test] fn variable_hc_price() {
        assert_eq!(exchange_quote(25_000_000,100_000_000,1000,0).unwrap(),(25_000_000_000,25_500_000));
        assert_eq!(exchange_quote(25_000_000,100_000_000,2000,0).unwrap(),(12_500_000_000,25_500_000));
        assert_eq!(exchange_quote(25_000_000,100_000_000,1000,1).unwrap(),(2_500_000,25_500_000));
        assert!(exchange_quote(1,100_000_000,0,0).is_err());
    }
}

#[derive(Accounts)]
pub struct InitializePersonal<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump, has_one=mint)] pub config: Account<'info, Config>,
    #[account(has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    #[account(constraint=mint.decimals == 6 @ StoreError::InvalidMint)] pub mint: Account<'info, Mint>,
    #[account(init, payer=owner, seeds=[b"personal", player.key().as_ref()], bump, token::mint=mint, token::authority=config)] pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}
#[derive(Accounts)]
pub struct DepositHc<'info> {
    pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump, has_one=mint)] pub config: Account<'info, Config>,
    #[account(has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    #[account(constraint=mint.decimals == 6 @ StoreError::InvalidMint)] pub mint: Account<'info, Mint>,
    #[account(mut, token::mint=mint, token::authority=owner)] pub source: Account<'info, TokenAccount>,
    #[account(mut, seeds=[b"personal", player.key().as_ref()], bump, token::mint=mint, token::authority=config)] pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}
#[derive(Accounts)]
pub struct WithdrawPersonal<'info> {
    pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump, has_one=mint)] pub config: Account<'info, Config>,
    #[account(has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    #[account(constraint=mint.decimals == 6 @ StoreError::InvalidMint)] pub mint: Account<'info, Mint>,
    #[account(mut, seeds=[b"personal", player.key().as_ref()], bump, token::mint=mint, token::authority=config)] pub vault: Account<'info, TokenAccount>,
    #[account(mut, seeds=[b"reserve", config.key().as_ref()], bump, token::mint=mint, token::authority=config)] pub reserve: Account<'info, TokenAccount>,
    #[account(mut, token::mint=mint, token::authority=owner)] pub destination: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[account]
pub struct DepositMigration { pub owner: Pubkey }
#[derive(Accounts)]
pub struct MigrateCreatorDeposit<'info> {
    #[account(mut, address=OFFICIAL_CREATOR)] pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump, has_one=mint, constraint=config.admin == owner.key())] pub config: Account<'info, Config>,
    #[account(has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    #[account(constraint=mint.decimals == 6 @ StoreError::InvalidMint)] pub mint: Account<'info, Mint>,
    #[account(mut, seeds=[b"reserve", config.key().as_ref()], bump, token::mint=mint, token::authority=config)] pub reserve: Account<'info, TokenAccount>,
    #[account(mut, seeds=[b"personal", player.key().as_ref()], bump, token::mint=mint, token::authority=config)] pub vault: Account<'info, TokenAccount>,
    #[account(init, payer=owner, space=40, seeds=[b"migration-100k", config.key().as_ref()], bump)] pub migration: Account<'info, DepositMigration>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[account]
pub struct TestQuote { pub sol_usd_micro: u64, pub timestamp: i64, pub hc_sol_lamports_per_token: u64 }
#[derive(Accounts)]
pub struct InitializeTestQuote<'info> {
    #[account(mut,address=OFFICIAL_CREATOR)] pub admin: Signer<'info>,
    #[account(has_one=admin,seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config: Account<'info,Config>,
    #[account(init,payer=admin,space=32,seeds=[b"test-quote-v2",config.key().as_ref()],bump)] pub quote: Account<'info,TestQuote>,
    pub system_program: Program<'info,System>,
}
#[derive(Accounts)]
pub struct PublishTestQuote<'info> {
    #[account(address=OFFICIAL_CREATOR)] pub admin: Signer<'info>,
    #[account(has_one=admin,seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config: Account<'info,Config>,
    #[account(mut,seeds=[b"test-quote-v2",config.key().as_ref()],bump)] pub quote: Account<'info,TestQuote>,
}
#[derive(Accounts)]
#[instruction(currency:u8)]
pub struct ExchangeBuyTest<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(has_one=treasury,seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config: Account<'info,Config>,
    #[account(seeds=[b"test-quote-v2",config.key().as_ref()],bump)] pub quote: Account<'info,TestQuote>,
    #[account(constraint=mint.decimals==6 @ StoreError::InvalidMint)] pub mint: Account<'info,Mint>,
    #[account(mut,seeds=[b"exchange",config.key().as_ref(),&[currency]],bump,token::mint=mint,token::authority=config)] pub vault: Account<'info,TokenAccount>,
    #[account(mut,token::mint=mint,token::authority=owner)] pub destination: Account<'info,TokenAccount>,
    #[account(mut)] pub treasury: SystemAccount<'info>,
    pub token_program: Program<'info,Token>,
    pub system_program: Program<'info,System>,
}

#[account]
pub struct PersonalSolWallet { pub owner: Pubkey }
#[derive(Accounts)]
pub struct InitializeSolWallet<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config: Account<'info,Config>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player: Account<'info,Player>,
    #[account(init,payer=owner,space=40,seeds=[b"personal-sol",player.key().as_ref()],bump)] pub wallet: Account<'info,PersonalSolWallet>,
    pub system_program: Program<'info,System>,
}
#[derive(Accounts)]
pub struct PersonalSol<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(has_one=treasury,seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config: Account<'info,Config>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player: Account<'info,Player>,
    #[account(mut,has_one=owner,seeds=[b"personal-sol",player.key().as_ref()],bump)] pub wallet: Account<'info,PersonalSolWallet>,
    #[account(mut)] pub treasury: SystemAccount<'info>,
    pub system_program: Program<'info,System>,
}

#[derive(Accounts)]
pub struct InitializePersonalUsdi<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config: Account<'info,Config>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player: Account<'info,Player>,
    #[account(has_one=mint,seeds=[b"usdi",config.key().as_ref()],bump)] pub usdi: Account<'info,UsdiConfig>,
    #[account(constraint=mint.decimals==6 @ StoreError::InvalidMint)] pub mint: Account<'info,Mint>,
    #[account(init,payer=owner,seeds=[b"personal-usdi",player.key().as_ref()],bump,token::mint=mint,token::authority=config)] pub vault: Account<'info,TokenAccount>,
    pub token_program: Program<'info,Token>,
    pub system_program: Program<'info,System>,
    pub rent: Sysvar<'info,Rent>,
}
#[derive(Accounts)]
pub struct PersonalUsdi<'info> {
    pub owner: Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config: Account<'info,Config>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player: Account<'info,Player>,
    #[account(has_one=mint,seeds=[b"usdi",config.key().as_ref()],bump)] pub usdi: Account<'info,UsdiConfig>,
    #[account(constraint=mint.decimals==6 @ StoreError::InvalidMint)] pub mint: Account<'info,Mint>,
    #[account(mut,token::mint=mint,token::authority=owner)] pub external: Account<'info,TokenAccount>,
    #[account(mut,seeds=[b"personal-usdi",player.key().as_ref()],bump,token::mint=mint,token::authority=config)] pub vault: Account<'info,TokenAccount>,
    #[account(mut,seeds=[b"reserve-usdi",config.key().as_ref()],bump,token::mint=mint,token::authority=config)] pub reserve: Account<'info,TokenAccount>,
    pub token_program: Program<'info,Token>,
}

 // Currency identifiers: 0 HC (microtokens), 1 USDI (microtokens), 2 SOL (lamports).
 // Pure quote arithmetic; custody settlement must enforce the same quote and expiry.
 fn internal_swap_quote(input: u64, from: u8, to: u8, sol_usd_micro: u64, hc_sol_lamports: u64) -> Result<(u64,u64)> {
    require!(from < 3 && to < 3 && from != to && input > 0 && sol_usd_micro > 0 && hc_sol_lamports > 0, StoreError::InvalidItem);
    let fee = input / 50 + u64::from(input % 50 != 0);
    let n = input.checked_sub(fee).ok_or(StoreError::Overflow)? as u128;
    let p = sol_usd_micro as u128;
    let h = hc_sol_lamports as u128;
    let (mul, div) = match (from,to) {
        (0,2) => (h,1_000_000),
        (2,0) => (1_000_000,h),
        (1,2) => (1_000_000_000,p),
        (2,1) => (p,1_000_000_000),
        (0,1) => (h.checked_mul(p).ok_or(StoreError::Overflow)?,1_000_000_000_000_000),
        (1,0) => (1_000_000_000_000_000,h.checked_mul(p).ok_or(StoreError::Overflow)?),
        _ => return err!(StoreError::InvalidItem),
    };
    let out = n.checked_mul(mul).ok_or(StoreError::Overflow)? / div;
    require!(out > 0 && out <= u64::MAX as u128, StoreError::Overflow);
    Ok((out as u64,fee))
 }
 #[cfg(test)]
 mod internal_swap_tests {
    use super::*;
    #[test]
    fn all_six_pairs() {
        let p=100_000_000; let h=1000;
        assert_eq!(internal_swap_quote(1_000_000_000,2,0,p,h).unwrap(),(980_000_000_000,20_000_000));
        assert_eq!(internal_swap_quote(1_000_000_000,2,1,p,h).unwrap().0,98_000_000);
        assert_eq!(internal_swap_quote(1_000_000_000_000,0,2,p,h).unwrap().0,980_000_000);
        assert_eq!(internal_swap_quote(100_000_000,1,2,p,h).unwrap().0,980_000_000);
        assert_eq!(internal_swap_quote(1_000_000_000_000,0,1,p,h).unwrap().0,98_000_000);
        assert_eq!(internal_swap_quote(100_000_000,1,0,p,h).unwrap().0,980_000_000_000);
        assert!(internal_swap_quote(100,0,0,p,h).is_err());
    }
 }

#[derive(Accounts)]
#[instruction(from:u8,to:u8)]
pub struct SwapTokensInternal<'info> {
    pub owner: Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config: Account<'info,Config>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player: Account<'info,Player>,
    #[account(seeds=[b"test-quote-v2",config.key().as_ref()],bump)] pub quote: Account<'info,TestQuote>,
    #[account(seeds=[b"usdi",config.key().as_ref()],bump)] pub usdi: Account<'info,UsdiConfig>,
    #[account(constraint=mint_in.decimals==6 && mint_in.key()==if from==0 {config.mint} else {usdi.mint} @ StoreError::InvalidMint)] pub mint_in: Account<'info,Mint>,
    #[account(constraint=mint_out.decimals==6 && mint_out.key()==if to==0 {config.mint} else {usdi.mint} @ StoreError::InvalidMint)] pub mint_out: Account<'info,Mint>,
    #[account(mut,seeds=[if from==0 {b"personal".as_ref()} else {b"personal-usdi".as_ref()},player.key().as_ref()],bump,token::mint=mint_in,token::authority=config)] pub source: Account<'info,TokenAccount>,
    #[account(mut,seeds=[if to==0 {b"personal".as_ref()} else {b"personal-usdi".as_ref()},player.key().as_ref()],bump,token::mint=mint_out,token::authority=config)] pub destination: Account<'info,TokenAccount>,
    #[account(mut,seeds=[b"exchange",config.key().as_ref(),&[from]],bump,token::mint=mint_in,token::authority=config)] pub pool_in: Account<'info,TokenAccount>,
    #[account(mut,seeds=[b"exchange",config.key().as_ref(),&[to]],bump,token::mint=mint_out,token::authority=config)] pub pool_out: Account<'info,TokenAccount>,
    pub token_program: Program<'info,Token>,
}

#[derive(Accounts)]
#[instruction(currency:u8)]
pub struct InitializeSolPool<'info> {
    #[account(mut,address=OFFICIAL_CREATOR)] pub admin: Signer<'info>,
    #[account(has_one=admin,seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config: Account<'info,Config>,
    #[account(init,payer=admin,space=40,seeds=[b"exchange-sol-v2",config.key().as_ref(),&[currency]],bump)] pub pool: Account<'info,PersonalSolWallet>,
    pub system_program: Program<'info,System>,
}
#[derive(Accounts)]
#[instruction(currency:u8)]
pub struct SwapSolInternal<'info> {
    pub owner: Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config: Account<'info,Config>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player: Account<'info,Player>,
    #[account(mut,has_one=owner,seeds=[b"personal-sol",player.key().as_ref()],bump)] pub wallet: Account<'info,PersonalSolWallet>,
    #[account(mut,seeds=[b"exchange-sol-v2",config.key().as_ref(),&[currency]],bump)] pub pool: Account<'info,PersonalSolWallet>,
    #[account(constraint=mint.decimals==6 @ StoreError::InvalidMint)] pub mint: Account<'info,Mint>,
    #[account(mut,seeds=[if currency==0 {b"personal".as_ref()} else {b"personal-usdi".as_ref()},player.key().as_ref()],bump,token::mint=mint,token::authority=config)] pub personal: Account<'info,TokenAccount>,
    #[account(mut,seeds=[b"exchange",config.key().as_ref(),&[currency]],bump,token::mint=mint,token::authority=config)] pub token_pool: Account<'info,TokenAccount>,
    pub token_program: Program<'info,Token>,
}

 // Constant-product AMM arithmetic. Fee retained in input reserve.
 // Each pool must have independently accounted reserves.
 fn amm_output(reserve_in:u64,reserve_out:u64,input:u64)->Option<(u64,u64)> {
    if reserve_in==0 || reserve_out==0 || input==0 {return None;}
    let fee=input/50+u64::from(input%50!=0);
    let net=input.checked_sub(fee)? as u128;
    let out=(reserve_out as u128).checked_mul(net)? / (reserve_in as u128+net);
    if out==0 || out>=reserve_out as u128 {return None;}
    Some((out as u64,fee))
 }
 #[cfg(test)]
 mod amm_math_tests {
    use super::*;
    #[test]
    fn constant_product_and_fee(){
        let (out,fee)=amm_output(1000,1000,100).unwrap();
        assert_eq!((out,fee),(89,2));
        assert!(1100u128*(1000-out) as u128>=1_000_000);
        assert!(amm_output(0,1000,100).is_none());
        assert!(amm_output(1000,1000,1).is_none());
    }

    // These are arithmetic regression tests, not signed transaction tests.
    #[test]
    fn six_amm_routes_and_reserve_invariants() {
        // HC/SOL and USDI/SOL pools, independent reserves in base units.
        let pools = [(20_000_000u64, 100_000_000u64), (40_000_000u64, 80_000_000u64)];
        for from in 0..3 {
            for to in 0..3 {
                if from == to { continue; }
                let input = 100_000u64;
                let legs: Vec<(usize, bool)> = if from == 2 {
                    vec![(to, true)]
                } else if to == 2 {
                    vec![(from, false)]
                } else {
                    vec![(from, false), (to, true)]
                };
                let mut value = input;
                for (k, sell_sol) in legs {
                    let (sol, token) = pools[k];
                    let (rin, rout) = if sell_sol { (sol, token) } else { (token, sol) };
                    let (out, fee) = amm_output(rin, rout, value).unwrap();
                    assert_eq!(fee, value / 50 + u64::from(value % 50 != 0));
                    assert!(out > 0 && out < rout);
                    assert!((rin as u128 + value as u128) * (rout - out) as u128
                        >= rin as u128 * rout as u128);
                    value = out;
                }
                assert!(value > 0);
            }
        }
    }

    #[test]
    fn amm_rounding_and_boundary_inputs() {
        assert_eq!(amm_output(1000, 1000, 50), Some((46, 1)));
        assert_eq!(amm_output(1000, 1000, 51), Some((46, 2)));
        assert_eq!(amm_output(1000, 0, 100), None);
        assert_eq!(amm_output(1000, 1000, 0), None);
        assert_eq!(amm_output(1000, 1, 100), None);
        let (out, fee) = amm_output(u64::MAX, u64::MAX, u64::MAX).unwrap();
        assert!(out > 0 && out < u64::MAX);
        assert_eq!(fee, u64::MAX / 50 + 1);
    }
 }

#[derive(Accounts)]
#[instruction(kind:u8,currency:u8,order:u64)]
pub struct BuyBoxInternal<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    #[account(has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    /// CHECK: canonical referral PDA and account contents checked in handler.
    pub referral: UncheckedAccount<'info>,
    /// CHECK: canonical USDI config validated for USDI purchases.
    pub usdi: UncheckedAccount<'info>,
    #[account(constraint=mint.decimals == 6 @ StoreError::InvalidMint)] pub mint: Account<'info, Mint>,
    #[account(mut, token::mint=mint, seeds=[if currency==0 {b"personal".as_ref()} else {b"personal-usdi".as_ref()},player.key().as_ref()],bump,token::authority=config)] pub source: Account<'info, TokenAccount>,
    #[account(mut, token::mint=mint, token::authority=config)] pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint=mint, constraint=ecosystem.owner == config.treasury @ StoreError::InvalidDestinations)] pub ecosystem: Account<'info, TokenAccount>,
    #[account(mut, token::mint=mint)] pub affiliate: Account<'info, TokenAccount>,
    #[account(init, payer=owner, space=8+32+1+1+8+8+1, seeds=[b"box", config.key().as_ref(), owner.key().as_ref(), &order.to_le_bytes()], bump)] pub box_receipt: Account<'info, BoxReceipt>,
    #[account(init, payer=owner, space=8+32+3, seeds=[b"item", box_receipt.key().as_ref()], bump)] pub item: Account<'info, InventoryItem>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

const GENESIS_GOAL:u64=10_000_000_000;
const GENESIS_REDEMPTION_READY:bool=false;
// Specification only: never included in settlement until a safe position is available.
fn genesis_tier_bps(active_usd:u64)->u64{
    match active_usd {
        5_000_000_000..=u64::MAX=>4800,
        2_500_000_000..=4_999_999_999=>4000,
        1_000_000_000..=2_499_999_999=>3200,
        500_000_000..=999_999_999=>2400,
        250_000_000..=499_999_999=>1600,
        100_000_001..=249_999_999=>800,
        _=>0,
    }
}
// Reference math for a proportional position model, not an enabled instruction.
fn genesis_share_amount(reserve:u64,shares:u64,total_shares:u64)->Option<u64>{
    if total_shares==0||shares>total_shares{return None;}
    u64::try_from(u128::from(reserve)*u128::from(shares)/u128::from(total_shares)).ok()
}
fn genesis_usd(lamports:u64,price:u64)->Result<u64>{
    let value=u64::try_from((lamports as u128)*(price as u128)/1_000_000_000).map_err(|_|error!(StoreError::Overflow))?;
    require!(lamports>0&&value>0,StoreError::InvalidItem);Ok(value)
}
const GENESIS_REWARD_SECONDS:i64=2_592_000;
fn genesis_reward_seconds(start:i64,last:i64,seconds:u64)->u64 {
    if start<=0{return 0;}
    let end=last.saturating_add(seconds.min(28_800) as i64);
    end.min(start.saturating_add(GENESIS_REWARD_SECONDS)).saturating_sub(last.max(start)).max(0) as u64
}
fn genesis_reward_start(program:&Pubkey,config:&Pubkey,remaining:&[AccountInfo])->Result<i64>{
    let mission=remaining.last().ok_or(StoreError::InvalidItem)?;
    let (key,_)=Pubkey::find_program_address(&[b"genesis-liquidity-v2",config.as_ref()],program);
    require_keys_eq!(key,mission.key(),StoreError::InvalidDestinations);
    if mission.owner==program{
        let d=mission.try_borrow_data()?;
        let m=GenesisLiquidity::try_deserialize(&mut &d[..])?;
        Ok(m.reward_start)
    }else{
        require!(mission.owner==&system_program::ID&&mission.data_is_empty(),StoreError::InvalidItem);
        Ok(0)
    }
}
fn genesis_pair_value(lamports:u64,usdi_units:u64,price:u64)->Result<u64>{
    let sol_value=genesis_usd(lamports,price)?;
    require!(usdi_units==sol_value,StoreError::InvalidItem);
    sol_value.checked_add(usdi_units).ok_or_else(||error!(StoreError::Overflow))
}
// Match the SOL oracle value in USDI (6 decimals), rounded down identically to genesis_usd.
fn genesis_required_usdi(lamports:u64,price:u64)->Option<u64>{
    let value=u64::try_from(u128::from(lamports)*u128::from(price)/1_000_000_000).ok()?;
    if value==0 {None}else{Some(value)}
}
fn genesis_nav(sol:u64,usdi:u64,price:u64)->Result<u64>{
    let value=u64::try_from(u128::from(sol)*u128::from(price)/1_000_000_000).map_err(|_|error!(StoreError::Overflow))?;
    value.checked_add(usdi).ok_or_else(||error!(StoreError::Overflow))
}
fn genesis_mint_shares(value:u64,nav:u64,total:u64)->Result<u64>{
    require!(value>0,StoreError::InvalidItem);
    if total==0 {require!(nav==0,StoreError::InvalidItem);return Ok(value);}
    require!(nav>0,StoreError::InsufficientReserve);
    let shares=u64::try_from(u128::from(value)*u128::from(total)/u128::from(nav)).map_err(|_|error!(StoreError::Overflow))?;
    require!(shares>0,StoreError::InvalidItem);Ok(shares)
}
fn genesis_redeemed_cost(cost:u64,shares:u64,total:u64)->Option<u64>{
    if total==0||shares>total{return None;}
    // Round up the cost removed so repeated small exits cannot retain artificial bonus basis.
    let numerator=u128::from(cost)*u128::from(shares);
    let denominator=u128::from(total);
    u64::try_from(numerator/denominator+u128::from(numerator%denominator!=0)).ok()
}
fn genesis_set_tier(b:&mut MiningBonuses,value:u64){
    b.vip_bps=(b.vip_bps & 0x0fff)|(((genesis_tier_bps(value)/800) as u16)<<12);
}
#[account]
pub struct GenesisLiquidity{pub enabled:bool,pub total_shares:u64,pub community_shares:u64,pub active_usd:u64,pub contributors:u64,pub reward_start:i64}
#[account]
pub struct GenesisPosition{pub owner:Pubkey,pub shares:u64,pub active_usd:u64}
#[derive(Accounts)]
pub struct InitializeGenesisLiquidity<'info>{
    #[account(mut,address=OFFICIAL_CREATOR)] pub admin:Signer<'info>,
    #[account(has_one=admin,seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    /// CHECK: legacy account identity and state verified by handler.
    #[account(seeds=[b"genesis-mission",config.key().as_ref()],bump)] pub legacy:UncheckedAccount<'info>,
    #[account(init,payer=admin,space=49,seeds=[b"genesis-liquidity-v2",config.key().as_ref()],bump)] pub mission:Account<'info,GenesisLiquidity>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct ManageGenesisLiquidity<'info>{
    #[account(address=OFFICIAL_CREATOR)] pub admin:Signer<'info>,
    #[account(has_one=admin,seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(mut,seeds=[b"genesis-liquidity-v2",config.key().as_ref()],bump)] pub mission:Account<'info,GenesisLiquidity>,
}
#[derive(Accounts)]
pub struct InitializeGenesisPosition<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Account<'info,Player>,
    #[account(seeds=[b"genesis-liquidity-v2",config.key().as_ref()],bump)] pub mission:Account<'info,GenesisLiquidity>,
    #[account(init,payer=owner,space=56,seeds=[b"genesis-position-v2",mission.key().as_ref(),owner.key().as_ref()],bump)] pub position:Account<'info,GenesisPosition>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct ChangeGenesisLiquidity<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Box<Account<'info,Config>>,
    #[account(mut,has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Box<Account<'info,Player>>,
    #[account(seeds=[b"laboratories",player.key().as_ref()],bump)] pub laboratories:Box<Account<'info,MiningLaboratories>>,
    #[account(mut,seeds=[b"mining-bonuses",player.key().as_ref()],bump)] pub bonuses:Box<Account<'info,MiningBonuses>>,
    #[account(mut,seeds=[b"mining-cycle",player.key().as_ref()],bump)] pub cycle:Box<Account<'info,MiningCycle>>,
    #[account(mut,seeds=[b"genesis-liquidity-v2",config.key().as_ref()],bump)] pub mission:Box<Account<'info,GenesisLiquidity>>,
    #[account(mut,has_one=owner,seeds=[b"genesis-position-v2",mission.key().as_ref(),owner.key().as_ref()],bump)] pub position:Box<Account<'info,GenesisPosition>>,
    #[account(mut,seeds=[b"exchange-sol-v2",config.key().as_ref(),&[1u8]],bump)] pub pool:Box<Account<'info,PersonalSolWallet>>,
    #[account(seeds=[b"usdi",config.key().as_ref()],bump,has_one=mint)] pub usdi:Box<Account<'info,UsdiConfig>>,
    #[account(constraint=mint.decimals==6 @ StoreError::InvalidMint)] pub mint:Box<Account<'info,Mint>>,
    #[account(mut,seeds=[b"exchange",config.key().as_ref(),&[1u8]],bump,token::mint=mint,token::authority=config)] pub token_pool:Box<Account<'info,TokenAccount>>,
    #[account(mut,token::mint=mint,token::authority=owner)] pub destination:Box<Account<'info,TokenAccount>>,
    /// CHECK: pinned and checked on deposits only; withdrawals do not depend on oracle availability.
    pub oracle:UncheckedAccount<'info>,
    pub token_program:Program<'info,Token>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct DepositGenesisInternal<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Box<Account<'info,Config>>,
    #[account(mut,has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Box<Account<'info,Player>>,
    #[account(seeds=[b"laboratories",player.key().as_ref()],bump)] pub laboratories:Box<Account<'info,MiningLaboratories>>,
    #[account(mut,seeds=[b"mining-bonuses",player.key().as_ref()],bump)] pub bonuses:Box<Account<'info,MiningBonuses>>,
    #[account(mut,seeds=[b"mining-cycle",player.key().as_ref()],bump)] pub cycle:Box<Account<'info,MiningCycle>>,
    #[account(mut,seeds=[b"genesis-liquidity-v2",config.key().as_ref()],bump)] pub mission:Box<Account<'info,GenesisLiquidity>>,
    #[account(mut,has_one=owner,seeds=[b"genesis-position-v2",mission.key().as_ref(),owner.key().as_ref()],bump)] pub position:Box<Account<'info,GenesisPosition>>,
    #[account(mut,seeds=[b"exchange-sol-v2",config.key().as_ref(),&[1u8]],bump)] pub pool:Box<Account<'info,PersonalSolWallet>>,
    #[account(seeds=[b"usdi",config.key().as_ref()],bump,has_one=mint)] pub usdi:Box<Account<'info,UsdiConfig>>,
    #[account(constraint=mint.decimals==6 @ StoreError::InvalidMint)] pub mint:Box<Account<'info,Mint>>,
    #[account(mut,seeds=[b"exchange",config.key().as_ref(),&[1u8]],bump,token::mint=mint,token::authority=config)] pub token_pool:Box<Account<'info,TokenAccount>>,
    #[account(mut,has_one=owner,seeds=[b"personal-sol",player.key().as_ref()],bump)] pub personal_sol:Box<Account<'info,PersonalSolWallet>>,
    #[account(mut,seeds=[b"personal-usdi",player.key().as_ref()],bump,token::mint=mint,token::authority=config)] pub personal_usdi:Box<Account<'info,TokenAccount>>,
    /// CHECK: pinned and checked on deposits only; withdrawals do not depend on oracle availability.
    pub oracle:UncheckedAccount<'info>,
    pub token_program:Program<'info,Token>,
    pub system_program:Program<'info,System>,
}
#[account]
pub struct GenesisPrincipal {pub owner:Pubkey,pub sol:u64,pub usdi:u64,pub active_usd:u64}
#[derive(Accounts)]
pub struct InitializeGenesisPrincipal<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Box<Account<'info,Config>>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Box<Account<'info,Player>>,
    #[account(seeds=[b"genesis-liquidity-v2",config.key().as_ref()],bump)] pub mission:Box<Account<'info,GenesisLiquidity>>,
    #[account(seeds=[b"usdi",config.key().as_ref()],bump,has_one=mint)] pub usdi:Box<Account<'info,UsdiConfig>>,
    #[account(constraint=mint.decimals==6 @ StoreError::InvalidMint)] pub mint:Box<Account<'info,Mint>>,
    #[account(init,payer=owner,space=64,seeds=[b"genesis-principal-v3",player.key().as_ref()],bump)] pub principal:Box<Account<'info,GenesisPrincipal>>,
    #[account(init,payer=owner,seeds=[b"genesis-usdi-v3",principal.key().as_ref()],bump,token::mint=mint,token::authority=config)] pub principal_usdi:Box<Account<'info,TokenAccount>>,
    pub token_program:Program<'info,Token>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct MigrateGenesisCreatorPrincipal<'info>{
    #[account(mut,address=OFFICIAL_CREATOR)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Box<Account<'info,Config>>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Box<Account<'info,Player>>,
    #[account(mut,seeds=[b"genesis-liquidity-v2",config.key().as_ref()],bump)] pub mission:Box<Account<'info,GenesisLiquidity>>,
    #[account(mut,has_one=owner,seeds=[b"genesis-position-v2",mission.key().as_ref(),owner.key().as_ref()],bump)] pub legacy_position:Box<Account<'info,GenesisPosition>>,
    #[account(seeds=[b"usdi",config.key().as_ref()],bump,has_one=mint)] pub usdi:Box<Account<'info,UsdiConfig>>,
    #[account(constraint=mint.decimals==6 @ StoreError::InvalidMint)] pub mint:Box<Account<'info,Mint>>,
    #[account(init,payer=owner,space=64,seeds=[b"genesis-principal-v3",player.key().as_ref()],bump)] pub principal:Box<Account<'info,GenesisPrincipal>>,
    #[account(init,payer=owner,seeds=[b"genesis-usdi-v3",principal.key().as_ref()],bump,token::mint=mint,token::authority=config)] pub principal_usdi:Box<Account<'info,TokenAccount>>,
    #[account(mut,seeds=[b"exchange-sol-v2",config.key().as_ref(),&[1u8]],bump)] pub pool:Box<Account<'info,PersonalSolWallet>>,
    #[account(mut,seeds=[b"exchange",config.key().as_ref(),&[1u8]],bump,token::mint=mint,token::authority=config)] pub token_pool:Box<Account<'info,TokenAccount>>,
    pub token_program:Program<'info,Token>,
    pub system_program:Program<'info,System>,
}
fn genesis_creator_migration_amount(m:&GenesisLiquidity,p:&GenesisPosition)->Result<(u64,u64)>{
    require!(p.owner==OFFICIAL_CREATOR&&m.contributors==1&&m.community_shares==265_335_495&&p.shares==m.community_shares&&m.total_shares>=m.community_shares&&m.active_usd==265_346_552&&p.active_usd==m.active_usd,StoreError::InvalidItem);
    Ok((2_000_000_000,132_673_276))
}
#[derive(Accounts)]
pub struct ChangeGenesisPrincipal<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Box<Account<'info,Config>>,
    #[account(mut,has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Box<Account<'info,Player>>,
    #[account(seeds=[b"laboratories",player.key().as_ref()],bump)] pub laboratories:Box<Account<'info,MiningLaboratories>>,
    #[account(mut,seeds=[b"mining-bonuses",player.key().as_ref()],bump)] pub bonuses:Box<Account<'info,MiningBonuses>>,
    #[account(mut,seeds=[b"mining-cycle",player.key().as_ref()],bump)] pub cycle:Box<Account<'info,MiningCycle>>,
    #[account(mut,seeds=[b"genesis-liquidity-v2",config.key().as_ref()],bump)] pub mission:Box<Account<'info,GenesisLiquidity>>,
    #[account(mut,has_one=owner,seeds=[b"genesis-principal-v3",player.key().as_ref()],bump)] pub principal:Box<Account<'info,GenesisPrincipal>>,
    #[account(seeds=[b"usdi",config.key().as_ref()],bump,has_one=mint)] pub usdi:Box<Account<'info,UsdiConfig>>,
    #[account(constraint=mint.decimals==6 @ StoreError::InvalidMint)] pub mint:Box<Account<'info,Mint>>,
    #[account(mut,seeds=[b"genesis-usdi-v3",principal.key().as_ref()],bump,token::mint=mint,token::authority=config)] pub principal_usdi:Box<Account<'info,TokenAccount>>,
    #[account(mut,has_one=owner,seeds=[b"personal-sol",player.key().as_ref()],bump)] pub personal_sol:Box<Account<'info,PersonalSolWallet>>,
    #[account(mut,seeds=[b"personal-usdi",player.key().as_ref()],bump,token::mint=mint,token::authority=config)] pub personal_usdi:Box<Account<'info,TokenAccount>>,
    /// CHECK: authenticated by read_sol_usd for deposits; never read for withdrawals.
    pub oracle:UncheckedAccount<'info>,
    pub token_program:Program<'info,Token>,
    pub system_program:Program<'info,System>,
}
fn genesis_bounded_pair(sol:u64,price:u64,min:u64,max:u64)->Result<u64>{
    let units=genesis_usd(sol,price)?;
    require!(min>0&&min<=units&&units<=max,StoreError::InvalidItem);
    Ok(units)
}
fn genesis_principal_quote(sol:u64,usdi:u64,cost:u64,bps:u16)->Result<(u64,u64,u64)>{
    require!(bps>0&&bps<=10000,StoreError::InvalidItem);
    let scale=|v:u64|->u64{(u128::from(v)*u128::from(bps)/10000) as u64};
    let (a,b)=(scale(sol),scale(usdi));
    require!(a>0||b>0,StoreError::InvalidItem);
    let c=if a==sol&&b==usdi{cost}else{((u128::from(cost)*u128::from(bps)+9999)/10000) as u64};
    Ok((a,b,c))
}
#[cfg(test)]
mod genesis_principal_tests{
    use super::*;
    #[test]fn creator_migration_requires_exact_legacy_snapshot(){
        let mut m=GenesisLiquidity{enabled:false,total_shares:10_528_499_415,community_shares:265_335_495,active_usd:265_346_552,contributors:1,reward_start:0};
        let mut p=GenesisPosition{owner:OFFICIAL_CREATOR,shares:265_335_495,active_usd:265_346_552};
        assert_eq!(genesis_creator_migration_amount(&m,&p).unwrap(),(2_000_000_000,132_673_276));
        m.contributors=2;assert!(genesis_creator_migration_amount(&m,&p).is_err());m.contributors=1;
        p.shares-=1;assert!(genesis_creator_migration_amount(&m,&p).is_err());p.shares+=1;
        p.owner=Pubkey::default();assert!(genesis_creator_migration_amount(&m,&p).is_err());p.owner=OFFICIAL_CREATOR;
        p.active_usd=0;assert!(genesis_creator_migration_amount(&m,&p).is_err());
    }
    #[test]fn exact_full_and_partial(){
        let (a,b,c)=genesis_principal_quote(2_000_000_000,252_153_190,504_306_380,5000).unwrap();
        assert_eq!((a,b,c),(1_000_000_000,126_076_595,252_153_190));
        assert_eq!(genesis_principal_quote(2_000_000_000-a,252_153_190-b,504_306_380-c,10000).unwrap(),(a,b,c));
        assert_eq!(genesis_principal_quote(u64::MAX,u64::MAX,u64::MAX,10000).unwrap(),(u64::MAX,u64::MAX,u64::MAX));
        assert!(genesis_principal_quote(1,1,1,1).is_err());assert!(genesis_principal_quote(100,100,100,10001).is_err());
    }
    #[test]fn quote_changes_within_signed_bounds(){
        assert_eq!(genesis_bounded_pair(1_000_000_000,150_010_000,149_000_000,151_000_000).unwrap(),150_010_000);
        assert!(genesis_bounded_pair(1_000_000_000,151_000_001,149_000_000,151_000_000).is_err());
        assert!(genesis_bounded_pair(1_000_000_000,148_999_999,149_000_000,151_000_000).is_err());
    }
}
#[account]
pub struct GenesisMission{pub enabled:bool,pub total_sol:u64,pub total_usd:u64,pub contributors:u64}
#[account]
pub struct GenesisContributor{pub owner:Pubkey,pub total_sol:u64}
#[derive(Accounts)]
pub struct InitializeGenesis<'info>{
    #[account(mut,address=OFFICIAL_CREATOR)] pub admin:Signer<'info>,
    #[account(has_one=admin,seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(seeds=[b"exchange-sol-v2",config.key().as_ref(),&[1u8]],bump)] pub pool:Account<'info,PersonalSolWallet>,
    #[account(init,payer=admin,space=33,seeds=[b"genesis-mission",config.key().as_ref()],bump)] pub mission:Account<'info,GenesisMission>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct SetGenesisEnabled<'info>{
    #[account(address=OFFICIAL_CREATOR)] pub admin:Signer<'info>,
    #[account(has_one=admin,seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(mut,seeds=[b"genesis-mission",config.key().as_ref()],bump)] pub mission:Account<'info,GenesisMission>,
}
#[derive(Accounts)]
pub struct InitializeGenesisContributor<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Account<'info,Player>,
    #[account(seeds=[b"genesis-mission",config.key().as_ref()],bump)] pub mission:Account<'info,GenesisMission>,
    #[account(init,payer=owner,space=48,seeds=[b"genesis-contributor",mission.key().as_ref(),owner.key().as_ref()],bump)] pub contributor:Account<'info,GenesisContributor>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct ContributeGenesis<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Account<'info,Player>,
    #[account(mut,seeds=[b"genesis-mission",config.key().as_ref()],bump)] pub mission:Account<'info,GenesisMission>,
    #[account(mut,has_one=owner,seeds=[b"genesis-contributor",mission.key().as_ref(),owner.key().as_ref()],bump)] pub contributor:Account<'info,GenesisContributor>,
    #[account(mut,seeds=[b"exchange-sol-v2",config.key().as_ref(),&[1u8]],bump)] pub pool:Account<'info,PersonalSolWallet>,
    /// CHECK: pinned Pyth feed verified in read_sol_usd.
    pub oracle:UncheckedAccount<'info>,
    pub system_program:Program<'info,System>,
}
#[cfg(test)]
mod genesis_tests{
    use super::*;
    #[test]fn paired_deposit_requires_equal_oracle_value(){
        assert_eq!(genesis_pair_value(1_000_000_000,150_000_000,150_000_000).unwrap(),300_000_000);
        assert!(genesis_pair_value(1_000_000_000,0,150_000_000).is_err());
        assert!(genesis_pair_value(0,150_000_000,150_000_000).is_err());
        assert!(genesis_pair_value(1,1,1).is_err());
        assert!(genesis_pair_value(1_000_000_000,u64::MAX,150_000_000).is_err());
        assert_eq!(genesis_required_usdi(1_000_000_000,150_000_000),Some(150_000_000));
        assert_eq!(genesis_required_usdi(500_000_000,150_000_000),Some(75_000_000));
        assert_eq!(genesis_required_usdi(0,150_000_000),None);
        assert_eq!(genesis_required_usdi(1_000_000_000,0),None);
        assert_eq!(genesis_required_usdi(1,1),None);
        assert_eq!(genesis_required_usdi(u64::MAX,u64::MAX),None);
        assert!(genesis_pair_value(1_000_000_000,149_999_999,150_000_000).is_err());
        assert!(genesis_pair_value(1_000_000_000,150_000_001,150_000_000).is_err());
        let nav=genesis_nav(4_000_000_000,10_000_000_000,150_000_000).unwrap();
        assert_eq!(nav,10_600_000_000);
        assert_eq!(genesis_mint_shares(300_000_000,nav,nav).unwrap(),300_000_000);
    }
    #[test]fn community_reward_exact_window(){
        let start=1000;let end=start+GENESIS_REWARD_SECONDS;
        assert_eq!(genesis_reward_seconds(0,0,3600),0);
        assert_eq!(genesis_reward_seconds(start,0,900),0);
        assert_eq!(genesis_reward_seconds(start,900,200),100);
        assert_eq!(genesis_reward_seconds(start,1000,3600),3600);
        assert_eq!(genesis_reward_seconds(start,end-50,100),50);
        assert_eq!(genesis_reward_seconds(start,end,3600),0);
        assert_eq!(genesis_reward_seconds(start,start,100000),28800);
        let mut p=Player{owner:Pubkey::default(),config:Pubkey::default(),last_update:900,pending_hc:0,internal_hc:0,remainder:0,equipment:[Equipment::default();16],premium:[0;7]};
        p.equipment[0]=Equipment{active:true,hacker:0,laptop:0};
        let labs=MiningLaboratories{labs:0,extra:[Equipment::default();8]};
        let b=MiningBonuses{tools:false,server:false,vip_until:0,vip_bps:0};
        let mut cycle=MiningCycle{slots:[SlotCondition::default();24]};
        cycle.slots[0]=fresh_condition(0).unwrap();
        settle_cycle(&mut p,&labs,&b,&mut cycle,4500,start).unwrap();
        assert_eq!(p.pending_hc,5_486_111);
        assert_eq!(cycle.slots[0].energy,25200);
    }
    #[test]fn tier_boundaries_and_withdrawal(){
        let limits=[(100_000_001,800),(250_000_000,1600),(500_000_000,2400),(1_000_000_000,3200),(2_500_000_000,4000),(5_000_000_000,4800)];
        let mut previous=0;
        for (threshold,bonus) in limits{assert_eq!(genesis_tier_bps(threshold-1),previous);assert_eq!(genesis_tier_bps(threshold),bonus);previous=bonus;}
        assert_eq!(genesis_tier_bps(0),0);assert_eq!(genesis_tier_bps(u64::MAX),4800);assert_eq!(genesis_tier_bps(99_000_000),0);
    }
    #[test]fn share_mint_and_tier_packing(){
        assert_eq!(genesis_nav(1_000_000_000,50_000_000,150_000_000).unwrap(),200_000_000);
        assert_eq!(genesis_mint_shares(50_000_000,200_000_000,200_000_000).unwrap(),50_000_000);
        assert_eq!(genesis_mint_shares(50_000_000,250_000_000,200_000_000).unwrap(),40_000_000);
        assert!(genesis_mint_shares(1,1000,1).is_err());
        assert!(genesis_mint_shares(1,0,1).is_err());
        let mut b=MiningBonuses{tools:false,server:false,vip_until:42,vip_bps:3000};
        genesis_set_tier(&mut b,5_000_000_000);
        assert_eq!(b.vip_bps&0x0fff,3000);assert_eq!(b.vip_bps>>12,6);
        genesis_set_tier(&mut b,100_000_000);assert_eq!(b.vip_bps,3000);assert_eq!(b.vip_until,42);
    }
    #[test]fn proportional_redemption_reference(){
        assert_eq!(genesis_share_amount(1000,25,100),Some(250));
        assert_eq!(genesis_share_amount(700,25,100),Some(175));
        assert_eq!(genesis_share_amount(300,25,100),Some(75));
        let first=genesis_share_amount(1001,33,100).unwrap();
        let last=genesis_share_amount(1001-first,67,67).unwrap();
        assert_eq!(first+last,1001);
        assert_eq!(genesis_share_amount(u64::MAX,u64::MAX,u64::MAX),Some(u64::MAX));
        assert_eq!(genesis_share_amount(100,101,100),None);assert_eq!(genesis_share_amount(100,0,0),None);
        assert_eq!(genesis_redeemed_cost(1,1,100),Some(1));
        assert_eq!(genesis_redeemed_cost(1001,33,100),Some(331));
        assert_eq!(genesis_redeemed_cost(u64::MAX,u64::MAX,u64::MAX),Some(u64::MAX));
    }
    #[test]fn contribution_valuation(){
        assert_eq!(genesis_usd(1_000_000_000,150_000_000).unwrap(),150_000_000);
        assert_eq!(genesis_usd(500_000_000,150_000_000).unwrap(),75_000_000);
        assert!(genesis_usd(0,150_000_000).is_err());
        assert!(genesis_usd(1,1).is_err());
        assert!(genesis_usd(u64::MAX,u64::MAX).is_err());
    }
}
#[derive(Accounts)]
#[instruction(currency:u8)]
pub struct WithdrawPoolLiquidity<'info>{
    #[account(mut,address=OFFICIAL_CREATOR)] pub admin:Signer<'info>,
    #[account(has_one=admin,seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(mut,seeds=[b"exchange-sol-v2",config.key().as_ref(),&[currency]],bump)] pub pool:Account<'info,PersonalSolWallet>,
    #[account(constraint=mint.decimals==6 @ StoreError::InvalidMint)] pub mint:Account<'info,Mint>,
    #[account(mut,seeds=[b"exchange",config.key().as_ref(),&[currency]],bump,token::mint=mint,token::authority=config)] pub token_pool:Account<'info,TokenAccount>,
    #[account(mut,token::mint=mint,token::authority=admin)] pub destination:Account<'info,TokenAccount>,
    pub token_program:Program<'info,Token>,
}

fn oracle_rarity(value: &[u8;32]) -> Option<u8> {
    let roll=value.iter().copied().find(|v| *v<200)? % 100;
    Some(match roll {0..=54=>0,55..=82=>1,83..=94=>2,95..=98=>3,_=>4})
}
#[cfg(test)]
mod oracle_rarity_tests {
    use super::oracle_rarity;
    #[test] fn exact_weights(){
        let mut counts=[0u32;5];
        for n in 0..200u8 { counts[oracle_rarity(&[n;32]).unwrap() as usize]+=1; }
        assert_eq!(counts,[110,56,24,8,2]);
    }
    #[test] fn rejects_biased_bytes(){
        assert_eq!(oracle_rarity(&[255;32]),None);
        let mut data=[255;32];data[31]=99;
        assert_eq!(oracle_rarity(&data),Some(4));
    }
}

#[derive(Accounts)]
#[instruction(kind:u8,currency:u8,order:u64)]
pub struct BuyBoxRandom<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    #[account(has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    /// CHECK: canonical referral PDA and account contents checked in handler.
    pub referral: UncheckedAccount<'info>,
    /// CHECK: canonical USDI config validated for USDI purchases.
    pub usdi: UncheckedAccount<'info>,
    #[account(constraint=mint.decimals == 6 @ StoreError::InvalidMint)] pub mint: Account<'info, Mint>,
    #[account(mut, token::mint=mint, seeds=[if currency==0 {b"personal".as_ref()} else {b"personal-usdi".as_ref()},player.key().as_ref()],bump,token::authority=config)] pub source: Account<'info, TokenAccount>,
    #[account(mut, token::mint=mint, token::authority=config)] pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint=mint, constraint=ecosystem.owner == config.treasury @ StoreError::InvalidDestinations)] pub ecosystem: Account<'info, TokenAccount>,
    #[account(mut, token::mint=mint)] pub affiliate: Account<'info, TokenAccount>,
    #[account(init, payer=owner, space=8+32+1+1+8+8+1, seeds=[b"box", config.key().as_ref(), owner.key().as_ref(), &order.to_le_bytes()], bump)] pub box_receipt: Account<'info, BoxReceipt>,
    /// CHECK: pinned Switchboard owner, queue, discriminator and data checked in handler.
    pub randomness: UncheckedAccount<'info>,
    #[account(init,payer=owner,space=8+32+8+32+32+32+32+8,seeds=[b"box-random",randomness.key().as_ref()],bump)]
    pub request:Account<'info,BoxRandomRequest>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}


#[derive(Accounts)]
#[instruction(kind:u8,currency:u8,order:u64,seed:[u8;32])]
pub struct BuyBoxOrao<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    #[account(has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    /// CHECK: canonical referral PDA and account contents checked in handler.
    pub referral: UncheckedAccount<'info>,
    /// CHECK: canonical USDI config validated for USDI purchases.
    pub usdi: UncheckedAccount<'info>,
    #[account(constraint=mint.decimals == 6 @ StoreError::InvalidMint)] pub mint: Account<'info, Mint>,
    #[account(mut, token::mint=mint, seeds=[if currency==0 {b"personal".as_ref()} else {b"personal-usdi".as_ref()},player.key().as_ref()],bump,token::authority=config)] pub source: Account<'info, TokenAccount>,
    #[account(mut, token::mint=mint, token::authority=config)] pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint=mint, constraint=ecosystem.owner == config.treasury @ StoreError::InvalidDestinations)] pub ecosystem: Account<'info, TokenAccount>,
    #[account(mut, token::mint=mint)] pub affiliate: Account<'info, TokenAccount>,
    #[account(init, payer=owner, space=8+32+1+1+8+8+1, seeds=[b"box", config.key().as_ref(), owner.key().as_ref(), &order.to_le_bytes()], bump)] pub box_receipt: Account<'info, BoxReceipt>,
    /// CHECK: verified canonical ORAO network PDA.
    #[account(mut)] pub network:UncheckedAccount<'info>,
    /// CHECK: verified by ORAO CPI.
    #[account(mut)] pub oracle_treasury:UncheckedAccount<'info>,
    /// CHECK: fresh canonical request PDA verified in CPI helper.
    #[account(mut)] pub randomness:UncheckedAccount<'info>,
    /// CHECK: pinned ORAO executable.
    #[account(address=ORAO_ID,executable)] pub orao_program:UncheckedAccount<'info>,
    #[account(init,payer=owner,space=105,seeds=[b"box-orao",box_receipt.key().as_ref()],bump)] pub orao_request:Account<'info,BoxOraoRequest>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    #[account(mut,seeds=[b"character-registry-v1",config.key().as_ref()],bump)] pub character_registry: Box<Account<'info,CharacterRegistry>>,
}


#[account]
pub struct BoxRandomRequest {pub receipt:Pubkey,pub seed:u64,pub hash:[u8;32],pub oracle:Pubkey,pub randomness:Pubkey,pub referrer:Pubkey,pub commission:u64}
#[derive(Accounts)]
pub struct RevealBoxRandom<'info>{
    #[account(mut)]pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)]pub config:Account<'info,Config>,
    #[account(mut,has_one=owner,seeds=[b"box",config.key().as_ref(),owner.key().as_ref(),&box_receipt.order.to_le_bytes()],bump)]pub box_receipt:Account<'info,BoxReceipt>,
    /// CHECK: verified against the committed request and official oracle program.
    pub randomness:UncheckedAccount<'info>,
    #[account(seeds=[b"box-random",randomness.key().as_ref()],bump,has_one=randomness,constraint=request.receipt==box_receipt.key() @ StoreError::InvalidItem)]pub request:Account<'info,BoxRandomRequest>,
    /// CHECK: migration marker; legacy settlement requires an uninitialized marker.
    #[account(seeds=[b"box-orao",box_receipt.key().as_ref()],bump)] pub orao_request:UncheckedAccount<'info>,
    #[account(init,payer=owner,space=43,seeds=[b"item",box_receipt.key().as_ref()],bump)]pub item:Account<'info,InventoryItem>,
    pub system_program:Program<'info,System>,
}
// Fixed Switchboard On-Demand RandomnessAccountData ABI: discriminator + repr(C) fields.
// Fail closed on unknown versions; no browser-supplied random value.
const SB_DEVNET:Pubkey=anchor_lang::solana_program::pubkey!("Aio4gaXjXzJNVLtzwtNVmSqGKpANtXhybbkhtAC94ji2");
const SB_QUEUE:Pubkey=anchor_lang::solana_program::pubkey!("EYiAmGSdsQTuCw413V5BzaruWuCCSDgTPtBGvLkXHbe7");
struct SbRoll{authority:Pubkey,hash:[u8;32],seed:u64,oracle:Pubkey,reveal:u64,value:[u8;32]}
fn parse_switchboard(d:&[u8])->Result<SbRoll>{
    // Match the official RandomnessAccountData parser: minimum size, not exact allocation.
    // Compatible with appended reserved bytes only; a changed discriminator or field ABI requires review.
    require!(d.len()>=408 && d[..8]==[10,66,229,135,220,239,217,114],StoreError::InvalidItem);
    require_keys_eq!(Pubkey::new_from_array(d[40..72].try_into().unwrap()),SB_QUEUE,StoreError::InvalidItem);
    Ok(SbRoll{authority:Pubkey::new_from_array(d[8..40].try_into().unwrap()),hash:d[72..104].try_into().unwrap(),seed:u64::from_le_bytes(d[104..112].try_into().unwrap()),oracle:Pubkey::new_from_array(d[112..144].try_into().unwrap()),reveal:u64::from_le_bytes(d[144..152].try_into().unwrap()),value:d[152..184].try_into().unwrap()})
}
// Check the original commitment even when settlement resumes in a later slot.
fn validated_box_rarity(opened: bool, request: &BoxRandomRequest, sb: &SbRoll, owner: Pubkey, slot: u64) -> Result<u8> {
    require!(!opened, StoreError::InvalidItem);
    require!(sb.seed==request.seed && sb.hash==request.hash && sb.oracle==request.oracle && sb.reveal<=slot && sb.reveal>sb.seed, StoreError::InvalidItem);
    require_keys_eq!(sb.authority, owner, StoreError::InvalidDestinations);
    oracle_rarity(&sb.value).ok_or_else(|| error!(StoreError::InvalidItem))
}

#[cfg(test)]
mod box_recovery_tests {
    use super::*;

    fn fixture() -> (BoxRandomRequest, SbRoll, Pubkey) {
        let owner = Pubkey::new_unique();
        let oracle = Pubkey::new_unique();
        let request = BoxRandomRequest {
            receipt: Pubkey::new_unique(), seed: 100, hash: [42;32],
            oracle, randomness: Pubkey::new_unique(), referrer: Pubkey::default(), commission: 0,
        };
        let sb = SbRoll { authority: owner, hash: request.hash, seed: 100, oracle, reveal: 101, value: [99;32] };
        (request, sb, owner)
    }

    #[test]
    fn recover_same_result_later_and_reject_duplicate() {
        let (request, sb, owner) = fixture();
        assert_eq!(validated_box_rarity(false, &request, &sb, owner, 101).unwrap(), 4);
        assert_eq!(validated_box_rarity(false, &request, &sb, owner, 10000).unwrap(), 4);
        assert!(validated_box_rarity(true, &request, &sb, owner, 10000).is_err());
    }

    #[test]
    fn reject_wrong_commitment_or_unrevealed_result() {
        let (request, mut sb, owner) = fixture();
        assert!(validated_box_rarity(false, &request, &sb, owner, 100).is_err());
        sb.reveal = 100;
        assert!(validated_box_rarity(false, &request, &sb, owner, 101).is_err());
        sb.reveal = 101;
        sb.seed = 99;
        assert!(validated_box_rarity(false, &request, &sb, owner, 101).is_err());
        sb.seed = 100;
        sb.hash = [43;32];
        assert!(validated_box_rarity(false, &request, &sb, owner, 101).is_err());
        sb.hash = request.hash;
        sb.oracle = Pubkey::new_unique();
        assert!(validated_box_rarity(false, &request, &sb, owner, 101).is_err());
        sb.oracle = request.oracle;
        assert!(validated_box_rarity(false, &request, &sb, Pubkey::new_unique(), 101).is_err());
        sb.value = [255;32];
        assert!(validated_box_rarity(false, &request, &sb, owner, 101).is_err());
    }
}

fn read_switchboard(info:&AccountInfo)->Result<SbRoll>{
    require_keys_eq!(*info.owner,SB_DEVNET,StoreError::InvalidItem);
    parse_switchboard(&info.try_borrow_data()?)
}
#[cfg(test)]
mod sb_layout_tests {
    use super::*;
    #[test]fn validates_layout_and_queue(){
        let mut d=[0u8;408];assert!(parse_switchboard(&d).is_err());
        d[..8].copy_from_slice(&[10,66,229,135,220,239,217,114]);assert!(parse_switchboard(&d).is_err());
        d[40..72].copy_from_slice(SB_QUEUE.as_ref());d[104..112].copy_from_slice(&42u64.to_le_bytes());d[144..152].copy_from_slice(&43u64.to_le_bytes());d[152]=99;
        let r=parse_switchboard(&d).unwrap();assert_eq!(r.seed,42);assert_eq!(r.reveal,43);assert_eq!(oracle_rarity(&r.value),Some(4));
        assert!(parse_switchboard(&d[..407]).is_err());
        let mut padded=[0u8;480];padded[..408].copy_from_slice(&d);
        let r=parse_switchboard(&padded).unwrap();assert_eq!(r.seed,42);assert_eq!(r.reveal,43);assert_eq!(oracle_rarity(&r.value),Some(4));
        assert!(parse_switchboard(&padded[..479]).is_ok());
        for size in [408usize,409,480,512,1024,4096] {
            let mut extended=vec![0xA5;size];extended[..408].copy_from_slice(&d);
            let parsed=parse_switchboard(&extended).unwrap();
            assert_eq!(parsed.seed,42);assert_eq!(parsed.reveal,43);assert_eq!(parsed.hash,r.hash);assert_eq!(parsed.value,r.value);
            extended[0]^=1;assert!(parse_switchboard(&extended).is_err());extended[0]^=1;
            extended[40]^=1;assert!(parse_switchboard(&extended).is_err());
        }
        for size in [0usize,7,8,183,184,407] {assert!(parse_switchboard(&d[..size]).is_err());}
        padded[0]^=1;assert!(parse_switchboard(&padded).is_err());padded[0]^=1;
        padded[40]^=1;assert!(parse_switchboard(&padded).is_err());
    }
}

#[derive(Accounts)]
pub struct RegisterReferred<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(init,payer=owner,space=Player::SPACE,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Account<'info,Player>,
    #[account(has_one=config,seeds=[b"player",config.key().as_ref(),referrer.owner.as_ref()],bump)] pub referrer:Account<'info,Player>,
    #[account(init,payer=owner,space=72,seeds=[b"referral",config.key().as_ref(),owner.key().as_ref()],bump)] pub referral:Account<'info,Referral>,
    pub system_program:Program<'info,System>,
}


fn shop_total(item: u8, count: u32) -> Result<u64> {
    let price = match item { 0 => 500_000_000u64, 1 => 1_000_000_000, 2 if count < 5 => 50_000_000_000u64 << count, _ => return err!(StoreError::InvalidItem) };
    price.checked_add(game_fee(price)).ok_or_else(|| error!(StoreError::Overflow))
}

#[account]
pub struct ShopInventory { pub owner: Pubkey, pub config: Pubkey, pub counts: [u32; 3] }
#[account]
pub struct ShopReceipt { pub owner: Pubkey, pub item: u8, pub order: u64, pub total: u64 }

#[derive(Accounts)]
pub struct InitializeShop<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump)] pub config: Account<'info, Config>,
    #[account(has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    #[account(init, payer=owner, space=84, seeds=[b"shop", player.key().as_ref()], bump)] pub shop: Account<'info, ShopInventory>,
    pub system_program: Program<'info, System>,
}
#[derive(Accounts)]
#[instruction(item:u8, order:u64)]
pub struct PurchaseShop<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds=[b"config", OFFICIAL_CREATOR.as_ref()], bump, has_one=mint)] pub config: Account<'info, Config>,
    #[account(mut, has_one=owner, has_one=config, seeds=[b"player", config.key().as_ref(), owner.key().as_ref()], bump)] pub player: Account<'info, Player>,
    #[account(mut, has_one=owner, has_one=config, seeds=[b"shop", player.key().as_ref()], bump)] pub shop: Account<'info, ShopInventory>,
    #[account(constraint=mint.decimals == 6 @ StoreError::InvalidMint)] pub mint: Account<'info, Mint>,
    #[account(mut, seeds=[b"personal", player.key().as_ref()], bump, token::mint=mint, token::authority=config)] pub source: Account<'info, TokenAccount>,
    #[account(mut, seeds=[b"reserve", config.key().as_ref()], bump, token::mint=mint, token::authority=config)] pub reserve: Account<'info, TokenAccount>,
    #[account(init, payer=owner, space=57, seeds=[b"shop-receipt", player.key().as_ref(), &order.to_le_bytes()], bump)] pub receipt: Account<'info, ShopReceipt>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    #[account(mut, seeds=[b"laboratories", player.key().as_ref()], bump)] pub laboratories: Account<'info, MiningLaboratories>,
    #[account(mut, seeds=[b"mining-bonuses", player.key().as_ref()], bump)] pub bonuses: Account<'info, MiningBonuses>,
    #[account(mut, seeds=[b"mining-cycle", player.key().as_ref()], bump)] pub cycle: Account<'info, MiningCycle>,
}
#[cfg(test)]
mod shop_price_tests {
    use super::*;
    #[test]
    fn fixed_catalog_in_micro_hc() {
        assert_eq!(shop_total(0,0).unwrap(), 510_000_000);
        assert_eq!(shop_total(1,0).unwrap(), 1_020_000_000);
        for (count, total) in [51_000u64,102_000,204_000,408_000,816_000].iter().enumerate() {
            assert_eq!(shop_total(2,count as u32).unwrap(), total * 1_000_000);
        }
        assert!(shop_total(2,5).is_err());
        assert!(shop_total(3,0).is_err());
        assert!(shop_total(255,0).is_err());
    }
}

// Devnet mining schedule regression tests; balances use six decimal places.
#[cfg(test)]
mod devnet_mining_balance_tests {
    use super::*;
    fn player(hacker: u8, laptop: u8) -> Player {
        let mut equipment = [Equipment::default(); 16];
        equipment[0] = Equipment { active: true, hacker, laptop };
        Player { owner: Pubkey::default(), config: Pubkey::default(), last_update: 0,
            pending_hc: 0, internal_hc: 0, remainder: 0, equipment, premium: [0; 7] }
    }
    #[test]
    fn approved_hourly_rates_all_rarities() {
        for (laptop, rate) in [5u64, 8, 12, 20, 30].iter().enumerate() {
            for (hacker, multiplier) in [100u64, 105, 110, 120, 130].iter().enumerate() {
                let mut p = player(hacker as u8, laptop as u8);
                settle(&mut p, 3600,0).unwrap();
                assert_eq!(p.pending_hc, rate * multiplier * 10_000);
            }
        }
    }
    #[test]
    fn laboratories_capacity_bonus_and_grandfathering() {
        let mut p = player(0,0);
        let mut labs = MiningLaboratories { labs: 0, extra: [Equipment::default(); 8] };
        for n in 0..=5 { labs.labs=n; assert_eq!(capacity(&labs), 4+4*n as usize); }
        labs.labs=0;
        assert!(require_free_slot(&p,&labs,3).is_ok());
        assert!(require_free_slot(&p,&labs,4).is_err());
        p.equipment[15]=Equipment {active:true,hacker:0,laptop:0};
        labs.labs=1;
        settle_labs(&mut p,&labs,3600,0).unwrap();
        assert_eq!(p.pending_hc,10_200_000);
        labs.labs=5;
        *mining_slot_mut(&mut p,&mut labs,23).unwrap()=Equipment {active:true,hacker:4,laptop:4};
        assert!(require_free_slot(&p,&labs,24).is_err());
        settle_labs(&mut p,&labs,7200,0).unwrap();
        assert_eq!(p.pending_hc,64_100_000);
    }
    #[test]
    fn legacy_release_preserves_rarity_condition_and_accrued_hc() {
        let mut p=player(2,1);
        let mut labs=MiningLaboratories {labs:0,extra:[Equipment::default();8]};
        let b=MiningBonuses {tools:false,server:false,vip_until:0,vip_bps:0};
        let mut cycle=MiningCycle {slots:[SlotCondition::default();24]};
        cycle.slots[0]=SlotCondition {energy:7200,wear:10000,resting:false};
        p.pending_hc=123;
        let (e,state)=release_legacy_slot(&mut p,&mut labs,&b,&mut cycle,0,3600,0).unwrap();
        assert_eq!((e.hacker,e.laptop),(2,1));
        assert_eq!((state.energy,state.wear),(3600,6400));
        assert_eq!(p.pending_hc,8_800_123);
        assert!(!p.equipment[0].active);
        assert_eq!(cycle.slots[0].energy,0);
        assert!(release_legacy_slot(&mut p,&mut labs,&b,&mut cycle,0,3600,0).is_err());
        assert!(release_legacy_slot(&mut p,&mut labs,&b,&mut cycle,24,3600,0).is_err());
        assert!(require_free_slot(&p,&labs,0).is_ok());
    }
    #[test]
    fn mining_cycle_energy_rest_and_wear() {
        let mut p=player(0,0);
        let labs=MiningLaboratories {labs:0,extra:[Equipment::default();8]};
        let b=MiningBonuses {tools:false,server:false,vip_until:0,vip_bps:0};
        let mut cycle=MiningCycle {slots:[SlotCondition::default();24]};
        cycle.slots[0]=fresh_condition(0).unwrap();
        settle_cycle(&mut p,&labs,&b,&mut cycle,36000,0).unwrap();
        assert_eq!(p.pending_hc,40_000_000);
        assert_eq!(cycle.slots[0].energy,0);
        assert_eq!(cycle.slots[0].wear,160*3600);
        settle_cycle(&mut p,&labs,&b,&mut cycle,39600,0).unwrap();
        assert_eq!(p.pending_hc,40_000_000);
        cycle.slots[0].resting=true;
        settle_cycle(&mut p,&labs,&b,&mut cycle,54000,0).unwrap();
        assert_eq!(cycle.slots[0].energy,28800);
        assert_eq!(cycle.slots[0].wear,160*3600);
        assert_eq!(p.pending_hc,40_000_000);
        cycle.slots[0].resting=false;cycle.slots[0].wear=1800;
        settle_cycle(&mut p,&labs,&b,&mut cycle,57600,0).unwrap();
        assert_eq!(p.pending_hc,42_500_000);
        assert_eq!(cycle.slots[0].wear,0);
        assert_eq!(cycle.slots[0].energy,27000);
    }
    #[test]
    fn premium_bonuses_and_vip_expiry() {
        let mut p = player(0,0);
        p.premium=[1;7];
        let labs=MiningLaboratories {labs:5,extra:[Equipment::default();8]};
        let b=MiningBonuses {tools:true,server:true,vip_until:1800,vip_bps:3000};
        assert_eq!(price_for(6).unwrap()+game_fee(price_for(6).unwrap()),306_000_000);
        assert_eq!(permanent_bonus_bps(&p,&labs,&b),4550);
        settle_with_bonuses(&mut p,&labs,&b,3600,0).unwrap();
        assert_eq!(p.pending_hc,8_025_000);
        settle_with_bonuses(&mut p,&labs,&b,7200,0).unwrap();
        assert_eq!(p.pending_hc,15_300_000);
    }
    #[test]
    fn bonus_once_and_no_retroactive_vip() {
        let mut p=player(0,0);
        p.premium=[2,0,0,0,0,0,2];
        let labs=MiningLaboratories {labs:0,extra:[Equipment::default();8]};
        let mut b=MiningBonuses {tools:true,server:true,vip_until:0,vip_bps:0};
        assert_eq!(permanent_bonus_bps(&p,&labs,&b),650);
        settle_with_bonuses(&mut p,&labs,&b,3600,0).unwrap();
        assert_eq!(p.pending_hc,5_325_000);
        b.vip_until=7200;b.vip_bps=500;
        settle_with_bonuses(&mut p,&labs,&b,7200,0).unwrap();
        assert_eq!(p.pending_hc,10_900_000);
        settle_with_bonuses(&mut p,&labs,&b,10800,0).unwrap();
        assert_eq!(p.pending_hc,16_225_000);
    }
    #[test]
    fn mythical_daily_and_offline_cap() {
        let mut p = player(4, 4);
        settle(&mut p, 86400,0).unwrap();
        assert_eq!(p.pending_hc, 312_000_000);
        let mut p = player(4, 4);
        for now in [28800, 57600, 86400] { settle(&mut p, now,0).unwrap(); }
        assert_eq!(p.pending_hc, 936_000_000);
        assert_eq!(p.pending_hc - game_fee(p.pending_hc), 917_280_000);
    }
}

 
// Pyth Core canonical SOL/USD shard-zero PriceUpdateV2 account.
// Verify ownership, discriminator, Full verification, feed identity, time and confidence.
// Price normalized to micro-USD per SOL; never substitute AMM reserves for USDI price.
const SOL_USD_FEED_ID: [u8;32] = [239,13,139,111,218,44,235,164,29,161,93,64,149,209,218,57,42,13,47,142,208,198,199,188,15,76,250,200,194,128,181,109];
fn parse_sol_usd(d: &[u8], now: i64) -> Option<u64> {
    if d.len()<101 || d[..8]!=[34,241,35,99,157,126,244,205] || d[40]!=1 || d[41..73]!=SOL_USD_FEED_ID {return None;}
    let price=i64::from_le_bytes(d[73..81].try_into().ok()?);
    let conf=u64::from_le_bytes(d[81..89].try_into().ok()?);
    let expo=i32::from_le_bytes(d[89..93].try_into().ok()?);
    let published=i64::from_le_bytes(d[93..101].try_into().ok()?);
    let age=now.checked_sub(published)?;
    if !(0..=120).contains(&age) || price<=0 || (conf as u128)*10000>(price as u128)*50 || !(-12..=0).contains(&expo) {return None;}
    let scale=expo+6;
    let p=if scale>=0 {(price as u128).checked_mul(10u128.pow(scale as u32))?} else {(price as u128)/10u128.pow((-scale) as u32)};
    let p=u64::try_from(p).ok()?;
    if p==0 {None} else {Some(p)}
}
fn read_sol_usd(a:&AccountInfo, now:i64)->Result<u64>{
    require_keys_eq!(a.key(), anchor_lang::solana_program::pubkey!("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE"), StoreError::InvalidItem);
    require_keys_eq!(*a.owner, anchor_lang::solana_program::pubkey!("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ"), StoreError::InvalidItem);
    parse_sol_usd(&a.try_borrow_data()?,now).ok_or_else(||error!(StoreError::InvalidItem))
}
fn usdi_fixed_output(sell_sol:bool, input:u64, price:u64)->Option<u64>{
    if input==0 || price==0 {return None;}
    let net=input.checked_sub(input/50+u64::from(input%50!=0))? as u128;
    let out=if sell_sol {net.checked_mul(price as u128)?/1_000_000_000} else {net.checked_mul(1_000_000_000)?/(price as u128)};
    let out=u64::try_from(out).ok()?;
    if out==0 {None} else {Some(out)}
}
#[cfg(test)]
mod usdi_fixed_tests {
    use super::*;
    #[test] fn fixed_price_and_fee(){
        assert_eq!(usdi_fixed_output(true,1_000_000_000,100_000_000),Some(98_000_000));
        assert_eq!(usdi_fixed_output(false,100_000_000,100_000_000),Some(980_000_000));
        assert_eq!(usdi_fixed_output(true,1_000_000_000,200_000_000),Some(196_000_000));
        assert_eq!(usdi_fixed_output(false,100_000_000,200_000_000),Some(490_000_000));
        assert_eq!(usdi_fixed_output(true,1,100_000_000),None);
        assert_eq!(usdi_fixed_output(false,100,0),None);
    }
    #[test] fn reject_wrong_or_stale_oracle(){
        let mut d=[0u8;134];
        d[..8].copy_from_slice(&[34,241,35,99,157,126,244,205]);
        d[40]=1;d[41..73].copy_from_slice(&SOL_USD_FEED_ID);
        d[73..81].copy_from_slice(&10_000_000_000i64.to_le_bytes());
        d[81..89].copy_from_slice(&1_000_000u64.to_le_bytes());
        d[89..93].copy_from_slice(&(-8i32).to_le_bytes());
        d[93..101].copy_from_slice(&1000i64.to_le_bytes());
        assert_eq!(parse_sol_usd(&d,1120),Some(100_000_000));
        assert_eq!(parse_sol_usd(&d,1121),None);
        assert_eq!(parse_sol_usd(&d,999),None);
        d[40]=0;assert_eq!(parse_sol_usd(&d,1000),None);
        d[40]=1;d[41]^=1;assert_eq!(parse_sol_usd(&d,1000),None);
        d[41]^=1;d[81..89].copy_from_slice(&100_000_000u64.to_le_bytes());assert_eq!(parse_sol_usd(&d,1000),None);
    }
}

const ORAO_ID:Pubkey=anchor_lang::solana_program::pubkey!("VRFzZoJdhFWL8rkvu87LpKM3RbcVezpMEc6X5GVDr7y");
#[account]
pub struct BoxOraoRequest{pub receipt:Pubkey,pub seed:[u8;32],pub randomness:Pubkey}
#[derive(Accounts)]
pub struct MigrateBoxOrao<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(has_one=owner,seeds=[b"box",config.key().as_ref(),owner.key().as_ref(),&box_receipt.order.to_le_bytes()],bump)] pub box_receipt:Account<'info,BoxReceipt>,
    /// CHECK: legacy Switchboard account authenticated in handler.
    pub old_randomness:UncheckedAccount<'info>,
    #[account(seeds=[b"box-random",old_randomness.key().as_ref()],bump,constraint=old_request.receipt==box_receipt.key() && old_request.randomness==old_randomness.key() @ StoreError::InvalidItem)] pub old_request:Account<'info,BoxRandomRequest>,
    /// CHECK: verified canonical ORAO network PDA.
    #[account(mut)] pub network:UncheckedAccount<'info>,
    /// CHECK: verified by ORAO CPI.
    #[account(mut)] pub oracle_treasury:UncheckedAccount<'info>,
    /// CHECK: fresh canonical request PDA verified in CPI helper.
    #[account(mut)] pub randomness:UncheckedAccount<'info>,
    /// CHECK: pinned ORAO executable.
    #[account(address=ORAO_ID,executable)] pub orao_program:UncheckedAccount<'info>,
    #[account(init,payer=owner,space=104,seeds=[b"box-orao",box_receipt.key().as_ref()],bump)] pub orao_request:Account<'info,BoxOraoRequest>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct RevealBoxOrao<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(mut,has_one=owner,seeds=[b"box",config.key().as_ref(),owner.key().as_ref(),&box_receipt.order.to_le_bytes()],bump)] pub box_receipt:Account<'info,BoxReceipt>,
    /// CHECK: verified ORAO owner, PDA and fulfilled account ABI.
    pub randomness:UncheckedAccount<'info>,
    #[account(seeds=[b"box-orao",box_receipt.key().as_ref()],bump,has_one=randomness,constraint=orao_request.receipt==box_receipt.key() @ StoreError::InvalidItem)] pub orao_request:Account<'info,BoxOraoRequest>,
    #[account(init,payer=owner,space=43,seeds=[b"item",box_receipt.key().as_ref()],bump)] pub item:Account<'info,InventoryItem>,
    pub system_program:Program<'info,System>,
}

include!("character_stats.rs");
#[account]
pub struct CharacterRegistry {pub issued:[u8;150],pub pending:u16}
#[account]
pub struct CharacterIdentity {pub item:Pubkey,pub id:u16,pub hp:u16,pub attack:u16,pub defense:u16,pub mana:u16}
#[derive(Accounts)]
pub struct InitializeCharacterRegistry<'info>{
    #[account(mut,address=OFFICIAL_CREATOR)] pub admin:Signer<'info>,
    #[account(has_one=admin,seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(init,payer=admin,space=160,seeds=[b"character-registry-v1",config.key().as_ref()],bump)] pub registry:Box<Account<'info,CharacterRegistry>>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct RevealCharacterOrao<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(mut,has_one=owner,seeds=[b"box",config.key().as_ref(),owner.key().as_ref(),&box_receipt.order.to_le_bytes()],bump)] pub box_receipt:Account<'info,BoxReceipt>,
    /// CHECK: verified ORAO owner, PDA and fulfilled account ABI.
    pub randomness:UncheckedAccount<'info>,
    #[account(seeds=[b"box-orao",box_receipt.key().as_ref()],bump,has_one=randomness,constraint=orao_request.receipt==box_receipt.key() @ StoreError::InvalidItem)] pub orao_request:Account<'info,BoxOraoRequest>,
    #[account(init,payer=owner,space=43,seeds=[b"item",box_receipt.key().as_ref()],bump)] pub item:Account<'info,InventoryItem>,
    pub system_program:Program<'info,System>,
    #[account(mut,seeds=[b"character-registry-v1",config.key().as_ref()],bump)] pub registry:Box<Account<'info,CharacterRegistry>>,
    #[account(init,payer=owner,space=50,seeds=[b"character-identity-v1",item.key().as_ref()],bump)] pub identity:Account<'info,CharacterIdentity>,
}

pub const CREATOR_REWARD_PROGRAM:Pubkey=anchor_lang::solana_program::pubkey!("5wvkFxniw8SGspRDzfgU2V691YkqYav6NbZYX6eDuRNJ");
#[account]
pub struct CreatorEpicPool {pub ids:[u16;40],pub next:u8}
#[derive(Accounts)]
pub struct InitializeCreatorEpicPool<'info>{
    #[account(mut,address=OFFICIAL_CREATOR)] pub admin:Signer<'info>,
    #[account(has_one=admin,seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Box<Account<'info,Config>>,
    #[account(mut,seeds=[b"character-registry-v1",config.key().as_ref()],bump)] pub registry:Box<Account<'info,CharacterRegistry>>,
    #[account(init,payer=admin,space=89,seeds=[b"creator-epic-pool-v1",config.key().as_ref()],bump)] pub pool:Box<Account<'info,CreatorEpicPool>>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct ClaimCreatorEpic<'info>{
    #[account(mut)] pub payer:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Box<Account<'info,Config>>,
    #[account(mut,seeds=[b"creator-epic-pool-v1",config.key().as_ref()],bump)] pub pool:Box<Account<'info,CreatorEpicPool>>,
    /// CHECK: recipient is bound to the canonical paid wallet receipt below.
    pub recipient:UncheckedAccount<'info>,
    /// CHECK: external canonical state PDA and program ownership.
    #[account(seeds=[b"creator-rewards",OFFICIAL_CREATOR.as_ref()],bump,seeds::program=CREATOR_REWARD_PROGRAM,owner=CREATOR_REWARD_PROGRAM)] pub creator_state:UncheckedAccount<'info>,
    /// CHECK: external canonical receipt; exact account layout, owner and amount checked.
    #[account(seeds=[b"creator-paid-wallet",creator_state.key().as_ref(),recipient.key().as_ref()],bump,seeds::program=CREATOR_REWARD_PROGRAM,owner=CREATOR_REWARD_PROGRAM)] pub creator_receipt:UncheckedAccount<'info>,
    // The item itself is the permanent per-wallet claim receipt. No close instruction.
    #[account(init,payer=payer,space=43,seeds=[b"creator-epic-item-v1",config.key().as_ref(),recipient.key().as_ref()],bump)] pub item:Box<Account<'info,InventoryItem>>,
    #[account(init,payer=payer,space=50,seeds=[b"character-identity-v1",item.key().as_ref()],bump)] pub identity:Box<Account<'info,CharacterIdentity>>,
    #[account(init,payer=payer,space=12,seeds=[b"item-condition",item.key().as_ref()],bump)] pub condition:Box<Account<'info,ItemCondition>>,
    pub system_program:Program<'info,System>,
}
fn reserve_creator_epics(reg:&mut CharacterRegistry)->Result<[u16;40]>{
    require!(character_remaining(reg)>=reg.pending.saturating_add(40),StoreError::InsufficientReserve);
    let mut ids=[0u16;40];let mut count=0usize;
    for i in 850..1050 {if !character_taken(reg,i) {ids[count]=(i+1) as u16;count+=1;if count==40{break;}}}
    require!(count==40,StoreError::InsufficientReserve);
    for id in ids {let i=id as usize-1;reg.issued[i/8]|=1u8<<(i%8);}
    Ok(ids)
}
#[cfg(test)]
mod creator_epic_tests {
    use super::*;
    #[test] fn reserve_40_unique_epics_without_affecting_pending(){
        let mut r=CharacterRegistry{issued:[0;150],pending:2};
        r.issued[850/8]|=1u8<<(850%8);
        let ids=reserve_creator_epics(&mut r).unwrap();
        assert_eq!(ids[0],852);assert_eq!(ids[39],891);assert_eq!(r.pending,2);
        for id in ids {assert!(character_taken(&r,id as usize-1));}
        assert_eq!(character_remaining(&r),1159);
    }
    #[test] fn insufficient_stock_does_not_mutate(){
        let mut r=CharacterRegistry{issued:[0;150],pending:0};
        for i in 850..1011 {r.issued[i/8]|=1u8<<(i%8);}
        let before=r.issued;
        assert!(reserve_creator_epics(&mut r).is_err());assert_eq!(r.issued,before);
        let mut r=CharacterRegistry{issued:[0;150],pending:1161};
        assert!(reserve_creator_epics(&mut r).is_err());assert_eq!(r.issued,[0;150]);
    }
}
const CHARACTER_ENDS:[usize;6]=[0,500,850,1050,1150,1200];
const CHARACTER_WEIGHTS:[u16;5]=[55,28,12,4,1];
fn character_taken(reg:&CharacterRegistry,i:usize)->bool {reg.issued[i/8]&(1u8<<(i%8))!=0}
fn character_remaining(reg:&CharacterRegistry)->u16 {1200-reg.issued.iter().map(|b|b.count_ones() as u16).sum::<u16>()}
fn reserve_character(reg:&mut CharacterRegistry)->Result<()> {
    require!(reg.pending<character_remaining(reg),StoreError::InvalidItem);
    reg.pending=reg.pending.checked_add(1).ok_or(StoreError::Overflow)?;
    Ok(())
}
fn character_roll(bytes:&[u8],n:u16)->Result<u16>{
    require!(n>0,StoreError::InvalidItem);
    let bound=65536u32/u32::from(n)*u32::from(n);
    for chunk in bytes.chunks_exact(2) {
        let x=u32::from(u16::from_le_bytes([chunk[0],chunk[1]]));
        if x<bound {return Ok((x%u32::from(n)) as u16);}
    }
    Err(error!(StoreError::InvalidItem))
}
fn issue_character(reg:&mut CharacterRegistry,entropy:&[u8])->Result<(u16,u8)>{
    require!(entropy.len()==64&&reg.pending>0&&reg.pending<=character_remaining(reg),StoreError::InvalidItem);
    let mut counts=[0u16;5];let mut weights=0u16;
    for t in 0..5{
        for i in CHARACTER_ENDS[t]..CHARACTER_ENDS[t+1]{if !character_taken(reg,i){counts[t]+=1;}}
        if counts[t]>0 {weights+=CHARACTER_WEIGHTS[t];}
    }
    let mut rank=character_roll(&entropy[..32],weights)?;
    let mut tier=0usize;
    for t in 0..5{
        if counts[t]==0 {continue;}
        if rank<CHARACTER_WEIGHTS[t]{tier=t;break;}
        rank-=CHARACTER_WEIGHTS[t];
    }
    let mut target=character_roll(&entropy[32..],counts[tier])?;
    for i in CHARACTER_ENDS[tier]..CHARACTER_ENDS[tier+1]{
        if character_taken(reg,i){continue;}
        if target==0{
            reg.issued[i/8]|=1u8<<(i%8);reg.pending-=1;
            return Ok(((i+1) as u16,tier as u8));
        }
        target-=1;
    }
    Err(error!(StoreError::InvalidItem))
}
#[cfg(test)]
mod character_registry_tests {
    use super::*;
    #[test] fn all_1200_unique_and_reservations_cannot_oversell(){
        let mut r=CharacterRegistry{issued:[0;150],pending:0};
        for _ in 0..1200{reserve_character(&mut r).unwrap();}
        assert!(reserve_character(&mut r).is_err());
        let mut seen=[false;1200];
        let mut counts=[0u16;5];
        for _ in 0..1200{
            let (id,tier)=issue_character(&mut r,&[0;64]).unwrap();
            assert!(!seen[id as usize-1]);seen[id as usize-1]=true;counts[tier as usize]+=1;
        }
        assert_eq!(counts,[500,350,200,100,50]);assert_eq!(r.pending,0);assert_eq!(character_remaining(&r),0);
        assert!(reserve_character(&mut r).is_err());assert!(issue_character(&mut r,&[0;64]).is_err());
    }
    #[test] fn exact_initial_weights_and_identity_ranges(){
        let mut counts=[0u16;5];
        for n in 0..100u16{
            let mut r=CharacterRegistry{issued:[0;150],pending:1};
            let mut bytes=[0u8;64];bytes[..2].copy_from_slice(&n.to_le_bytes());
            let (id,tier)=issue_character(&mut r,&bytes).unwrap();
            assert!((id as usize)>CHARACTER_ENDS[tier as usize]&&(id as usize)<=CHARACTER_ENDS[tier as usize+1]);
            counts[tier as usize]+=1;
        }
        assert_eq!(counts,[55,28,12,4,1]);
        assert_eq!(character_roll(&[255,255,42,0],100).unwrap(),42);
        assert!(character_roll(&[255,255],100).is_err());
    }
    #[test] fn combat_attributes_positive_and_unique(){
        let mut seen=std::collections::BTreeSet::new();
        for row in CHARACTER_STATS.iter(){assert!(row.iter().all(|n|*n>0));assert!(seen.insert(*row));}
    }
}
fn orao_address(seed:&[u8;32])->Pubkey{Pubkey::find_program_address(&[b"orao-vrf-randomness-request",seed],&ORAO_ID).0}
fn request_orao<'info>(payer:&AccountInfo<'info>,network:&AccountInfo<'info>,treasury:&AccountInfo<'info>,randomness:&AccountInfo<'info>,system:&AccountInfo<'info>,program:&AccountInfo<'info>,seed:[u8;32])->Result<()>{
    use anchor_lang::solana_program::{instruction::{Instruction,AccountMeta},program::invoke};
    require!(seed!=[0;32] && randomness.data_is_empty() && randomness.owner==&system_program::ID,StoreError::InvalidItem);
    require_keys_eq!(orao_address(&seed),randomness.key(),StoreError::InvalidItem);
    require_keys_eq!(Pubkey::find_program_address(&[b"orao-vrf-network-configuration"],&ORAO_ID).0,network.key(),StoreError::InvalidItem);
    require_keys_eq!(program.key(),ORAO_ID,StoreError::InvalidItem);
    let mut data=vec![38,151,209,6,195,102,28,217];data.extend_from_slice(&seed);
    let ix=Instruction{program_id:ORAO_ID,accounts:vec![AccountMeta::new(payer.key(),true),AccountMeta::new(network.key(),false),AccountMeta::new(treasury.key(),false),AccountMeta::new(randomness.key(),false),AccountMeta::new_readonly(system.key(),false)],data};
    invoke(&ix,&[payer.clone(),network.clone(),treasury.clone(),randomness.clone(),system.clone(),program.clone()])?;
    Ok(())
}
fn orao_rarity(data:&[u8],owner:Pubkey,seed:&[u8;32])->Result<u8>{
    require!(data.len()>=137 && data[..8]==[139,239,184,215,227,86,191,226] && data[8]==1,StoreError::InvalidItem);
    require!(data[9..41]==owner.to_bytes() && data[41..73]==seed[..],StoreError::InvalidItem);
    let roll=data[73..137].iter().copied().find(|v|*v<200).ok_or(StoreError::InvalidItem)?%100;
    Ok(match roll{0..=54=>0,55..=82=>1,83..=94=>2,95..=98=>3,_=>4})
}
#[cfg(test)]
mod orao_tests{
    use super::*;
    #[test]fn reject_pending_wrong_seed_wrong_client(){
        let owner=Pubkey::new_unique();let seed=[42;32];let mut d=vec![0u8;137];
        d[..8].copy_from_slice(&[139,239,184,215,227,86,191,226]);d[9..41].copy_from_slice(owner.as_ref());d[41..73].copy_from_slice(&seed);
        assert!(orao_rarity(&d,owner,&seed).is_err());d[8]=1;d[73]=99;
        assert_eq!(orao_rarity(&d,owner,&seed).unwrap(),4);
        assert!(orao_rarity(&d,owner,&[43;32]).is_err());assert!(orao_rarity(&d,Pubkey::new_unique(),&seed).is_err());
    }
}

const TECHNOLOGY_PRICE:u64=1_000_000_000;
const CLAN_CREATION_PRICE:u64=50_000_000_000;
const TECHNOLOGY_MAX_LEVEL:u16=10;
// Each verified successful research advances exactly one level.
// Zero discoveries means level 0 and no production bonus.
fn technology_level(discoveries:u16)->u8 {discoveries.min(TECHNOLOGY_MAX_LEVEL) as u8}
fn technology_chance(discoveries:u16)->u8 {
    if discoveries>=TECHNOLOGY_MAX_LEVEL {0} else {60-5*technology_level(discoveries)}
}
fn technology_price(discoveries:u16)->u64 {
    if discoveries>=TECHNOLOGY_MAX_LEVEL {return 0;}
    let mut price=TECHNOLOGY_PRICE;
    for _ in 0..technology_level(discoveries) {price=price*3/2;}
    price
}
fn technology_bonus_bps(discoveries:u16)->u64 {500*u64::from(technology_level(discoveries))}
fn technology_roll(data:&[u8],owner:Pubkey,seed:&[u8;32])->Result<u8>{
    require!(data.len()>=137 && data[..8]==[139,239,184,215,227,86,191,226] && data[8]==1,StoreError::InvalidItem);
    require!(data[9..41]==owner.to_bytes() && data[41..73]==seed[..],StoreError::InvalidItem);
    // Rejection sampling avoids modulo bias; extremely rare all-rejected draw uses
    // a domain-separated digest, then a second rejection pass.
    use anchor_lang::solana_program::hash::hashv;
    let mut bytes=[0u8;64];bytes.copy_from_slice(&data[73..137]);
    for round in 0u8..=15 {
        if let Some(v)=bytes.iter().copied().find(|v|*v<200){return Ok(v%100);}
        let h1=hashv(&[b"technology-roll-v1",&bytes,&[round,0]]).to_bytes();
        let h2=hashv(&[b"technology-roll-v1",&bytes,&[round,1]]).to_bytes();
        bytes[..32].copy_from_slice(&h1);bytes[32..].copy_from_slice(&h2);
    }
    Err(error!(StoreError::InvalidItem))
}
#[account]
pub struct TechnologyProgress {pub owner:Pubkey,pub discoveries:u16,pub attempts:u32,pub pending:bool,pub seed:[u8;32]}
impl TechnologyProgress {pub const SPACE:usize=8+32+2+4+1+32;}
#[derive(Accounts)]
pub struct InitializeTechnology<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Account<'info,Player>,
    #[account(init,payer=owner,space=TechnologyProgress::SPACE,seeds=[b"technology-v1",player.key().as_ref()],bump)] pub technology:Account<'info,TechnologyProgress>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct StartTechnology<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump,has_one=mint)] pub config:Account<'info,Config>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Account<'info,Player>,
    #[account(mut,has_one=owner,seeds=[b"technology-v1",player.key().as_ref()],bump)] pub technology:Account<'info,TechnologyProgress>,
    #[account(constraint=mint.decimals==6 @ StoreError::InvalidMint)] pub mint:Account<'info,Mint>,
    #[account(mut,seeds=[b"personal",player.key().as_ref()],bump,token::mint=mint,token::authority=config)] pub personal:Account<'info,TokenAccount>,
    #[account(mut,seeds=[b"reserve",config.key().as_ref()],bump,token::mint=mint,token::authority=config)] pub reserve:Account<'info,TokenAccount>,
    /// CHECK: validated by request_orao.
    #[account(mut)] pub network:UncheckedAccount<'info>,
    /// CHECK: validated by ORAO CPI.
    #[account(mut)] pub oracle_treasury:UncheckedAccount<'info>,
    /// CHECK: fresh canonical PDA validated by request_orao.
    #[account(mut)] pub randomness:UncheckedAccount<'info>,
    /// CHECK: pinned ORAO program validated by request_orao.
    #[account(address=ORAO_ID,executable)] pub orao_program:UncheckedAccount<'info>,
    pub token_program:Program<'info,Token>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct RevealTechnology<'info>{
    pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(mut,has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Account<'info,Player>,
    #[account(mut,has_one=owner,seeds=[b"technology-v1",player.key().as_ref()],bump)] pub technology:Account<'info,TechnologyProgress>,
    /// CHECK: owner, seed and fulfilled state verified in handler.
    pub randomness:UncheckedAccount<'info>,
    #[account(seeds=[b"laboratories",player.key().as_ref()],bump)] pub laboratories:Account<'info,MiningLaboratories>,
    #[account(seeds=[b"mining-bonuses",player.key().as_ref()],bump)] pub bonuses:Account<'info,MiningBonuses>,
    #[account(mut,seeds=[b"mining-cycle",player.key().as_ref()],bump)] pub cycle:Account<'info,MiningCycle>,
}
#[cfg(test)]
mod technology_progress_tests {
    use super::*;
    #[test] fn boundaries(){
        let expected=[1_000_000_000u64,1_500_000_000,2_250_000_000,3_375_000_000,5_062_500_000,7_593_750_000,11_390_625_000,17_085_937_500,25_628_906_250,38_443_359_375];
        for i in 0u16..10 {
            assert_eq!(technology_level(i),i as u8);
            assert_eq!(technology_chance(i),60-i as u8*5);
            assert_eq!(technology_price(i),expected[i as usize]);
            assert_eq!(technology_bonus_bps(i),u64::from(i)*500);
        }
        assert_eq!(technology_level(10),10);
        assert_eq!(technology_bonus_bps(10),5000);
        assert_eq!(technology_chance(10),0);
        assert_eq!(technology_price(10),0);
        assert_eq!(technology_bonus_bps(u16::MAX),5000);
    }
    #[test] fn verified_roll(){
        let owner=Pubkey::new_unique();let seed=[42;32];let mut d=vec![0u8;137];
        d[..8].copy_from_slice(&[139,239,184,215,227,86,191,226]);d[9..41].copy_from_slice(owner.as_ref());d[41..73].copy_from_slice(&seed);
        assert!(technology_roll(&d,owner,&seed).is_err());d[8]=1;d[73]=199;
        assert_eq!(technology_roll(&d,owner,&seed).unwrap(),99);
        assert!(technology_roll(&d,Pubkey::new_unique(),&seed).is_err());
    }
}

#[account]
pub struct MilitaryClan {pub leader:Pubkey,pub name:String,pub tag:String,pub members:u8}
impl MilitaryClan{pub const SPACE:usize=8+32+4+32+4+6+1;}
#[account]
pub struct MilitaryMembership {pub owner:Pubkey,pub clan:Pubkey,pub hacker:Pubkey,pub joined_at:i64}
#[account]
pub struct MilitaryInvite {pub clan:Pubkey,pub recipient:Pubkey,pub payer:Pubkey}
#[derive(Accounts)]
#[instruction(name:String,tag:String,nonce:[u8;8])]
pub struct CreateMilitaryClan<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump,has_one=mint)] pub config:Account<'info,Config>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Account<'info,Player>,
    #[account(init,payer=owner,space=MilitaryClan::SPACE,seeds=[b"military-clan-v1",player.key().as_ref(),&nonce],bump)] pub clan:Account<'info,MilitaryClan>,
    #[account(has_one=owner,constraint=hacker.kind==0 && hacker.equipped @ StoreError::InvalidEquipment)] pub hacker:Account<'info,InventoryItem>,
    #[account(init,payer=owner,space=112,seeds=[b"military-member-v1",player.key().as_ref()],bump)] pub membership:Account<'info,MilitaryMembership>,
    #[account(constraint=mint.decimals==6 @ StoreError::InvalidMint)] pub mint:Account<'info,Mint>,
    #[account(mut,seeds=[b"personal",player.key().as_ref()],bump,token::mint=mint,token::authority=config)] pub personal:Account<'info,TokenAccount>,
    #[account(mut,seeds=[b"reserve",config.key().as_ref()],bump,token::mint=mint,token::authority=config)] pub reserve:Account<'info,TokenAccount>,
    pub token_program:Program<'info,Token>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct InviteMilitaryMember<'info>{
    #[account(mut)] pub leader:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(has_one=leader)] pub clan:Account<'info,MilitaryClan>,
    /// CHECK: recipient's wallet must sign acceptance.
    pub recipient:UncheckedAccount<'info>,
    #[account(init,payer=leader,space=104,seeds=[b"military-invite-v1",clan.key().as_ref(),recipient.key().as_ref()],bump)] pub invite:Account<'info,MilitaryInvite>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct AcceptMilitaryInvite<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Account<'info,Player>,
    #[account(mut)] pub clan:Account<'info,MilitaryClan>,
    #[account(mut,close=leader,has_one=clan,constraint=invite.recipient==owner.key() @ StoreError::InvalidItem,seeds=[b"military-invite-v1",clan.key().as_ref(),owner.key().as_ref()],bump)] pub invite:Account<'info,MilitaryInvite>,
    /// CHECK: refund invitation rent to the clan leader who funded it.
    #[account(mut,address=invite.payer)] pub leader:UncheckedAccount<'info>,
    #[account(has_one=owner,constraint=hacker.kind==0 && hacker.equipped @ StoreError::InvalidEquipment)] pub hacker:Account<'info,InventoryItem>,
    #[account(init,payer=owner,space=112,seeds=[b"military-member-v1",player.key().as_ref()],bump)] pub membership:Account<'info,MilitaryMembership>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct LeaveMilitaryClan<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Account<'info,Player>,
    #[account(mut)] pub clan:Account<'info,MilitaryClan>,
    #[account(mut,close=owner,has_one=owner,has_one=clan,seeds=[b"military-member-v1",player.key().as_ref()],bump)] pub membership:Account<'info,MilitaryMembership>,
}

#[derive(Accounts)]
pub struct KickMilitaryMember<'info>{
    pub leader:Signer<'info>,
    #[account(mut,has_one=leader)] pub clan:Account<'info,MilitaryClan>,
    #[account(mut,close=recipient,has_one=clan,constraint=membership.owner==recipient.key() @ StoreError::InvalidItem)] pub membership:Account<'info,MilitaryMembership>,
    /// CHECK: receives rent of own closed membership.
    #[account(mut,address=membership.owner)] pub recipient:UncheckedAccount<'info>,
}
#[derive(Accounts)]
pub struct TransferMilitaryLeadership<'info>{
    pub leader:Signer<'info>,
    #[account(mut,has_one=leader)] pub clan:Account<'info,MilitaryClan>,
    #[account(has_one=clan)] pub membership:Account<'info,MilitaryMembership>,
}
#[derive(Accounts)]
pub struct DisbandMilitaryClan<'info>{
    #[account(mut)] pub leader:Signer<'info>,
    #[account(mut,has_one=leader)] pub clan:Account<'info,MilitaryClan>,
    #[account(mut,close=leader,has_one=clan,constraint=membership.owner==leader.key() @ StoreError::InvalidItem)] pub membership:Account<'info,MilitaryMembership>,
}
#[derive(Accounts)]
pub struct CancelMilitaryInvite<'info>{
    pub actor:Signer<'info>,
    #[account(mut,close=payer,has_one=payer,seeds=[b"military-invite-v1",invite.clan.as_ref(),invite.recipient.as_ref()],bump)] pub invite:Account<'info,MilitaryInvite>,
    /// CHECK: original invitation rent payer.
    #[account(mut,address=invite.payer)] pub payer:UncheckedAccount<'info>,
}
#[account]
pub struct CharacterExperience{pub hacker:Pubkey,pub mined_numerator:u128}
// Two XP per HC produced, with exact fractional HC retained.
// Level 1 starts at zero; level 2 costs 100 XP; level 100 caps at 100,000 XP.
const XP_HC_NUMERATOR:u128=500_000*3600;
const EXPERIENCE_MAX_LEVEL:u64=100;
fn experience_threshold(level:u64)->u64 {
    let n=level.clamp(1,EXPERIENCE_MAX_LEVEL)-1;
    100*n+90_100*n*n.saturating_sub(1)/(99*98)
}
fn experience_level(mined_numerator:u128)->u64 {
    let xp=mined_numerator/XP_HC_NUMERATOR;
    let mut level=1;
    while level<EXPERIENCE_MAX_LEVEL && xp>=u128::from(experience_threshold(level+1)){level+=1;}
    level
}
fn military_rank(level:u64)->u8{(level/20).min(5) as u8}
#[derive(Accounts)]
pub struct InitializeCharacterExperience<'info>{
    #[account(mut)] pub owner:Signer<'info>,
    #[account(has_one=owner)] pub hacker:Account<'info,InventoryItem>,
    #[account(init,payer=owner,space=56,seeds=[b"character-xp-v1",hacker.key().as_ref()],bump)] pub experience:Account<'info,CharacterExperience>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct CheckpointMiningExperience<'info>{
    pub owner:Signer<'info>,
    #[account(seeds=[b"config",OFFICIAL_CREATOR.as_ref()],bump)] pub config:Account<'info,Config>,
    #[account(mut,has_one=owner,has_one=config,seeds=[b"player",config.key().as_ref(),owner.key().as_ref()],bump)] pub player:Account<'info,Player>,
    #[account(seeds=[b"laboratories",player.key().as_ref()],bump)] pub laboratories:Account<'info,MiningLaboratories>,
    #[account(seeds=[b"mining-bonuses",player.key().as_ref()],bump)] pub bonuses:Account<'info,MiningBonuses>,
    #[account(mut,seeds=[b"mining-cycle",player.key().as_ref()],bump)] pub cycle:Account<'info,MiningCycle>,
}
#[cfg(test)]
mod military_experience_tests{
    use super::*;
    #[test]fn thresholds(){assert_eq!(military_rank(19),0);for i in 1..=5{assert_eq!(military_rank(i*20),i as u8);assert_eq!(military_rank(i*20-1),i as u8-1);}assert_eq!(military_rank(500),5);assert_eq!(experience_level(100*XP_HC_NUMERATOR-1),1);assert_eq!(experience_level(100*XP_HC_NUMERATOR),2);assert_eq!(experience_threshold(100),100_000);assert_eq!(experience_level(u128::MAX),100);for level in 2..=100{let threshold=u128::from(experience_threshold(level))*XP_HC_NUMERATOR;assert_eq!(experience_level(threshold-1),level-1);assert_eq!(experience_level(threshold),level);assert!(experience_threshold(level)>experience_threshold(level-1));}}
}

fn technology_bps_from_accounts(program:&Pubkey,player:&Pubkey,owner:&Pubkey,remaining:&[AccountInfo])->Result<u64>{
    let expected=Pubkey::find_program_address(&[b"technology-v1",player.as_ref()],program).0;
    if let Some(info)=remaining.iter().find(|a|a.key()==expected){
        if info.owner==&system_program::ID && info.data_is_empty(){return Ok(0);}
        require_keys_eq!(*info.owner,*program,StoreError::InvalidItem);
        let data=info.try_borrow_data()?;
        let progress=TechnologyProgress::try_deserialize(&mut &data[..])?;
        require_keys_eq!(progress.owner,*owner,StoreError::InvalidItem);
        return Ok(technology_bonus_bps(progress.discoveries));
    }
    // Older clients remain compatible but do not claim the new technology bonus.
    Ok(0)
}

fn credit_mining_experience(program:&Pubkey,p:&Account<Player>,labs:&MiningLaboratories,b:&MiningBonuses,cycle:&MiningCycle,now:i64,reward_start:i64,tech_bps:u64,remaining:&[AccountInfo])->Result<()> {
    // Only the canonical clan representative earns military XP. Absence of
    // membership or XP accounts never alters HC settlement.
    let player_key=p.key();
    let member_key=Pubkey::find_program_address(&[b"military-member-v1",player_key.as_ref()],program).0;
    let Some(member_info)=remaining.iter().find(|a|a.key()==member_key) else{return Ok(());};
    if member_info.owner==&system_program::ID&&member_info.data_is_empty(){return Ok(());}
    require_keys_eq!(*member_info.owner,*program,StoreError::InvalidEquipment);
    let member=MilitaryMembership::try_deserialize(&mut &member_info.try_borrow_data()?[..])?;
    require_keys_eq!(member.owner,p.owner,StoreError::InvalidEquipment);
    let window=now.saturating_sub(p.last_update).clamp(0,28800) as u64;
    let start=p.last_update.max(member.joined_at);
    let skipped=start.saturating_sub(p.last_update) as u64;
    if skipped>=window{return Ok(());}
    let xp_key=Pubkey::find_program_address(&[b"character-xp-v1",member.hacker.as_ref()],program).0;
    let Some(xp)=remaining.iter().find(|a|a.key()==xp_key) else{return Ok(());};
    require!(xp.is_writable,StoreError::InvalidEquipment);
    require_keys_eq!(*xp.owner,*program,StoreError::InvalidEquipment);
    for (slot,e) in p.equipment.iter().chain(labs.extra.iter()).enumerate(){
        if !e.active{continue;}
        let expected=Pubkey::find_program_address(&[b"assignment",player_key.as_ref(),&[slot as u8]],program).0;
        let Some(assignment)=remaining.iter().find(|a|a.key()==expected) else{continue;};
        require_keys_eq!(*assignment.owner,*program,StoreError::InvalidEquipment);
        let a=EquipmentAssignment::try_deserialize(&mut &assignment.try_borrow_data()?[..])?;
        if a.hacker!=member.hacker{continue;}
        let condition=cycle.slots[slot];
        let seconds=if condition.resting{0}else{window.min(u64::from(condition.energy)).min(u64::from(condition.wear)).saturating_sub(skipped)};
        if seconds==0{return Ok(());}
        let mut data=xp.try_borrow_mut_data()?;
        let mut progress=CharacterExperience::try_deserialize(&mut &data[..])?;
        require_keys_eq!(progress.hacker,member.hacker,StoreError::InvalidEquipment);
        let bonus=permanent_bonus_bps(p,labs,b).checked_add(tech_bps.min(5000)).ok_or(StoreError::Overflow)?;
        let vip_seconds=seconds.min(b.vip_until.saturating_sub(start).max(0) as u64);
        let reward_seconds=genesis_reward_seconds(reward_start,start,seconds);
        let produced=slot_mining_numerator(e,b,bonus,seconds,vip_seconds,reward_seconds)?;
        progress.mined_numerator=progress.mined_numerator.checked_add(u128::from(produced)).ok_or(StoreError::Overflow)?;
        progress.try_serialize(&mut &mut data[..])?;
        return Ok(());
    }
    Ok(())
}

fn slot_mining_numerator(e:&Equipment,b:&MiningBonuses,bonus:u64,seconds:u64,vip_seconds:u64,reward_seconds:u64)->Result<u64>{
    let base=*([5u64,8,12,20,30].get(e.laptop as usize).ok_or(StoreError::InvalidEquipment)?);
    let mult=*([100u64,105,110,120,130].get(e.hacker as usize).ok_or(StoreError::InvalidEquipment)?);
    let rate=base*mult*10_000;
    let regular=rate.checked_mul(10000+bonus).ok_or(StoreError::Overflow)?/10000;
    let vip=rate.checked_mul(10000+bonus+u64::from((b.vip_bps & 0x0fff).min(3000))).ok_or(StoreError::Overflow)?/10000;
    (rate/10).checked_mul(reward_seconds)
       .and_then(|n|regular.checked_mul(seconds-vip_seconds).and_then(|v|n.checked_add(v)))
       .and_then(|n|vip.checked_mul(vip_seconds).and_then(|v|n.checked_add(v))).ok_or_else(||error!(StoreError::Overflow))
}
