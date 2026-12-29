//! # config-type —— 经济参数 Cell（v2 安全版）
//!
//! args（64 字节）：`[type_id 32][governance_lock_hash 32]`
//!
//! | 情形 | 允许 |
//! |---|---|
//! | 创建（0 进 1 出） | 仅治理 lock（堵住 C2：任何人复制 type script 造同 hash 的 ConfigCell） |
//! | 修改（1 进 1 出） | 仅治理 lock |
//! | 销毁 | ✘ |
//!
//! ConfigData 必须是 256 字节 v2 布局，含规范 cat/egg code hash 与迁移授权 lock。

#![no_std]
#![no_main]
#![deny(clippy::all)]

use ckb_std::ckb_constants::{CellField, Source};
use ckb_std::error::SysError;
use ckb_std::syscalls::{load_cell_by_field, load_cell_data, load_input, load_script};

ckb_std::default_alloc!();

const ARGS_LEN: usize = 64;
const CONFIG_LEN: usize = 256;
const CONFIG_VERSION: u8 = 2;

#[repr(i8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    IndexOutOfBound = 1,
    ItemMissing = 2,
    LengthNotEnough = 3,
    Encoding = 4,
    WrongFormat = 5,
    NotGovernance = 10,
    BadParams = 11,
    DuplicatedCell = 12,
    BadTypeId = 13,
}

fn script_args() -> ([u8; 256], usize) {
    let mut buf = [0u8; 256];
    match load_script(&mut buf, 0) {
        Ok(n) => (buf, n),
        Err(_) => (buf, 0),
    }
}

fn args_of(script: &[u8]) -> &[u8] {
    if script.len() < 53 {
        return &[];
    }
    let off = u32::from_le_bytes([script[12], script[13], script[14], script[15]]) as usize;
    if off + 4 > script.len() {
        return &[];
    }
    let len = u32::from_le_bytes([script[off], script[off + 1], script[off + 2], script[off + 3]]) as usize;
    if off + 4 + len > script.len() {
        return &[];
    }
    &script[off + 4..off + 4 + len]
}

fn lock_hash_of(index: usize, source: Source) -> Option<[u8; 32]> {
    let mut buf = [0u8; 32];
    match load_cell_by_field(&mut buf, 0, index, source, CellField::LockHash) {
        Ok(32) => Some(buf),
        _ => None,
    }
}

fn cell_exists(index: usize, source: Source) -> bool {
    let mut probe = [0u8; 1];
    !matches!(load_cell_data(&mut probe, 0, index, source), Err(SysError::IndexOutOfBound))
}

fn governance_signed(gov: &[u8; 32]) -> bool {
    for i in 0..64 {
        if !cell_exists(i, Source::Input) {
            break;
        }
        if lock_hash_of(i, Source::Input).as_ref() == Some(gov) {
            return true;
        }
    }
    false
}

/// 创建时校验 CKB 标准 Type ID（与 CKB `script/src/type_id.rs` 完全一致）：
/// args[..32] == blake2b_personalized(ckb-default-hash)(inputs[0] 的完整 CellInput 44 字节 || 本 Cell 的全局 output 下标 u64 LE)。
/// 没有这一步，任何人都能复制官方 type script 创建同 type hash 的假 ConfigCell（C2）。
fn check_type_id(type_id: &[u8; 32], group_output_index: usize) -> Result<(), Error> {
    let mut first = [0u8; 44];
    let n = match load_input(&mut first, 0, 0, Source::Input) {
        Ok(n) => n,
        Err(_) => return Err(Error::BadTypeId),
    };
    if n != 44 {
        return Err(Error::BadTypeId);
    }
    let idx = (group_output_index as u64).to_le_bytes();
    let mut h = cat_common::Blake2bBuilder::new(32).personal(b"ckb-default-hash").build();
    h.update(&first);
    h.update(&idx);
    let mut out = [0u8; 32];
    h.finalize(&mut out);
    if &out != type_id {
        return Err(Error::BadTypeId);
    }
    Ok(())
}

/// 参数必须是"能被合约接受"的形状
fn validate(data: &[u8]) -> Result<(), Error> {
    if data.len() != CONFIG_LEN || data[0] != CONFIG_VERSION {
        return Err(Error::WrongFormat);
    }
    let max_breed = u16::from_le_bytes([data[1], data[2]]);
    let base = u32::from_le_bytes([data[3], data[4], data[5], data[6]]);
    let step = u32::from_le_bytes([data[7], data[8], data[9], data[10]]);
    let hatch = u32::from_le_bytes([data[19], data[20], data[21], data[22]]);

    if max_breed == 0 || max_breed > 64 {
        return Err(Error::BadParams);
    }
    if base > 100_000 {
        return Err(Error::BadParams);
    }
    if step == 0 || step > 64 {
        return Err(Error::BadParams);
    }
    if hatch > 100_000 {
        return Err(Error::BadParams);
    }

    // 协议身份锚不能为空，否则可以指向任意脚本（C1 / V-03）
    for off in [64usize, 96, 128, 160, 192, 224] {
        if data[off..off + 32].iter().all(|b| *b == 0) {
            return Err(Error::BadParams);
        }
    }
    // 规范代码哈希不得与旧迁移白名单哈希相同，否则普通含猫/蛋交易会被误判进入 check_migration 导致全网孵化瘫痪
    if data[64..96] == data[128..160] || data[96..128] == data[160..192] {
        return Err(Error::BadParams);
    }
    Ok(())
}

fn run() -> Result<(), Error> {
    let (buf, n) = script_args();
    if cat_common::hash_type_of(&buf[..n]) != Some(cat_common::HASH_TYPE_DATA1) {
        return Err(Error::WrongFormat);
    }
    let args = args_of(&buf[..n]);
    if args.len() != ARGS_LEN {
        return Err(Error::WrongFormat);
    }
    let mut gov = [0u8; 32];
    gov.copy_from_slice(&args[32..64]);

    let mut inputs = 0;
    while inputs < 64 && cell_exists(inputs, Source::GroupInput) {
        inputs += 1;
    }
    let mut outputs = 0;
    while outputs < 64 && cell_exists(outputs, Source::GroupOutput) {
        outputs += 1;
    }
    if inputs >= 64 || outputs >= 64 {
        return Err(Error::DuplicatedCell);
    }

    match (inputs, outputs) {
        (0, 1) => {
            // 创建：必须治理签名 + CKB 标准 Type ID 唯一
            let mut d = [0u8; CONFIG_LEN];
            let m = load_cell_data(&mut d, 0, 0, Source::GroupOutput)
                .map_err(|_| Error::LengthNotEnough)?;
            validate(&d[..m])?;
            if !governance_signed(&gov) {
                return Err(Error::NotGovernance);
            }
            let mut tid = [0u8; 32];
            tid.copy_from_slice(&args[..32]);
            // 找到本 ConfigCell 在整个 outputs 里的下标（GroupOutput 下标不等于全局下标）
            let mut cfg_hash = [0u8; 32];
            if load_cell_by_field(&mut cfg_hash, 0, 0, Source::GroupOutput, CellField::TypeHash) != Ok(32) {
                return Err(Error::BadTypeId);
            }
            let mut global = 0;
            loop {
                if global >= 64 {
                    return Err(Error::BadTypeId);
                }
                let mut h = [0u8; 32];
                match load_cell_by_field(&mut h, 0, global, Source::Output, CellField::TypeHash) {
                    Ok(32) if h == cfg_hash => break,
                    Ok(32) | Err(SysError::ItemMissing) => global += 1,
                    _ => return Err(Error::BadTypeId),
                }
            }
            check_type_id(&tid, global)
        }
        (1, 1) => {
            let mut d = [0u8; CONFIG_LEN];
            let m = load_cell_data(&mut d, 0, 0, Source::GroupOutput)
                .map_err(|_| Error::LengthNotEnough)?;
            validate(&d[..m])?;
            if !governance_signed(&gov) {
                return Err(Error::NotGovernance);
            }
            Ok(())
        }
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
