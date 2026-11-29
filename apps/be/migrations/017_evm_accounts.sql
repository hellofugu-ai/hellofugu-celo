-- Celo: users sign in with an EVM wallet (SIWE, EIP-4361). The account column now holds a lowercase 0x address
-- (or `demo:<random>` for try-out users, which no wallet can be).
alter table users rename column near_account_id to wallet_address;
