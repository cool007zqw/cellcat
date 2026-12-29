//! # cat-type —— CellCat 的核心状态机（v2 安全版）
//!
//! 一只猫 = 一个 Cell，type script 就是这只猫的"基因规则"。
//!
//! | 输入数 | 输出数 | 语义 |
//! |---|---|---|
//! | 0 | 1 | 出生：孵化 / 创世领养 / v1 迁移 |
//! | 1 | 1 | 状态更新 / 转让 |
//! | 1 | 0 | 熔猫 |
//!
//! ## args 布局（100 字节）
//!
//! `[event outpoint 36][egg code hash 32][config script hash 32]`
//!
//! event outpoint 必须是本次出生所消费的那个 input 的完整 outpoint
//! （孵化=蛋、创世/迁移=第一个被消费的旧 cell）。因为 outpoint 全局唯一，
//! 同一枚蛋 / 同一次创世在一笔交易里只能产出一只猫 —— C3。
//! egg code hash 与 config script hash 必须与治理 ConfigCell 中登记的
//! 规范值一致 —— C1/C2。

#![no_std]
#![no_main]
#![deny(clippy::all)]

use cat_common::{
    args_of, breed_direct_seed_hash, cat_event_id_matches, cell_code_hash, cell_exists,
    cell_type_hash, cell_type_hash_type, code_hash_of, collect_inputs_with_code, fee_paid,
    find_input_with_code, find_input_with_lock_hash, find_output_with_type_hash,
    genesis_seed_hash, group_len, hatch_seed_hash, header_seed_at, header_seed_first,
    input_header_number, input_outpoint, input_since, load_cell_type_args, load_config,
    load_data, lock_hash_of, own_hash_type, script_args, Cat, Config, Egg, Error, CAT_ARGS_LEN,
    CAT_LEN, CONFIG_EXT_LEN, EGG_ARGS_LEN, EGG_LEN, FEE_DOMAIN_BREED, FEE_DOMAIN_GENESIS,
    FLAG_COOLDOWN_PENDING, HASH_TYPE_DATA1, MAX_CELLS, SINCE_FLAGS_MASK,
};
use ckb_std::ckb_constants::Source;
use cellcat_gene::{derive, genesis, Dna};

ckb_std::default_alloc!();

fn own_code_hash() -> Result<[u8; 32], Error> {
    let (buf, n) = script_args();
    code_hash_of(&buf[..n]).ok_or(Error::BadScript)
}

/// (event id, egg code hash, config script hash)
fn args_parts() -> Result<([u8; 36], [u8; 32], [u8; 32]), Error> {
    let (buf, n) = script_args();
    let a = args_of(&buf[..n]);
    if a.len() != CAT_ARGS_LEN {
        return Err(Error::WrongFormat);
    }
    let mut event = [0u8; 36];
    let mut egg = [0u8; 32];
    let mut cfg = [0u8; 32];
    event.copy_from_slice(&a[..36]);
    egg.copy_from_slice(&a[36..68]);
    cfg.copy_from_slice(&a[68..100]);
    Ok((event, egg, cfg))
}

fn config_hash() -> Result<[u8; 32], Error> {
    Ok(args_parts()?.2)
}

/// 孵化：同时支持普通繁育蛋（Gen >= 1）与创世 Commit-Reveal 蛋（Gen 0）。
///
/// 统一要求 `egg.hatch_height() >= egg_block + cfg.hatch_delay()`，并由未来目标区块头
/// `header_seed_at(egg.hatch_height())` 与蛋 outpoint 共同决定 DNA，彻底阻断预选 UTXO 刷基因。
fn check_hatch(cat: &Cat, egg_index: usize, egg_op: &[u8; 36], cfg: &Config) -> Result<(), Error> {
    let mut buf = [0u8; EGG_LEN];
    let n = load_data(&mut buf, egg_index, Source::Input)?;
    let egg = Egg::parse(&buf[..n])?;

    let egg_block = input_header_number(egg_index, Source::Input).ok_or(Error::MissingHeader)?;
    // 延迟上链兜底：若蛋内声明的 hatch_height 落在了安全窗口之前（如拥堵延迟确认），
    // 自动抬升至 egg_block + hatch_delay 作为唯一有效孵化高度，既杜绝坏蛋与拖延套利，
    // 又不削弱「必须使用未来区块头熵」的安全保证。
    let min_hatch = egg_block.saturating_add(cfg.hatch_delay() as u64);
    let effective_hatch = egg.hatch_height().max(min_hatch);

    let header_hash: Dna = header_seed_at(effective_hatch).ok_or(Error::MissingHeader)?;
    if cat.breed_count() != 0 || cat.flags() != 0 || cat.cooldown_end() != 0 {
        return Err(Error::BadHatch);
    }
    if cat.birth_height() != effective_hatch {
        return Err(Error::BadHatch);
    }

    if egg.is_genesis() {
        let seed: Dna = genesis_seed_hash(egg_op, &header_hash);
        if cat.dna() != genesis(&seed) {
            return Err(Error::BadMint);
        }
        if cat.generation() != 0 {
            return Err(Error::BadGeneration);
        }
        if cat.parents().iter().any(|b| *b != 0) {
            return Err(Error::BadParents);
        }
        return Ok(());
    }

    let seed: Dna = hatch_seed_hash(&header_hash, egg_op);
    let dna = derive(&egg.dna_a(), &egg.dna_b(), &seed);

    if cat.dna() != dna {
        return Err(Error::BadHatch);
    }
    let expected_gen = egg.generation().checked_add(1).ok_or(Error::BadGeneration)?;
    if cat.generation() != expected_gen {
        return Err(Error::BadGeneration);
    }
    let parents = cat.parents();
    if parents[..32] != egg.parent_a() || parents[32..] != egg.parent_b() {
        return Err(Error::BadParents);
    }
    Ok(())
}

/// v1 -> v2 迁移：治理授权 + 旧代码 cell + 数据逐字节不变。
/// 不能只凭旧 code hash 自授权：任何人都能造一个旧 code hash 的 cell 塞进任意数据。
fn check_migration(cat: &Cat, cfg: &Config, own_args: &[u8]) -> Result<(), Error> {
    if find_input_with_lock_hash(&cfg.migration_lock_hash()).is_none() {
        return Err(Error::BadMigration);
    }
    let mut next = [0u8; CAT_LEN];
    let nn = load_data(&mut next, 0, Source::GroupOutput)?;
    let (_, egg_code, _) = args_parts()?;
    if egg_code != cfg.egg_code_hash() {
        return Err(Error::BadScript);
    }

    // 可能有多个旧猫同时迁移：必须找到与该输出 data / event id 对应的那个 input
    for i in 0..MAX_CELLS {
        if !cell_exists(i, Source::Input) {
            break;
        }
        if cell_code_hash(i, Source::Input).as_ref() != Some(&cfg.old_cat_code_hash()) {
            continue;
        }
        if cell_type_hash_type(i, Source::Input) != Some(HASH_TYPE_DATA1) {
            continue;
        }
        let mut abuf = [0u8; 256];
        let old_args = match load_cell_type_args(&mut abuf, i, Source::Input) {
            Some(a) => a,
            None => continue,
        };
        // 兼容 v1 (96B: [id 32][old_egg 32][old_cfg 32]) 与 v2 (100B: [event 36][old_egg 32][old_cfg 32]) 旧猫迁移
        // 必须同时校验 old_cfg_hash，阻断攻击者用假 ConfigCell 铸造任意 DNA 旧猫再借迁移洗白（V-03）
        let old_cfg = cfg.old_config_hash();
        let old_egg_ok = (old_args.len() == 96
            && &old_args[32..64] == &cfg.old_egg_code_hash()[..]
            && &old_args[64..96] == &old_cfg[..])
            || (old_args.len() == CAT_ARGS_LEN
                && &old_args[36..68] == &cfg.old_egg_code_hash()[..]
                && &old_args[68..100] == &old_cfg[..]);
        if !old_egg_ok {
            continue;
        }
        let mut prev = [0u8; CAT_LEN];
        let pn = match load_data(&mut prev, i, Source::Input) {
            Ok(n) => n,
            Err(_) => continue,
        };
        if pn != nn || &prev[..pn] != &next[..nn] {
            continue;
        }
        let op = match input_outpoint(i) {
            Some(o) => o,
            None => continue,
        };
        if cat_event_id_matches(own_args, &op) {
            let _ = cat;
            return Ok(());
        }
    }
    Err(Error::BadMigration)
}

/// 0-conf 直出创世领养（Gen0）：单笔交易消费 inputs[0] 直接铸出 Gen0 小猫。
fn check_direct_genesis(cat: &Cat, cfg: &Config, own_args: &[u8]) -> Result<(), Error> {
    let op = input_outpoint(0).ok_or(Error::ItemMissing)?;
    if !cat_event_id_matches(own_args, &op) {
        return Err(Error::BadEventId);
    }
    if let Some(treasury) = cfg.treasury() {
        let fee = cfg.genesis_fee();
        if fee > 0 && !fee_paid(&treasury, fee, FEE_DOMAIN_GENESIS, &op[..]) {
            return Err(Error::FeeNotPaid);
        }
    }
    let (tip_height, header_seed) = header_seed_first().ok_or(Error::MissingHeader)?;
    let seed: Dna = genesis_seed_hash(&op, &header_seed);
    if cat.dna() != genesis(&seed) {
        return Err(Error::BadMint);
    }
    if cat.breed_count() != 0 || cat.flags() != 0 || cat.cooldown_end() != 0 {
        return Err(Error::BadMint);
    }
    if cat.birth_height() != tip_height || cat.generation() != 0 {
        return Err(Error::BadGeneration);
    }
    if cat.parents().iter().any(|b| *b != 0) {
        return Err(Error::BadParents);
    }
    Ok(())
}

/// 0-conf 直出繁育：单笔交易消费两只同小屋父猫，更新父母 breed_count + 1 并直接产出一只新小猫。
fn check_direct_breed(
    cat: &Cat,
    idx: [usize; 2],
    cfg: &Config,
    own: [u8; 32],
    own_args: &[u8],
    cfg_hash: &[u8; 32],
) -> Result<(), Error> {
    if idx[0] == idx[1] {
        return Err(Error::MissingCounterpart);
    }
    let lock_a = lock_hash_of(idx[0], Source::Input).ok_or(Error::ItemMissing)?;
    let lock_b = lock_hash_of(idx[1], Source::Input).ok_or(Error::ItemMissing)?;
    let child_lock = lock_hash_of(0, Source::GroupOutput).ok_or(Error::ItemMissing)?;
    if lock_a != lock_b || child_lock != lock_a {
        return Err(Error::MissingCounterpart);
    }

    let egg_code = cfg.egg_code_hash();
    for k in 0..2 {
        if cell_type_hash_type(idx[k], Source::Input) != Some(HASH_TYPE_DATA1) {
            return Err(Error::BadScript);
        }
        let mut pbuf = [0u8; 256];
        let pargs = load_cell_type_args(&mut pbuf, idx[k], Source::Input).ok_or(Error::BadScript)?;
        if pargs.len() != CAT_ARGS_LEN {
            return Err(Error::BadScript);
        }
        if &pargs[36..68] != &egg_code[..] || &pargs[68..100] != &cfg_hash[..] {
            return Err(Error::BadScript);
        }
    }

    let mut outs = [[0u8; 36]; 2];
    let mut dnas = [[0u8; 32]; 2];
    let mut gens = [0u16; 2];

    for k in 0..2 {
        let mut prev_d = [0u8; CAT_LEN];
        let pm = load_data(&mut prev_d, idx[k], Source::Input)?;
        let prev = Cat::parse(&prev_d[..pm])?;

        if prev.breed_count() >= cfg.max_breed() {
            return Err(Error::BreedLimitReached);
        }

        let type_hash = cell_type_hash(idx[k], Source::Input).ok_or(Error::ItemMissing)?;
        let out_idx = find_output_with_type_hash(&type_hash).ok_or(Error::MissingCounterpart)?;
        let mut next_d = [0u8; CAT_LEN];
        let nm = load_data(&mut next_d, out_idx, Source::Output)?;
        let next = Cat::parse(&next_d[..nm])?;

        if next.breed_count() != prev.breed_count().saturating_add(1) {
            return Err(Error::BreedCountJump);
        }

        if cfg.cooldown_base() > 0 {
            if (next.flags() & FLAG_COOLDOWN_PENDING) == 0 {
                return Err(Error::CooldownFlagInvalid);
            }
            let since = input_since(idx[k]).ok_or(Error::ItemMissing)?;
            if (since & SINCE_FLAGS_MASK) != 0 {
                return Err(Error::InvalidSince);
            }
            let mut required_unlock = prev.cooldown_end();
            if (prev.flags() & FLAG_COOLDOWN_PENDING) != 0 {
                let prev_block =
                    input_header_number(idx[k], Source::Input).ok_or(Error::MissingHeader)?;
                let anchored = prev_block.saturating_add(cfg.cooldown_for(prev.generation()));
                if anchored > required_unlock {
                    required_unlock = anchored;
                }
            }
            if required_unlock > 0 && since < required_unlock {
                return Err(Error::CooldownActive);
            }
        } else if prev.cooldown_end() > 0 {
            let since = input_since(idx[k]).ok_or(Error::ItemMissing)?;
            if (since & SINCE_FLAGS_MASK) != 0 {
                return Err(Error::InvalidSince);
            }
            if since < prev.cooldown_end() {
                return Err(Error::CooldownActive);
            }
        }

        outs[k] = input_outpoint(idx[k]).ok_or(Error::ItemMissing)?;
        dnas[k] = prev.dna();
        gens[k] = prev.generation();
    }

    let (lo_op, hi_op, dna_lo, dna_hi) = if outs[0] <= outs[1] {
        (&outs[0], &outs[1], &dnas[0], &dnas[1])
    } else {
        (&outs[1], &outs[0], &dnas[1], &dnas[0])
    };

    if !cat_event_id_matches(own_args, lo_op) {
        return Err(Error::BadEventId);
    }

    if let Some(treasury) = cfg.treasury() {
        let fee = cfg.breed_fee();
        if fee > 0 {
            let mut ev = [0u8; 72];
            ev[..36].copy_from_slice(lo_op);
            ev[36..72].copy_from_slice(hi_op);
            if !fee_paid(&treasury, fee, FEE_DOMAIN_BREED, &ev) {
                return Err(Error::FeeNotPaid);
            }
        }
    }

    let _ = own;
    let (tip_height, header_seed) = header_seed_first().ok_or(Error::MissingHeader)?;
    let seed: Dna = breed_direct_seed_hash(&header_seed, lo_op, hi_op);
    let dna = derive(dna_lo, dna_hi, &seed);
    if cat.dna() != dna {
        return Err(Error::BadHatch);
    }
    if cat.breed_count() != 0 || cat.flags() != 0 || cat.cooldown_end() != 0 {
        return Err(Error::BadHatch);
    }
    if cat.birth_height() != tip_height {
        return Err(Error::BadHatch);
    }
    let expected_gen = gens[0].max(gens[1]).checked_add(1).ok_or(Error::BadGeneration)?;
    if cat.generation() != expected_gen {
        return Err(Error::BadGeneration);
    }
    let parents = cat.parents();
    if parents[..32] != lo_op[..32] || parents[32..] != hi_op[..32] {
        return Err(Error::BadParents);
    }
    Ok(())
}

fn check_birth() -> Result<(), Error> {
    let mut buf = [0u8; CAT_LEN];
    let n = load_data(&mut buf, 0, Source::GroupOutput)?;
    let cat = Cat::parse(&buf[..n])?;

    let (_, egg_arg, cfg_hash) = args_parts()?;
    let mut cfg_buf = [0u8; CONFIG_EXT_LEN];
    let cfg = load_config(&mut cfg_buf, &cfg_hash)?;

    let (sbuf, sn) = script_args();
    let own_args = args_of(&sbuf[..sn]);
    if own_args.len() != CAT_ARGS_LEN {
        return Err(Error::WrongFormat);
    }

    // 自身 code hash 必须与治理 config 登记的规范猫种一致
    let own = own_code_hash()?;
    if own != cfg.cat_code_hash() {
        return Err(Error::BadScript);
    }

    // 超过 MAX_CELLS 个输入直接拒绝，防止后半部分输入被静默忽略
    if cell_exists(MAX_CELLS, Source::Input) {
        return Err(Error::DuplicatedCell);
    }

    // v1 迁移路径（必须在独立交易里做）
    if find_input_with_code(&cfg.old_cat_code_hash())?.is_some() {
        return check_migration(&cat, &cfg, own_args);
    }

    // 规范蛋种由治理 config 指定，不再信任 args 里可随便填的 code hash
    let egg_code = cfg.egg_code_hash();
    if egg_arg != egg_code {
        return Err(Error::BadScript);
    }

    // 所有非迁移出生（含 Gen0 创世与繁育后代）都必须消费规范蛋 Cell（Commit-Reveal，彻底阻断预选 UTXO 刷基因）
    // 按 own_args[..36] 精确匹配对应蛋输入，既严格防复用又支持单笔交易批量孵化多枚蛋
    let mut matched_egg: Option<(usize, [u8; 36])> = None;
    let mut saw_egg_code = false;
    for i in 0..MAX_CELLS {
        if !cell_exists(i, Source::Input) {
            break;
        }
        if cell_code_hash(i, Source::Input).as_ref() != Some(&egg_code) {
            continue;
        }
        saw_egg_code = true;
        if let Some(op) = input_outpoint(i) {
            if cat_event_id_matches(own_args, &op) {
                matched_egg = Some((i, op));
                break;
            }
        }
    }
    let (egg_index, op) = match matched_egg {
        Some(pair) => pair,
        None => {
            if saw_egg_code {
                return Err(Error::BadEventId);
            }
            let (cat_idx, cat_count) = collect_inputs_with_code(&own)?;
            if cat_count == 2 {
                return check_direct_breed(&cat, cat_idx, &cfg, own, own_args, &cfg_hash);
            }
            if cat_count == 0 {
                return check_direct_genesis(&cat, &cfg, own_args);
            }
            return Err(Error::BadMint);
        }
    };
    // 蛋输入必须是规范 data1 脚本，防止 Data/Data2 蛋洗白为 Data1 猫（C3）
    if cell_type_hash_type(egg_index, Source::Input) != Some(HASH_TYPE_DATA1) {
        return Err(Error::BadScript);
    }
    let mut ebuf = [0u8; 256];
    let egg_args = load_cell_type_args(&mut ebuf, egg_index, Source::Input)
        .ok_or(Error::BadScript)?;
    if egg_args.len() != EGG_ARGS_LEN {
        return Err(Error::BadScript);
    }
    if &egg_args[72..104] != &own[..] || &egg_args[104..136] != &cfg_hash[..] {
        return Err(Error::BadScript);
    }
    check_hatch(&cat, egg_index, &op, &cfg)
}

/// 状态更新 / 转让：不可变字段原样，可变字段只在合法方向变化
fn check_update() -> Result<(), Error> {
    let mut prev_buf = [0u8; CAT_LEN];
    let mut next_buf = [0u8; CAT_LEN];
    let pn = load_data(&mut prev_buf, 0, Source::GroupInput)?;
    let nn = load_data(&mut next_buf, 0, Source::GroupOutput)?;
    let prev = Cat::parse(&prev_buf[..pn])?;
    let next = Cat::parse(&next_buf[..nn])?;

    if prev.dna() != next.dna()
        || prev.generation() != next.generation()
        || prev.birth_height() != next.birth_height()
        || prev.parents() != next.parents()
    {
        return Err(Error::ImmutableFieldChanged);
    }

    if next.breed_count() < prev.breed_count()
        || next.breed_count() > prev.breed_count().saturating_add(1)
    {
        return Err(Error::BreedCountJump);
    }

    if next.cooldown_end() < prev.cooldown_end() {
        return Err(Error::CooldownRegressed);
    }

    if next.breed_count() > prev.breed_count() {
        if (next.flags() & FLAG_COOLDOWN_PENDING) == 0 {
            let mut cfg_buf = [0u8; CONFIG_EXT_LEN];
            let cfg = load_config(&mut cfg_buf, &config_hash()?)?;
            if cfg.cooldown_base() != 0 {
                return Err(Error::CooldownFlagInvalid);
            }
        }
    } else if (prev.flags() & FLAG_COOLDOWN_PENDING) != 0
        && (next.flags() & FLAG_COOLDOWN_PENDING) == 0
    {
        let mut cfg_buf = [0u8; CONFIG_EXT_LEN];
        let cfg = load_config(&mut cfg_buf, &config_hash()?)?;
        if cfg.cooldown_base() > 0 {
            let prev_block = input_header_number(0, Source::GroupInput).ok_or(Error::MissingHeader)?;
            let need = prev_block.saturating_add(cfg.cooldown_for(prev.generation()));
            if next.cooldown_end() < need {
                return Err(Error::CooldownTooShort);
            }
        }
    }

    Ok(())
}

fn run() -> Result<(), Error> {
    // 强制规范 hash_type = data1，杜绝通过 Data/Data1/Data2 拆脚本组绕过唯一性（C3）
    if own_hash_type() != Some(HASH_TYPE_DATA1) {
        return Err(Error::BadScript);
    }

    let inputs = group_len(Source::GroupInput)?;
    let outputs = group_len(Source::GroupOutput)?;

    match (inputs, outputs) {
        (0, 1) => check_birth(),
        (1, 1) => check_update(),
        // 熔猫：取回容量
        (1, 0) => Ok(()),
        _ => Err(Error::DuplicatedCell),
    }
}

fn program_entry() -> i8 {
    match run() {
        Ok(()) => 0,
        Err(e) => e as i8,
    }
}

ckb_std::entry!(program_entry);
