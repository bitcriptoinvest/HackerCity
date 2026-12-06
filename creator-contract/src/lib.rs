use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};
// Independent Creator Rewards Devnet deployment public key.
declare_id!("5wvkFxniw8SGspRDzfgU2V691YkqYav6NbZYX6eDuRNJ");
pub const OFFICIAL_CREATOR: Pubkey = anchor_lang::solana_program::pubkey!("434WAtCaHtNTnkuRuGf7shyyM3khH4ytDW3HXPL2JGkt");

#[program]
pub mod creator_rewards {
    use super::*;
    // Independent Creator Rewards vault. Never use mining, personal or exchange reserves.
    // Curve validation runs off-chain in the authenticated server. On this SBF SDK,
    // Pubkey::is_on_curve can panic; the oracle must still sign every reward.
    pub fn initialize_creator_rewards(ctx: Context<InitializeCreatorRewards>, oracle: Pubkey, max_rewards: u64, daily_rewards: u64) -> Result<()> {
        require!(oracle != Pubkey::default() && oracle != OFFICIAL_CREATOR, StoreError::InvalidDestinations);
        validate_creator_limits(max_rewards, daily_rewards)?;
        require!(ctx.accounts.mint.decimals == 6 && ctx.accounts.mint.mint_authority.is_none() && ctx.accounts.mint.freeze_authority.is_none(), StoreError::InvalidMint);
        let state = &mut ctx.accounts.rewards;
        state.mint = ctx.accounts.mint.key();
        state.oracle = oracle;
        state.paused = true;
        state.max_rewards = max_rewards;
        state.daily_rewards = daily_rewards;
        state.paid = 0;
        state.day = 0;
        state.day_paid = 0;
        Ok(())
    }
    // Owner may pause at any time. Changing the signing authority or limits requires a paused reserve.
    pub fn set_creator_rewards_paused(ctx: Context<ManageCreatorRewards>, paused: bool) -> Result<()> {
        ctx.accounts.rewards.paused = paused;
        Ok(())
    }
    pub fn configure_creator_rewards(ctx: Context<ManageCreatorRewards>, oracle: Pubkey, max_rewards: u64, daily_rewards: u64) -> Result<()> {
        let r = &mut ctx.accounts.rewards;
        require!(r.paused, StoreError::Paused);
        require!(oracle != Pubkey::default() && oracle != OFFICIAL_CREATOR, StoreError::InvalidDestinations);
        validate_creator_limits(max_rewards, daily_rewards)?;
        require!(max_rewards >= r.paid, StoreError::InvalidItem);
        r.oracle = oracle;
        r.max_rewards = max_rewards;
        r.daily_rewards = daily_rewards;
        Ok(())
    }
    // One-time cleanup of the authorized Devnet owner integration test.
    // Preserve every original payment receipt; never reset subsequent campaign payments.
    pub fn reset_creator_devnet_test(ctx: Context<ResetCreatorDevnetTest>) -> Result<()> {
        let r = &mut ctx.accounts.rewards;
        require!(r.paid == 1 && r.max_rewards == 40 && r.daily_rewards == 10 && r.day_paid == 1, StoreError::InvalidItem);
        require!(ctx.accounts.vault.amount == 40 * CREATOR_REWARD_UNITS, StoreError::InsufficientReserve);
        require!(ctx.accounts.test_receipt.wallet == OFFICIAL_CREATOR && ctx.accounts.test_receipt.amount == CREATOR_REWARD_UNITS, StoreError::InvalidItem);
        r.paid = 0;
        r.day = 0;
        r.day_paid = 0;
        ctx.accounts.reset_marker.wallet = OFFICIAL_CREATOR;
        Ok(())
    }
    pub fn fund_creator_rewards(ctx: Context<FundCreatorRewards>, amount: u64) -> Result<()> {
        require!(amount > 0, StoreError::InvalidItem);
        token::transfer_checked(CpiContext::new(ctx.accounts.token_program.to_account_info(), TransferChecked {
            from: ctx.accounts.source.to_account_info(), mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.vault.to_account_info(), authority: ctx.accounts.funder.to_account_info(),
        }), amount, 6)
    }
    // Reclaim unused funds only while the creator reserve is paused, to an administrator-owned account.
    pub fn withdraw_creator_rewards(ctx: Context<WithdrawCreatorRewards>, amount: u64) -> Result<()> {
        require!(ctx.accounts.rewards.paused, StoreError::Paused);
        require!(amount > 0 && ctx.accounts.vault.amount >= amount, StoreError::InsufficientReserve);
        let admin_key = OFFICIAL_CREATOR;
        let bump = [ctx.bumps.rewards];
        let seeds: &[&[u8]] = &[b"creator-rewards", admin_key.as_ref(), &bump];
        token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
            from: ctx.accounts.vault.to_account_info(), mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.destination.to_account_info(), authority: ctx.accounts.rewards.to_account_info(),
        }, &[seeds]), amount, 6)
    }
    // Only the restricted oracle can attest eligibility. All three receipt PDAs are initialized atomically.
    // The oracle must hash canonical YouTube IDs; the chain cannot independently read YouTube.
    pub fn pay_creator_reward(ctx: Context<PayCreatorReward>, video_hash: [u8;32], channel_hash: [u8;32], evidence_hash: [u8;32]) -> Result<()> {
        require!(!ctx.accounts.rewards.paused, StoreError::Paused);
        require!(video_hash != [0;32] && channel_hash != [0;32] && evidence_hash != [0;32], StoreError::InvalidItem);
        require!(ctx.accounts.vault.amount >= CREATOR_REWARD_UNITS, StoreError::InsufficientReserve);
        let now = Clock::get()?.unix_timestamp;
        require!(now >= 0, StoreError::InvalidItem);
        let day = (now / 86_400) as u64;
        let (paid, day_paid) = creator_next_counts(&ctx.accounts.rewards, day)?;
        let admin_key = OFFICIAL_CREATOR;
        let bump = [ctx.bumps.rewards];
        let seeds: &[&[u8]] = &[b"creator-rewards", admin_key.as_ref(), &bump];
        token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), TransferChecked {
            from: ctx.accounts.vault.to_account_info(), mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.destination.to_account_info(), authority: ctx.accounts.rewards.to_account_info(),
        }, &[seeds]), CREATOR_REWARD_UNITS, 6)?;
        let r = &mut ctx.accounts.rewards;
        r.paid = paid;
        r.day = day;
        r.day_paid = day_paid;
        let wallet = ctx.accounts.recipient.key();
        let receipt = &mut ctx.accounts.wallet_receipt;
        receipt.wallet = wallet;
        receipt.video_hash = video_hash;
        receipt.channel_hash = channel_hash;
        receipt.evidence_hash = evidence_hash;
        receipt.timestamp = now;
        receipt.amount = CREATOR_REWARD_UNITS;
        ctx.accounts.video_receipt.wallet = wallet;
        ctx.accounts.channel_receipt.wallet = wallet;
        emit!(CreatorRewardPaid { wallet, video_hash, channel_hash, amount: CREATOR_REWARD_UNITS });
        Ok(())
    }


}

#[error_code]
pub enum StoreError { Paused, InvalidItem, InvalidDestinations, Overflow, InvalidMint, InsufficientReserve }
// New independent PDAs preserve the existing deployed account layouts and error numbering.
pub const CREATOR_REWARD_UNITS: u64 = 25_000 * 1_000_000;
fn validate_creator_limits(max_rewards: u64, daily_rewards: u64) -> Result<()> {
    require!(max_rewards > 0 && daily_rewards > 0 && daily_rewards <= max_rewards && max_rewards <= u64::MAX / CREATOR_REWARD_UNITS, StoreError::InvalidItem);
    Ok(())
}
fn creator_next_counts(r: &CreatorRewards, day: u64) -> Result<(u64,u64)> {
    require!(day >= r.day, StoreError::InvalidItem);
    let next = r.paid.checked_add(1).ok_or(StoreError::Overflow)?;
    let next_day = (if day == r.day { r.day_paid } else { 0 }).checked_add(1).ok_or(StoreError::Overflow)?;
    require!(next <= r.max_rewards && next_day <= r.daily_rewards, StoreError::InsufficientReserve);
    Ok((next,next_day))
}
#[account]
pub struct CreatorRewards {
    pub mint: Pubkey,
    pub oracle: Pubkey,
    pub paused: bool,
    pub max_rewards: u64,
    pub daily_rewards: u64,
    pub paid: u64,
    pub day: u64,
    pub day_paid: u64,
}
impl CreatorRewards { pub const SPACE: usize = 8+32*2+1+8*5; }
#[account]
pub struct CreatorRewardReceipt {
    pub wallet: Pubkey,
    pub video_hash: [u8;32],
    pub channel_hash: [u8;32],
    pub evidence_hash: [u8;32],
    pub timestamp: i64,
    pub amount: u64,
}
impl CreatorRewardReceipt { pub const SPACE: usize = 8+32*4+8*2; }
#[account]
pub struct CreatorRewardUnique { pub wallet: Pubkey }
#[event]
pub struct CreatorRewardPaid { pub wallet: Pubkey, pub video_hash: [u8;32], pub channel_hash: [u8;32], pub amount: u64 }

#[derive(Accounts)]
pub struct InitializeCreatorRewards<'info> {
    #[account(mut, address=OFFICIAL_CREATOR)] pub admin: Signer<'info>,
    pub mint: Account<'info, Mint>,
    #[account(init, payer=admin, space=CreatorRewards::SPACE, seeds=[b"creator-rewards", OFFICIAL_CREATOR.as_ref()], bump)] pub rewards: Account<'info, CreatorRewards>,
    #[account(init, payer=admin, seeds=[b"creator-vault", rewards.key().as_ref()], bump, token::mint=mint, token::authority=rewards)] pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}
#[derive(Accounts)]
pub struct ManageCreatorRewards<'info> {
    #[account(address=OFFICIAL_CREATOR)] pub admin: Signer<'info>,
    #[account(mut, seeds=[b"creator-rewards", OFFICIAL_CREATOR.as_ref()], bump)] pub rewards: Account<'info, CreatorRewards>,
}
#[derive(Accounts)]
pub struct ResetCreatorDevnetTest<'info> {
    #[account(mut, address=OFFICIAL_CREATOR)] pub admin: Signer<'info>,
    #[account(mut, seeds=[b"creator-rewards", OFFICIAL_CREATOR.as_ref()], bump)] pub rewards: Account<'info, CreatorRewards>,
    #[account(seeds=[b"creator-vault", rewards.key().as_ref()], bump, constraint=vault.mint == rewards.mint, constraint=vault.owner == rewards.key())] pub vault: Account<'info, TokenAccount>,
    #[account(seeds=[b"creator-paid-wallet", rewards.key().as_ref(), OFFICIAL_CREATOR.as_ref()], bump)] pub test_receipt: Account<'info, CreatorRewardReceipt>,
    #[account(init, payer=admin, space=8+32, seeds=[b"creator-devnet-test-reset", rewards.key().as_ref()], bump)] pub reset_marker: Account<'info, CreatorRewardUnique>,
    pub system_program: Program<'info, System>,
}
#[derive(Accounts)]
pub struct FundCreatorRewards<'info> {
    pub funder: Signer<'info>,
    #[account(seeds=[b"creator-rewards", OFFICIAL_CREATOR.as_ref()], bump, has_one=mint)] pub rewards: Account<'info, CreatorRewards>,
    #[account(constraint=mint.decimals == 6 @ StoreError::InvalidMint)] pub mint: Account<'info, Mint>,
    #[account(mut, token::mint=mint, token::authority=funder)] pub source: Account<'info, TokenAccount>,
    #[account(mut, seeds=[b"creator-vault", rewards.key().as_ref()], bump, token::mint=mint, token::authority=rewards)] pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}
#[derive(Accounts)]
pub struct WithdrawCreatorRewards<'info> {
    #[account(address=OFFICIAL_CREATOR)] pub admin: Signer<'info>,
    #[account(seeds=[b"creator-rewards", OFFICIAL_CREATOR.as_ref()], bump, has_one=mint)] pub rewards: Account<'info, CreatorRewards>,
    #[account(constraint=mint.decimals == 6 @ StoreError::InvalidMint)] pub mint: Account<'info, Mint>,
    #[account(mut, seeds=[b"creator-vault", rewards.key().as_ref()], bump, token::mint=mint, token::authority=rewards)] pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint=mint, token::authority=admin)] pub destination: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}
#[derive(Accounts)]
#[instruction(video_hash: [u8;32], channel_hash: [u8;32])]
pub struct PayCreatorReward<'info> {
    #[account(mut)] pub oracle: Signer<'info>,
    #[account(mut, seeds=[b"creator-rewards", OFFICIAL_CREATOR.as_ref()], bump, has_one=mint, has_one=oracle)] pub rewards: Account<'info, CreatorRewards>,
    #[account(constraint=mint.decimals == 6 @ StoreError::InvalidMint)] pub mint: Account<'info, Mint>,
    #[account(mut, seeds=[b"creator-vault", rewards.key().as_ref()], bump, token::mint=mint, token::authority=rewards)] pub vault: Account<'info, TokenAccount>,
    /// CHECK: recipient's public wallet is selected by the authorized oracle and bound to the destination token account.
    // The oracle verifies the recipient wallet off-chain; SPL enforces the destination owner.
    pub recipient: UncheckedAccount<'info>,
    #[account(mut, token::mint=mint, token::authority=recipient)] pub destination: Account<'info, TokenAccount>,
    #[account(init, payer=oracle, space=CreatorRewardReceipt::SPACE, seeds=[b"creator-paid-wallet", rewards.key().as_ref(), recipient.key().as_ref()], bump)] pub wallet_receipt: Account<'info, CreatorRewardReceipt>,
    #[account(init, payer=oracle, space=8+32, seeds=[b"creator-paid-video", rewards.key().as_ref(), video_hash.as_ref()], bump)] pub video_receipt: Account<'info, CreatorRewardUnique>,
    #[account(init, payer=oracle, space=8+32, seeds=[b"creator-paid-channel", rewards.key().as_ref(), channel_hash.as_ref()], bump)] pub channel_receipt: Account<'info, CreatorRewardUnique>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}
#[cfg(test)]
mod creator_rewards_tests {
    use super::*;
    #[test]
    fn fixed_amount_and_caps() {
        assert_eq!(CREATOR_REWARD_UNITS, 25_000_000_000);
        assert!(validate_creator_limits(10,2).is_ok());
        assert!(validate_creator_limits(0,1).is_err());
        assert!(validate_creator_limits(10,11).is_err());
        let mut r=CreatorRewards {mint:Pubkey::default(),oracle:Pubkey::default(),paused:false,max_rewards:10,daily_rewards:2,paid:3,day:100,day_paid:1};
        assert_eq!(creator_next_counts(&r,100).unwrap(),(4,2));
        r.day_paid=2;
        assert!(creator_next_counts(&r,100).is_err());
        assert_eq!(creator_next_counts(&r,101).unwrap(),(4,1));
        assert!(creator_next_counts(&r,99).is_err());
        r.paid=10;
        assert!(creator_next_counts(&r,101).is_err());
    }
}
