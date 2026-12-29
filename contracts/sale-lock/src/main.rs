//! # sale-lock —— 链上挂单（v2 安全版）
//!
//! ## args（40 字节）
//!
//! `[owner_lock_hash 32][price u64 LE 8]`
//!
//! ## 解锁条件（满足其一）
//!
//! 1. **成交**：每个被消费的挂单 input，都必须有一个 output 满足：
//!    lock hash == owner、capacity >= price、**data 等于该挂单 outpoint 的 9 字节摘要**、
//!    且不带 type script。一笔交易买 N 只挂单就要付 N 份钱 —— C4/H1。
//! 2. **撤单 / 改价**：交易里有 input 的 lock hash == owner（卖家签名）。

#![no_std]
#![no_main]
#![deny(clippy::all)]

use cat_common::{
    args_of, cell_has_type, cell_type_hash, code_hash_of, fee_nonce, hash_type_of, lock_hash_of,
    FEE_DOMAIN_SALE, HASH_TYPE_DATA1, MAX_CELLS,
};
use ckb_std::ckb_constants::{CellField, InputField, Source};
use ckb_std::error::SysError;
use ckb_std::syscalls::{
    load_cell_by_field, load_cell_data, load_input_by_field, load_script, load_script_hash,
};

ckb_std::default_alloc!();

/// args = owner_lock_hash(32) + price(8)
const ARGS_LEN: usize = 40;
/// 撤单路径保护无 type 挂单容量时允许扣除的最大单笔矿工费（1 CKB），防止以“找零/矿工费”名义抽干卖家普通输入
const MAX_CANCEL_FEE: u64 = 100_000_000;

#[repr(i8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    IndexOutOfBound = 1,
    ItemMissing = 2,
    LengthNotEnough = 3,
    Encoding = 4,
    WrongFormat = 5,
    NotPaid = 10,
    PaymentNotBound = 11,
    /// 同组挂单超过 MAX_CELLS，后半部分无法逐一核验付款，整笔拒绝
    TooManyListings = 12,
    /// 卖家撤单/改价时，挂单资产必须原样归还至卖家 lock 或同卖家的 sale-lock（防止跨协议签名夹带盗单）
    CancelOutputMissing = 13,
}

fn cell_exists(index: usize, source: Source) -> bool {
    let mut probe = [0u8; 1];
    !matches!(load_cell_data(&mut probe, 0, index, source), Err(SysError::IndexOutOfBound))
}

fn capacity_of(index: usize, source: Source) -> u64 {
    let mut buf = [0u8; 8];
    match load_cell_by_field(&mut buf, 0, index, source, CellField::Capacity) {
        Ok(8) => u64::from_le_bytes(buf),
        _ => 0,
    }
}

/// 某个 output 是否为这笔挂单的专属付款：lock=卖家、金额够、
/// data=挂单 outpoint 的 9 字节摘要、无 type。
/// 9 字节让 70 CKB 的付款 Cell 合法（61 lock + 9 data），维持低价挂单可用的下限。
fn has_payment(owner: &[u8; 32], price: u64, listing: &[u8; 36]) -> bool {
    let want = fee_nonce(FEE_DOMAIN_SALE, listing);
    for i in 0..MAX_CELLS {
        if !cell_exists(i, Source::Output) {
            return false;
        }
        if lock_hash_of(i, Source::Output).as_ref() != Some(owner) {
            continue;
        }
        if capacity_of(i, Source::Output) < price || cell_has_type(i, Source::Output) {
            continue;
        }
        let mut data = [0u8; 9];
        match load_cell_data(&mut data, 0, i, Source::Output) {
            Ok(n) if n == 9 && &data[..] == &want[..] => return true,
            _ => continue,
        }
    }
    false
}

/// 卖家自己签了这笔交易（有 input 用卖家 lock）
fn owner_signed(owner: &[u8; 32]) -> bool {
    for i in 0..MAX_CELLS {
        if !cell_exists(i, Source::Input) {
            break;
        }
        if lock_hash_of(i, Source::Input).as_ref() == Some(owner) {
            return true;
        }
    }
    false
}

/// 某个输入 Cell 的 lock 是否仅属于卖家本人或其当前这一组 sale-lock：
/// - 直接等于 `owner`（卖家授权/付矿工费输入）；或
/// - 严格等于当前正在执行的这组 `own_lock_hash`（禁止单笔撤单交易混合多个不同价格的 sale-lock 组，
///   彻底杜绝跨 ScriptGroup 输出复用与无 type 容量跨组双算 — F-02）。
fn input_owned_by_seller_or_self_group(
    index: usize,
    owner: &[u8; 32],
    own_lock_hash: &[u8; 32],
) -> bool {
    matches!(
        lock_hash_of(index, Source::Input).as_ref(),
        Some(h) if h == owner || h == own_lock_hash
    )
}

/// 某个输出 Cell 的 lock 是否仍归卖家本人控制，且若仍留在 sale-lock 中不得暗中降价：
/// - 直接等于 `owner`（撤单取回）；或
/// - 同一个 `sale-lock`（hash_type == data1）、`args[..32] == owner` 且 `out_price >= min_price`。
fn output_locked_to_owner(
    out_idx: usize,
    owner: &[u8; 32],
    sale_code: &[u8; 32],
    min_price: u64,
) -> bool {
    if lock_hash_of(out_idx, Source::Output).as_ref() == Some(owner) {
        return true;
    }
    let mut lbuf = [0u8; 256];
    let n = match load_cell_by_field(&mut lbuf, 0, out_idx, Source::Output, CellField::Lock) {
        Ok(n) => n,
        Err(_) => return false,
    };
    if code_hash_of(&lbuf[..n]).as_ref() != Some(sale_code) {
        return false;
    }
    if hash_type_of(&lbuf[..n]) != Some(HASH_TYPE_DATA1) {
        return false;
    }
    let a = args_of(&lbuf[..n]);
    if a.len() != ARGS_LEN || &a[..32] != &owner[..] {
        return false;
    }
    let out_price = u64::from_le_bytes([a[32], a[33], a[34], a[35], a[36], a[37], a[38], a[39]]);
    out_price >= min_price
}

/// 卖家撤单/改价安全护栏（HIGH-1 / F-01 / F-02 链上纵深防线）：
/// 1. 严禁多方共签及跨不同价格 sale-lock 脚本组混单：所有输入必须仅归 `owner` 或本组 `own_lock_hash`；
/// 2. 每笔带 type script 的挂单资产都必须在 outputs 中保持同 type hash、归属卖家（且若为 sale-lock 不得降价）且容量不缩水；
/// 3. 无 type script 的挂单 Cell 必须按「本组无 type 挂单 + 卖家全部无 type 普通输入」合并核算回流容量，
///    严禁利用卖家普通输入的找零来掩盖无 type 挂单被盗（允许最多扣除 MAX_CANCEL_FEE 矿工费）。
fn cancel_preserves_owner(
    owner: &[u8; 32],
    own_lock_hash: &[u8; 32],
    sale_code: &[u8; 32],
    price: u64,
) -> Result<(), Error> {
    // 1) 隔离多方共签与跨价格 sale-lock 混单：所有输入仅允许 owner lock 或当前这一组 sale-lock
    let mut in_idx = 0;
    let mut owner_untyped_in_cap: u64 = 0;
    while in_idx < MAX_CELLS {
        if !cell_exists(in_idx, Source::Input) {
            break;
        }
        if !input_owned_by_seller_or_self_group(in_idx, owner, own_lock_hash) {
            return Err(Error::CancelOutputMissing);
        }
        if lock_hash_of(in_idx, Source::Input).as_ref() == Some(owner)
            && !cell_has_type(in_idx, Source::Input)
        {
            owner_untyped_in_cap =
                owner_untyped_in_cap.saturating_add(capacity_of(in_idx, Source::Input));
        }
        in_idx += 1;
    }
    if cell_exists(MAX_CELLS, Source::Input) {
        return Err(Error::TooManyListings);
    }

    // 2) 逐一核验本组挂单输出：资产与容量均不得流失（按输出下标去重，防止同 type_hash 多输入复用同一输出）
    let mut i = 0;
    let mut untyped_in_cap: u64 = 0;
    let mut used_out = [false; MAX_CELLS];
    while i < MAX_CELLS {
        if !cell_exists(i, Source::GroupInput) {
            break;
        }
        let in_cap = capacity_of(i, Source::GroupInput);
        if let Some(th) = cell_type_hash(i, Source::GroupInput) {
            let mut matched = None;
            for o in 0..MAX_CELLS {
                if !cell_exists(o, Source::Output) {
                    break;
                }
                if used_out[o] {
                    continue;
                }
                if cell_type_hash(o, Source::Output).as_ref() == Some(&th)
                    && output_locked_to_owner(o, owner, sale_code, price)
                    && capacity_of(o, Source::Output) >= in_cap
                {
                    used_out[o] = true;
                    matched = Some(o);
                    break;
                }
            }
            if matched.is_none() {
                return Err(Error::CancelOutputMissing);
            }
        } else {
            untyped_in_cap = untyped_in_cap.saturating_add(in_cap);
        }
        i += 1;
    }
    if cell_exists(MAX_CELLS, Source::GroupInput) {
        return Err(Error::TooManyListings);
    }

    // 3) 保护无 type script 的挂单 Cell：必须同时覆盖本组无 type 挂单与卖家普通无 type 输入（仅扣合理矿工费）
    if untyped_in_cap > 0 {
        let mut untyped_out_cap: u64 = 0;
        for o in 0..MAX_CELLS {
            if !cell_exists(o, Source::Output) {
                break;
            }
            if lock_hash_of(o, Source::Output).as_ref() == Some(owner)
                && !cell_has_type(o, Source::Output)
            {
                untyped_out_cap = untyped_out_cap.saturating_add(capacity_of(o, Source::Output));
            }
        }
        let required_untyped_in = untyped_in_cap.saturating_add(owner_untyped_in_cap);
        if untyped_out_cap.saturating_add(MAX_CANCEL_FEE) < required_untyped_in {
            return Err(Error::CancelOutputMissing);
        }
    }
    Ok(())
}

fn run() -> Result<(), Error> {
    let mut buf = [0u8; 256];
    let n = load_script(&mut buf, 0).map_err(|_| Error::Encoding)?;
    if n < 53 {
        return Err(Error::WrongFormat);
    }
    if hash_type_of(&buf[..n]) != Some(HASH_TYPE_DATA1) {
        return Err(Error::WrongFormat);
    }
    let sale_code = code_hash_of(&buf[..n]).ok_or(Error::WrongFormat)?;
    let args = args_of(&buf[..n]);
    if args.len() != ARGS_LEN {
        return Err(Error::WrongFormat);
    }

    let mut own_lock_hash = [0u8; 32];
    if load_script_hash(&mut own_lock_hash, 0) != Ok(32) {
        return Err(Error::Encoding);
    }

    let mut owner = [0u8; 32];
    owner.copy_from_slice(&args[..32]);
    let price = u64::from_le_bytes(args[32..40].try_into().unwrap());

    if owner_signed(&owner) {
        return cancel_preserves_owner(&owner, &own_lock_hash, &sale_code, price);
    }

    // 本 group 里每一笔挂单都要单独收到一份付款，且禁止负净值挂单（price < input_capacity，防零本金原子闪购熔猫）
    let mut i = 0;
    while i < MAX_CELLS {
        if !cell_exists(i, Source::GroupInput) {
            break;
        }
        let in_cap = capacity_of(i, Source::GroupInput);
        if price < in_cap {
            return Err(Error::NotPaid);
        }
        let mut op = [0u8; 36];
        match load_input_by_field(&mut op, 0, i, Source::GroupInput, InputField::OutPoint) {
            Ok(36) => {
                if !has_payment(&owner, price, &op) {
                    return Err(Error::PaymentNotBound);
                }
            }
            _ => return Err(Error::ItemMissing),
        }
        i += 1;
    }
    // 循环因 i == MAX_CELLS 退出时，第 65 个及以后的 GroupInput 尚未被核验。
    // 必须显式探测并拒绝，否则同卖家同价挂单 ≥65 笔时后面的单可被免费带走。
    if cell_exists(MAX_CELLS, Source::GroupInput) {
        return Err(Error::TooManyListings);
    }
    Ok(())
}

fn program_entry() -> i8 {
    match run() {
        Ok(()) => 0,
        Err(e) => e as i8,
    }
}

ckb_std::entry!(program_entry);
