# Switchboard layout hardening — Devnet candidate

Reference: https://docs.rs/switchboard-on-demand/0.13.0/src/switchboard_on_demand/on_demand/accounts/randomness.rs.html

The official parser accepts allocations at least as large as its known 408-byte layout and reads the known prefix. We mirror this policy, preserving program owner, discriminator, queue, authority, original seed, slot hash, oracle identity, reveal slot and single settlement checks. Appended bytes are ignored. This is not a guarantee that a future incompatible field layout or changed discriminator can be interpreted safely.

Tests cover 408/409/480/512/1024/4096 bytes, malformed short input, wrong discriminator and wrong queue. Existing commitment/recovery tests remain.

Deployment gate: this branch is a candidate only. Do not merge or replace the current pinned upgrade ZIP until build and Rust tests pass, artifact checksum is repinned, and Devnet buy/reveal tests have passed for both box types and currencies. The current code remains Devnet-only. Mainnet requires separate official program/queue and mint verification, end-to-end tests, independent security review, monitoring, an emergency purchase-only pause with recovery available, and a safe settlement policy for incompatible or unavailable oracles. No rerolls or unverified randomness.
