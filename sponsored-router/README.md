# USDI sponsored router — review candidate, NOT LIVE

Goal: BSC wallet pays BNB once for both network legs. No ETH balance or transaction from the user's wallet on Ethereum. The user may additionally need an exact-value ERC-2612 permit signature (if the deployed USDI supports it) or an exact approval. Do not promise one signature.

## Contracts and fee model

- BSC source collects an exact signed quote (first ITS fee + BNB sponsorship fee), transfers the exact amount of USDI, and sends USDI with authenticated metadata to the Ethereum router. BNB sponsorship fee goes to the configured treasury.
- Ethereum router receives only authenticated ITS callbacks from the bound BSC source for the official USDI token ID. It stores a unique order and immutable recipient. A configured relayer pays Ethereum transaction gas and forwards with the router's ETH reserve; the quoted cap is spent on ITS gas, with any necessary relayer-funded top-up. No user signature on Ethereum.
- BNB collected does not automatically become ETH. Treasury operations must exchange/rebalance BNB into ETH and maintain a funded relayer and reserve. Fee calculation must cover first-leg destination execution (including callback), second ITS fee, Ethereum forwarding transaction gas, exchange costs and buffer. Signed quotes must expire quickly, be unique, bind source wallet and recipient, and be issued only when reserve capacity is available. Price in BNB is not the sum of BNB and ETH amounts.
- Before forwarding, after two days, anyone may call recovery to return the escrow to the original EVM wallet. Once forwarded, Axelar delivery/recovery is separate; never resend or promise an automatic refund. Reserve and relay keys must be operated securely; the draft has no reserve withdrawal mechanism.

## Deployment gates

1. Confirm real Ethereum-to-Solana receipt and exact recipient account interpretation. Existing test 0x20e6b2a60047d53599c21fd6f382726d6b72ac601e10dc9483d318b6e3aac651 was still pending when this branch was created.
2. Verify current official ITS addresses, ABI (v2.1.1), token ID, chain names, mint, manager types, metadata support, trust settings, permit domain and token behavior on both chains.
3. Compile using Solidity 0.8.24+ with pinned dependencies/settings; perform unit, fork and testnet integration tests. This commit is not compiled or audited.
4. Test forged callback, wrong origin/token/recipient, invalid amount, reused nonce/command, invalid signature/deadline, exact approval, low reserve, high fees, replay, double forwarding, recovery timing, forwarding failure, and relayer outage.
5. Establish treasury/relayer addresses, quote signing and reserve accounting, funding, monitoring, rebalancing and operational approval. No private keys in repository or frontend.
6. Deploy Ethereum router with admin and relayer, BSC router with Ethereum address and quote signer/treasury, bind BSC source exactly once, verify deployed bytecode, fund reserve and worker. User must authorize any wallet-signed funding/deployment.
7. Implement quote API and durable relayer worker; verify canonical finalized receipt before submitting second leg, persist transaction hash and handle uncertain submissions without blind retries. Frontend verifies signed quote and contracts, presents total BNB payment, exact recipient and fees, checks balances and tracks both ITS messages.
8. Test minimal amount end to end on isolated deployment, including Solana credit. Enable frontend route only after all gates pass. Existing bridge and USDI token contracts remain unchanged.
