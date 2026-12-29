//! # egg-type —— 繁育与猫蛋（v2 安全版）
//!
//! ## args 布局（136 字节）
//!
//! `[父 outpoint 36][母 outpoint 36][cat code hash 32][config script hash 32]`
//!
//! 前 72 字节是这对父母的事件 id（字典序排列）。outpoint 全局唯一，
//! 因此一次繁育在一笔交易里只能产出一枚蛋 —— C3。
//! 猫种 code hash 与 config script hash 必须来自治理 ConfigCell —— C1/C2。

#![no_std]
#![no_main]
#![deny(clippy::all)]

use cat_common::{
    args_of, cell_code_hash, cell_exists, cell_type_hash, cell_type_hash_type, code_hash_of,
    collect_inputs_with_code, egg_event_id_matches, fee_paid, find_input_with_lock_hash,
    find_output_with_type_hash, genesis_egg_event_id_matches, group_len, input_header_number,
    input_outpoint, input_since, load_cell_type_args, load_config, load_data, lock_hash_of,
    own_hash_type, script_args, Cat, Config, Egg, Error, CONFIG_EXT_LEN, EGG_ARGS_LEN, EGG_LEN,
    FEE_DOMAIN_BREED, FEE_DOMAIN_GENESIS, FLAG_COOLDOWN_PENDING, HASH_TYPE_DATA1, MAX_CELLS,
    SINCE_FLAGS_MASK,
};
use ckb_std::ckb_constants::Source;

ckb_std::default_alloc!();

const FLAG_COOLDOWN_PENDING_U8: u8 = FLAG_COOLDOWN_PENDING;

fn own_code_hash() -> Result<[u8; 32], Error> {
    let (buf, n) = script_args();
    code_hash_of(&buf[..n]).ok_or(Error::BadScript)
}

/// (event id 72, cat code hash, config script hash)
fn args_parts() -> Result<([u8; 72], [u8; 32], [u8; 32]), Error> {
    let (buf, n) = script_args();
    let a = args_of(&buf[..n]);
    if a.len() != EGG_ARGS_LEN {
        return Err(Error::WrongFormat);
    }
    let mut event = [0u8; 72];
    let mut cat = [0u8; 32];
    let mut cfg = [0u8; 32];
    event.copy_from_slice(&a[..72]);
    cat.copy_from_slice(&a[72..104]);
    cfg.copy_from_slice(&a[104..136]);
    Ok((event, cat, cfg))
}

/// v1 -> v2 蛋迁移：治理授权 + 旧蛋 cell + 数据不变，event id 由蛋内父母 outpoint 重建
fn check_migration(egg: &Egg, cfg: &Config, own_args: &[u8]) -> Result<(), Error> {
    if find_input_with_lock_hash(&cfg.migration_lock_hash()).is_none() {
        return Err(Error::BadMigration);
    }
    let mut next = [0u8; EGG_LEN];
    let nn = load_data(&mut next, 0, Source::GroupOutput)?;

    // 多枚旧蛋一起迁移时，逐 input 找到 data / event id 都匹配的那一枚
    for i in 0..MAX_CELLS {
        if !cell_exists(i, Source::Input) {
            break;
        }
        if cell_code_hash(i, Source::Input).as_ref() != Some(&cfg.old_egg_code_hash()) {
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
        // 兼容 v1 (96B: [id 32][old_cat 32][old_cfg 32]) 与 v2 (136B: [event 72][old_cat 32][old_cfg 32]) 旧蛋迁移
        // 必须同时校验 old_cfg_hash，阻断攻击者用假 ConfigCell 造旧蛋借迁移洗白（V-03）
        let old_cfg = cfg.old_config_hash();
        let old_cat_ok = (old_args.len() == 96
            && &old_args[32..64] == &cfg.old_cat_code_hash()[..]
            && &old_args[64..96] == &old_cfg[..])
            || (old_args.len() == EGG_ARGS_LEN
                && &old_args[72..104] == &cfg.old_cat_code_hash()[..]
                && &old_args[104..136] == &old_cfg[..]);
        if !old_cat_ok {
            continue;
        }
        let mut prev = [0u8; EGG_LEN];
        let pn = match load_data(&mut prev, i, Source::Input) {
            Ok(n) => n,
            Err(_) => continue,
        };
        if pn != nn || &prev[..pn] != &next[..nn] {
            continue;
        }
        if egg.is_genesis() {
            let op = match input_outpoint(i) {
                Some(o) => o,
                None => continue,
            };
            if genesis_egg_event_id_matches(own_args, &op) {
                return Ok(());
            }
            continue;
        }
        let mut a = [0u8; 36];
        let mut b = [0u8; 36];
        a.copy_from_slice(&prev[73..109]);
        b.copy_from_slice(&prev[109..145]);
        if egg_event_id_matches(own_args, &a, &b) {
            return Ok(());
        }
    }
    Err(Error::BadMigration)
}

/// 创世猫蛋（Commit-Reveal 领养 Gen0）：
/// 1. 要求无父猫输入，EggData 双亲 DNA/outpoint/代数全 0，hatch_height >= hatch_delay；
/// 2. event id 必须绑定 inputs[0] 完整 outpoint + 36 字节零填充，确保单笔交易只能造 1 枚创世蛋；
/// 3. 在 Commit 阶段即强制缴纳 genesis_fee（域分离 FEE_DOMAIN_GENESIS），彻底消除零成本试错刷基因。
fn check_create_genesis_egg(egg: &Egg, cfg: &Config, own_args: &[u8]) -> Result<(), Error> {
    if !egg.is_genesis() {
        return Err(Error::BadMint);
    }
    if egg.hatch_height() < cfg.hatch_delay() as u64 {
        return Err(Error::BadHatch);
    }
    let op = input_outpoint(0).ok_or(Error::ItemMissing)?;
    if !genesis_egg_event_id_matches(own_args, &op) {
        return Err(Error::BadEventId);
    }
    if let Some(treasury) = cfg.treasury() {
        let fee = cfg.genesis_fee();
        if fee > 0 && !fee_paid(&treasury, fee, FEE_DOMAIN_GENESIS, &op[..]) {
            return Err(Error::FeeNotPaid);
        }
    }
    Ok(())
}

fn check_create() -> Result<(), Error> {
    let mut buf = [0u8; EGG_LEN];
    let n = load_data(&mut buf, 0, Source::GroupOutput)?;
    let egg = Egg::parse(&buf[..n])?;

    let (event, cat_arg, cfg_hash) = args_parts()?;
    let mut cfg_buf = [0u8; CONFIG_EXT_LEN];
    let cfg = load_config(&mut cfg_buf, &cfg_hash)?;

    let (sbuf, sn) = script_args();
    let own_args = args_of(&sbuf[..sn]);
    if own_args.len() != EGG_ARGS_LEN {
        return Err(Error::WrongFormat);
    }

    // 规范猫种来自 config；自己的 code hash 也必须是规范蛋种（迁移路径同样校验）
    let cat_code = cfg.cat_code_hash();
    let own = own_code_hash()?;
    if own != cfg.egg_code_hash() || cat_arg != cat_code {
        return Err(Error::BadScript);
    }

    // 超过 MAX_CELLS 个输入直接拒绝，防止在下标 >= 64 处夹带猫/旧蛋绕过计数
    if cell_exists(MAX_CELLS, Source::Input) {
        return Err(Error::DuplicatedCell);
    }

    // v1 蛋迁移（独立交易）
    if cat_common::find_input_with_code(&cfg.old_egg_code_hash())?.is_some() {
        return check_migration(&egg, &cfg, own_args);
    }

    let (idx, count) = collect_inputs_with_code(&cat_code)?;
    if count == 0 {
        return check_create_genesis_egg(&egg, &cfg, own_args);
    }
    if count != 2 || idx[0] == idx[1] {
        return Err(Error::MissingCounterpart);
    }

    // 仅允许同小屋（相同 lock hash）的两只父猫繁育并产出同归属猫蛋（已移除跨小屋结亲）
    let lock_a = lock_hash_of(idx[0], Source::Input).ok_or(Error::ItemMissing)?;
    let lock_b = lock_hash_of(idx[1], Source::Input).ok_or(Error::ItemMissing)?;
    let egg_lock = lock_hash_of(0, Source::GroupOutput).ok_or(Error::ItemMissing)?;
    if lock_a != lock_b || egg_lock != lock_a {
        return Err(Error::MissingCounterpart);
    }

    // 每只父猫的完整 type script 都要合规（含 hash_type == data1），防止克隆猫/假猫混入繁育
    for k in 0..2 {
        if cell_type_hash_type(idx[k], Source::Input) != Some(HASH_TYPE_DATA1) {
            return Err(Error::BadScript);
        }
        let mut pbuf = [0u8; 256];
        let pargs = load_cell_type_args(&mut pbuf, idx[k], Source::Input).ok_or(Error::BadScript)?;
        if pargs.len() != 100 {
            return Err(Error::BadScript);
        }
        if &pargs[36..68] != &own[..] || &pargs[68..100] != &cfg_hash[..] {
            return Err(Error::BadScript);
        }
    }

    if let Some(treasury) = cfg.treasury() {
        let fee = cfg.breed_fee();
        if fee > 0 && !fee_paid(&treasury, fee, FEE_DOMAIN_BREED, &event[..]) {
            return Err(Error::FeeNotPaid);
        }
    }

    if egg.hatch_height() < cfg.hatch_delay() as u64 {
        return Err(Error::BadHatch);
    }

    let mut outs = [[0u8; 36]; 2];
    let mut dnas = [[0u8; 32]; 2];
    let mut gens = [0u16; 2];

    for k in 0..2 {
        let mut prev_d = [0u8; cat_common::CAT_LEN];
        let pm = load_data(&mut prev_d, idx[k], Source::Input)?;
        let prev = Cat::parse(&prev_d[..pm])?;

        if prev.breed_count() >= cfg.max_breed() {
            return Err(Error::BreedLimitReached);
        }

        let type_hash = cell_type_hash(idx[k], Source::Input).ok_or(Error::ItemMissing)?;
        let out_idx = find_output_with_type_hash(&type_hash).ok_or(Error::MissingCounterpart)?;
        let mut next_d = [0u8; cat_common::CAT_LEN];
        let nm = load_data(&mut next_d, out_idx, Source::Output)?;
        let next = Cat::parse(&next_d[..nm])?;

        if next.breed_count() != prev.breed_count().saturating_add(1) {
            return Err(Error::BreedCountJump);
        }
        if (next.flags() & FLAG_COOLDOWN_PENDING_U8) == 0 {
            return Err(Error::CooldownFlagInvalid);
        }

        let since = input_since(idx[k]).ok_or(Error::ItemMissing)?;
        if (since & SINCE_FLAGS_MASK) != 0 {
            return Err(Error::InvalidSince);
        }
        let mut required_unlock = prev.cooldown_end();
        if (prev.flags() & FLAG_COOLDOWN_PENDING_U8) != 0 {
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

        outs[k] = input_outpoint(idx[k]).ok_or(Error::ItemMissing)?;
        dnas[k] = prev.dna();
        gens[k] = prev.generation();
    }

    let (a_out, b_out) = (egg.parent_a_out(), egg.parent_b_out());
    let (dna_a, dna_b) = (egg.dna_a(), egg.dna_b());
    if a_out == outs[0] && b_out == outs[1] {
        if dna_a != dnas[0] || dna_b != dnas[1] {
            return Err(Error::BadEggData);
        }
    } else if a_out == outs[1] && b_out == outs[0] {
        if dna_a != dnas[1] || dna_b != dnas[0] {
            return Err(Error::BadEggData);
        }
    } else {
        return Err(Error::MissingCounterpart);
    }

    // 事件 id = 这对父母的 outpoint（顺序无关）；同一次繁育只能生一枚蛋
    if !egg_event_id_matches(own_args, &outs[0], &outs[1]) {
        return Err(Error::BadEventId);
    }
    let _ = event;

    let expected_gen = gens[0].max(gens[1]);
    if egg.generation() != expected_gen {
        return Err(Error::BadGeneration);
    }

    Ok(())
}

fn run() -> Result<(), Error> {
    // 强制规范 hash_type = data1，杜绝通过 Data/Data1/Data2 拆脚本组一次繁育多生蛋（C3）
    if own_hash_type() != Some(HASH_TYPE_DATA1) {
        return Err(Error::BadScript);
    }

    let inputs = group_len(Source::GroupInput)?;
    let outputs = group_len(Source::GroupOutput)?;

    match (inputs, outputs) {
        (0, 1) => check_create(),
        (1, 0) => Ok(()),
        (1, 1) => Err(Error::EggImmutable),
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
