//! CellCat 合约公共库
//!
//! 这里只放**能编进 RISC-V 脚本**的东西：CatData / EggData 的字节布局解析，
//! 以及 `ckb_std::syscalls` 的裸封装。
//!
//! 刻意不依赖 `ckb-types` / molecule：
//! 它们会拉进 `bytes`，产物里出现 `amoadd.d`（A 扩展），而 CKB-VM 只实现
//! RV64IMC，上链直接 InvalidInstruction。
//! 需要读某个 Cell 的 type 时，用 `CellField::Type` 拿原始字节自己解析 ——
//! Script 的 molecule 布局已经实测：
//!
//! ```text
//! [0..4]   总长（u32 LE）
//! [4..8]   field0 偏移（code_hash）
//! [8..12]  field1 偏移（hash_type）
//! [12..16] field2 偏移（args）
//! [16..48] code_hash
//! [48]     hash_type
//! [49..]   args（u32 长度 + 数据）
//! ```

#![no_std]
#![deny(clippy::all)]

use ckb_std::ckb_constants::{CellField, InputField, Source};
use ckb_std::error::SysError;
use ckb_std::syscalls::{load_cell_by_field, load_cell_data, load_header, load_input_by_field, load_script};

pub use blake2b_ref::Blake2bBuilder;

/// CKB 用的 blake2b-256（无 key、无 salt），也是区块头哈希的算法
pub fn blake2b_256(data: &[u8]) -> [u8; 32] {
    let mut out = [0u8; 32];
    let mut h = Blake2bBuilder::new(32).build();
    h.update(data);
    h.finalize(&mut out);
    out
}

/// CatData 序列化长度
pub const CAT_LEN: usize = 134;
/// EggData 序列化长度
pub const EGG_LEN: usize = 147;
/// CatData.flags bit0：上次变更为繁殖，尚未按真实上链块高锚定冷却到期高度
pub const FLAG_COOLDOWN_PENDING: u8 = 0x01;
/// CKB since 高 8 位掩码（RFC-0017：bit63=relative、bit62..61=metric、bit60..56=reserved，全 0 表示合法绝对区块号）
pub const SINCE_FLAGS_MASK: u64 = 0xFF00_0000_0000_0000;

/// 付款 Cell 摘要域分离标签（防止跨合约复用同一笔付款输出，如 sale-lock 与创世领养）
pub const FEE_DOMAIN_GENESIS: u8 = 0x01;
pub const FEE_DOMAIN_BREED: u8 = 0x02;
pub const FEE_DOMAIN_SALE: u8 = 0x03;

const VERSION: u8 = 1;
/// ConfigData v2 版本（v1 的 64/56 字节旧格式不再被新合约接受）
pub const CONFIG_VERSION: u8 = 2;
/// ScriptHashType::Data1 —— 所有 CellCat type script 必须是 data1
pub const HASH_TYPE_DATA1: u8 = 2;
/// cat-type args = [event outpoint 36][egg code hash 32][config script hash 32]
pub const CAT_ARGS_LEN: usize = 100;
/// egg-type args = [双亲 outpoint 72][cat code hash 32][config script hash 32]
pub const EGG_ARGS_LEN: usize = 136;
/// 一只猫终身最多繁殖次数
pub const MAX_BREED: u16 = 8;
/// 遍历 Cell 的上限，防止死循环
pub const MAX_CELLS: usize = 64;

#[repr(i8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    IndexOutOfBound = 1,
    ItemMissing = 2,
    LengthNotEnough = 3,
    Encoding = 4,
    WrongFormat = 5,
    BadMint = 6,
    ImmutableFieldChanged = 7,
    BreedCountJump = 8,
    CooldownRegressed = 9,
    DuplicatedCell = 10,
    /// 找不到合法的另一侧（猫 / 蛋）
    MissingCounterpart = 11,
    /// 冷却还没结束
    CooldownActive = 12,
    /// 繁殖次数已达上限
    BreedLimitReached = 13,
    /// 找不到高度匹配的 header dep
    MissingHeader = 14,
    /// 孵化时算出来的 DNA 不对
    BadHatch = 15,
    /// 猫蛋不可变，不允许 1 进 1 出
    EggImmutable = 16,
    /// 孵化后代的代际不对（应为双亲代数 + 1）
    BadGeneration = 17,
    /// 子代记录的父母与猫蛋里记的不一致
    BadParents = 18,
    /// 没找到治理 config cell（cell dep 里没有对应 type hash）
    MissingConfig = 19,
    /// 冷却时间不够（低于 config 规定）
    CooldownTooShort = 20,
    /// 繁殖费或创世领养费没付够
    FeeNotPaid = 21,
    /// since 不是合法的绝对区块号格式
    InvalidSince = 22,
    /// 猫蛋里记录的双亲 DNA 与输入猫不一致
    BadEggData = 23,
    /// 冷却待锚定标志（flags bit0）状态流转非法
    CooldownFlagInvalid = 24,
    /// 关联 Cell 的 type script 不是本协议的规范脚本
    BadScript = 25,
    /// 事件 id（outpoint）与消费的输入不匹配
    BadEventId = 26,
    /// 迁移来源不是白名单里的旧合约
    BadMigration = 27,
    /// 付款 Cell 必须无 type script
    PaymentHasType = 28,
    /// 付款 Cell 没有绑定本次事件的 nonce
    PaymentNotBound = 29,
    /// cell dep 里的 ConfigCell 不是治理锚定的规范 ConfigCell
    BadConfig = 30,
}

/* ------------------------------------------------------------------ *
 * 裸 syscall 封装
 * ------------------------------------------------------------------ */

/// GroupInput / GroupOutput 里天然只有同 type hash 的 Cell
pub fn group_len(source: Source) -> Result<usize, Error> {
    let mut buf = [0u8; 512];
    let mut n = 0;
    while n < MAX_CELLS {
        match load_cell_data(&mut buf, 0, n, source) {
            Ok(_) => n += 1,
            Err(SysError::IndexOutOfBound) => return Ok(n),
            Err(_) => return Err(Error::LengthNotEnough),
        }
    }
    Err(Error::DuplicatedCell)
}

/// 把某个 Cell 的 data 读到调用方的缓冲里，返回实际长度
pub fn load_data(buf: &mut [u8], index: usize, source: Source) -> Result<usize, Error> {
    match load_cell_data(buf, 0, index, source) {
        Ok(n) => Ok(n),
        Err(SysError::IndexOutOfBound) => Err(Error::ItemMissing),
        Err(_) => Err(Error::LengthNotEnough),
    }
}

/// 解析 molecule 表，取 code_hash
pub fn code_hash_of(script_bytes: &[u8]) -> Option<[u8; 32]> {
    if script_bytes.len() < 48 {
        return None;
    }
    let total = u32::from_le_bytes([script_bytes[0], script_bytes[1], script_bytes[2], script_bytes[3]]) as usize;
    if total != script_bytes.len() {
        return None;
    }
    let off = u32::from_le_bytes([script_bytes[4], script_bytes[5], script_bytes[6], script_bytes[7]]) as usize;
    if off + 32 > script_bytes.len() {
        return None;
    }
    let mut out = [0u8; 32];
    out.copy_from_slice(&script_bytes[off..off + 32]);
    Some(out)
}

/// 取某个 Cell 的 type script 的 code_hash（没有 type 返回 None）
pub fn cell_code_hash(index: usize, source: Source) -> Option<[u8; 32]> {
    let mut buf = [0u8; 256];
    match load_cell_by_field(&mut buf, 0, index, source, CellField::Type) {
        Ok(0) => None,
        Ok(n) => code_hash_of(&buf[..n]),
        Err(_) => None,
    }
}

/// 取某个 Cell 的 type script hash（没有 type 返回 None）
pub fn cell_type_hash(index: usize, source: Source) -> Option<[u8; 32]> {
    let mut buf = [0u8; 32];
    match load_cell_by_field(&mut buf, 0, index, source, CellField::TypeHash) {
        Ok(32) => Some(buf),
        _ => None,
    }
}

/// 取某个 Cell 的 lock script hash
pub fn lock_hash_of(index: usize, source: Source) -> Option<[u8; 32]> {
    let mut buf = [0u8; 32];
    match load_cell_by_field(&mut buf, 0, index, source, CellField::LockHash) {
        Ok(32) => Some(buf),
        _ => None,
    }
}

/// 取某个 Cell 的容量（shannon）
pub fn capacity_of(index: usize, source: Source) -> u64 {
    let mut buf = [0u8; 8];
    match load_cell_by_field(&mut buf, 0, index, source, CellField::Capacity) {
        Ok(8) => u64::from_le_bytes(buf),
        _ => 0,
    }
}

/// Cell 是否带 type script。
///
/// 不能用一个 1 字节缓冲去读 `CellField::Type`：带 type 的 Cell 序列化后
/// 至少 53 字节，syscall 会返回 `LengthNotEnough`，被 `Err(_) => false`
/// 吞掉后对所有带 type 的 Cell 都误判为「无 type」（H1）。
/// `TypeHash` 字段固定 32 字节，有 type 才返回 `Ok(32)`，无 type 返回
/// `ItemMissing`，不受 type args 长度影响。
pub fn cell_has_type(index: usize, source: Source) -> bool {
    cell_type_hash(index, source).is_some()
}

/// 解析 molecule 表，取 hash_type（Script table 第二个字段）
pub fn hash_type_of(script_bytes: &[u8]) -> Option<u8> {
    if script_bytes.len() < 49 {
        return None;
    }
    let total = u32::from_le_bytes([
        script_bytes[0],
        script_bytes[1],
        script_bytes[2],
        script_bytes[3],
    ]) as usize;
    if total != script_bytes.len() {
        return None;
    }
    let off = u32::from_le_bytes([
        script_bytes[8],
        script_bytes[9],
        script_bytes[10],
        script_bytes[11],
    ]) as usize;
    if off + 1 > script_bytes.len() {
        return None;
    }
    Some(script_bytes[off])
}

/// 当前执行脚本自身的 hash_type
pub fn own_hash_type() -> Option<u8> {
    let (buf, n) = script_args();
    hash_type_of(&buf[..n])
}

/// 读 Cell type script 的 hash_type（Script table 第二个字段）
pub fn cell_type_hash_type(index: usize, source: Source) -> Option<u8> {
    let mut buf = [0u8; 256];
    let n = match load_cell_by_field(&mut buf, 0, index, source, CellField::Type) {
        Ok(n) => n,
        _ => return None,
    };
    hash_type_of(&buf[..n])
}

/// 把某个 Cell 的 type script args 读到调用方缓冲区
pub fn load_cell_type_args<'a>(
    buf: &'a mut [u8; 256],
    index: usize,
    source: Source,
) -> Option<&'a [u8]> {
    let n = match load_cell_by_field(&mut buf[..], 0, index, source, CellField::Type) {
        Ok(n) => n,
        Err(_) => return None,
    };
    let args = args_of(&buf[..n]);
    if args.is_empty() {
        None
    } else {
        Some(args)
    }
}

/// 付款 Cell 的 data：domain || event 的 9 字节摘要（blake2b-256 前 9 字节）。
///
/// CKB 共识里每字节 data 占 1 CKB，标准 secp lock 占 61 CKB。
/// 若把完整 36/72 字节 event 写进付款 Cell，最低容量是 97/133 CKB，
/// 70 CKB 的名义费用根本无法上链。压到 9 字节后 61+9=70 CKB，
/// 正好维持「70 CKB = 7 钻」的经济设定（绑定强度 72 bit）。
/// 首字节 domain 标签确保 genesis / breed / sale 三类付款永不碰撞复用。
pub fn fee_nonce(domain: u8, event: &[u8]) -> [u8; 9] {
    // 必须用 CKB 的 blake2b personalization，与前端 ccc.hashCkb 一致
    let mut h = Blake2bBuilder::new(32).personal(b"ckb-default-hash").build();
    h.update(&[domain]);
    h.update(event);
    let mut digest = [0u8; 32];
    h.finalize(&mut digest);
    let mut out = [0u8; 9];
    out.copy_from_slice(&digest[..9]);
    out
}

/// 创世 DNA 种子 = blake2b_personalized("ckb-default-hash")("cellcat-genesis-v2" || event[36] || block_seed[32])。
///
/// 通过密码学哈希将 4 字节 output_index 与已确认区块头 PoW 熵充分扩散至全部 32 字节，
/// 彻底消除“同交易不同输出前 28 个显性基因座（含翅膀）完全相同”的批量半克隆缺陷。
pub fn genesis_seed_hash(event: &[u8; 36], block_seed: &[u8; 32]) -> [u8; 32] {
    let mut h = Blake2bBuilder::new(32).personal(b"ckb-default-hash").build();
    h.update(b"cellcat-genesis-v2");
    h.update(event);
    h.update(block_seed);
    let mut out = [0u8; 32];
    h.finalize(&mut out);
    out
}

/// 孵化 DNA 种子 = blake2b_personalized("ckb-default-hash")("cellcat-hatch-v2" || header_seed[32] || egg_outpoint[36])。
///
/// 混入蛋的全局唯一 outpoint 并经 blake2b-256 扩散，确保：
/// 1. 同一孵化高度、同双亲 DNA 的不同猫蛋拥有独立熵；
/// 2. 消除 16 字节 nonce 重复异或的结构相关性。
pub fn hatch_seed_hash(header_seed: &[u8; 32], egg_outpoint: &[u8; 36]) -> [u8; 32] {
    let mut h = Blake2bBuilder::new(32).personal(b"ckb-default-hash").build();
    h.update(b"cellcat-hatch-v2");
    h.update(header_seed);
    h.update(egg_outpoint);
    let mut out = [0u8; 32];
    h.finalize(&mut out);
    out
}

/// 直出繁育 DNA 种子（0-conf 极速版）= blake2b_personalized("ckb-default-hash")("cellcat-breed-v3" || header_seed[32] || lo_outpoint[36] || hi_outpoint[36])。
///
/// 双亲 outpoint 按字典序拼接，与前端 tx-builder 逐字节对齐，不依赖蛋 Cell 与区块确认。
pub fn breed_direct_seed_hash(header_seed: &[u8; 32], a: &[u8; 36], b: &[u8; 36]) -> [u8; 32] {
    let (lo, hi) = if a <= b { (a, b) } else { (b, a) };
    let mut h = Blake2bBuilder::new(32).personal(b"ckb-default-hash").build();
    h.update(b"cellcat-breed-v3");
    h.update(header_seed);
    h.update(lo);
    h.update(hi);
    let mut out = [0u8; 32];
    h.finalize(&mut out);
    out
}

/// 协议费检查：必须有 output 付给 treasury、容量 >= fee、
/// data 恰好等于本次带域分离事件的 9 字节摘要、且不带 type script（H1：防止付款 Cell 被冻结/污染）。
pub fn fee_paid(treasury: &[u8; 32], fee: u64, domain: u8, event: &[u8]) -> bool {
    let want = fee_nonce(domain, event);
    for i in 0..MAX_CELLS {
        if !cell_exists(i, Source::Output) {
            return false;
        }
        if lock_hash_of(i, Source::Output).as_ref() != Some(treasury) {
            continue;
        }
        if capacity_of(i, Source::Output) < fee || cell_has_type(i, Source::Output) {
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

/// 在 outputs 里找 type hash 匹配的 Cell 下标
pub fn find_output_with_type_hash(type_hash: &[u8; 32]) -> Option<usize> {
    for i in 0..MAX_CELLS {
        if !cell_exists(i, Source::Output) {
            return None;
        }
        if cell_type_hash(i, Source::Output).as_ref() == Some(type_hash) {
            return Some(i);
        }
    }
    None
}

/// 第 index 个 input 的 since 字段
pub fn input_since(index: usize) -> Option<u64> {
    let mut buf = [0u8; 8];
    match load_input_by_field(&mut buf, 0, index, Source::Input, InputField::Since) {
        Ok(8) => Some(u64::from_le_bytes(buf)),
        _ => None,
    }
}

/// 读某个 input Cell 被打包上链时的真实区块号（由 CKB 共识层校验 header dep）
pub fn input_header_number(index: usize, source: Source) -> Option<u64> {
    let mut raw = [0u8; 208];
    match load_header(&mut raw, 0, index, source) {
        Ok(n) if n >= 24 => Some(u64::from_le_bytes([
            raw[16], raw[17], raw[18], raw[19], raw[20], raw[21], raw[22], raw[23],
        ])),
        _ => None,
    }
}

/// 读某个 input Cell 所在已确认区块头的熵种子：parent_hash[k] ^ nonce[k % 16]。
/// 由 CKB 共识层绑定该 input 真实上链区块头，阻止零成本链下研磨 tx_hash 挑选 Gen0 DNA。
pub fn input_header_seed(index: usize, source: Source) -> Option<[u8; 32]> {
    let mut raw = [0u8; 208];
    match load_header(&mut raw, 0, index, source) {
        Ok(n) if n >= 208 => {
            let mut seed = [0u8; 32];
            for k in 0..32 {
                seed[k] = raw[32 + k] ^ raw[192 + (k % 16)];
            }
            Some(seed)
        }
        _ => None,
    }
}

/// Cell 是否存在（用读 data 探测越界）
pub fn cell_exists(index: usize, source: Source) -> bool {
    let mut probe = [0u8; 1];
    !matches!(
        load_cell_data(&mut probe, 0, index, source),
        Err(SysError::IndexOutOfBound)
    )
}

/// 在 inputs 里找第一个 type code_hash 匹配的 Cell（超出 MAX_CELLS 输入直接拒绝，防静默截断）
pub fn find_input_with_code(code: &[u8; 32]) -> Result<Option<usize>, Error> {
    if cell_exists(MAX_CELLS, Source::Input) {
        return Err(Error::DuplicatedCell);
    }
    for i in 0..MAX_CELLS {
        if !cell_exists(i, Source::Input) {
            return Ok(None);
        }
        if let Some(h) = cell_code_hash(i, Source::Input) {
            if &h == code {
                return Ok(Some(i));
            }
        }
    }
    Ok(None)
}

/// 找第一个 lock hash 匹配的 input（迁移授权用）
pub fn find_input_with_lock_hash(lock: &[u8; 32]) -> Option<usize> {
    for i in 0..MAX_CELLS {
        if !cell_exists(i, Source::Input) {
            return None;
        }
        if lock_hash_of(i, Source::Input).as_ref() == Some(lock) {
            return Some(i);
        }
    }
    None
}

/// 收集 inputs 里 type code_hash 匹配的 Cell 下标，并返回真实总数（>2 或总输入 > MAX_CELLS 时拒绝，防夹带与静默截断）
pub fn collect_inputs_with_code(code: &[u8; 32]) -> Result<([usize; 2], usize), Error> {
    if cell_exists(MAX_CELLS, Source::Input) {
        return Err(Error::DuplicatedCell);
    }
    let mut found = [usize::MAX, usize::MAX];
    let mut n = 0;
    for i in 0..MAX_CELLS {
        if !cell_exists(i, Source::Input) {
            break;
        }
        if let Some(h) = cell_code_hash(i, Source::Input) {
            if &h == code {
                if n < 2 {
                    found[n] = i;
                }
                n += 1;
            }
        }
    }
    Ok((found, n))
}

/// 第一个 input 的 outpoint 交易哈希
pub fn first_input_tx_hash() -> Option<[u8; 32]> {
    let mut buf = [0u8; 36];
    match load_input_by_field(&mut buf, 0, 0, Source::Input, InputField::OutPoint) {
        Ok(36) => {
            let mut out = [0u8; 32];
            out.copy_from_slice(&buf[..32]);
            Some(out)
        }
        _ => None,
    }
}

/// 第 index 个 input 的 outpoint 交易哈希
pub fn input_tx_hash(index: usize) -> Option<[u8; 32]> {
    input_outpoint(index).map(|o| {
        let mut out = [0u8; 32];
        out.copy_from_slice(&o[..32]);
        out
    })
}

/// 第 index 个 input 的完整 outpoint（tx_hash 32 + index 4，小端）
pub fn input_outpoint(index: usize) -> Option<[u8; 36]> {
    let mut buf = [0u8; 36];
    match load_input_by_field(&mut buf, 0, index, Source::Input, InputField::OutPoint) {
        Ok(36) => Some(buf),
        _ => None,
    }
}

/// 某个 GroupInput 的完整 outpoint
pub fn group_input_outpoint(index: usize) -> Option<[u8; 36]> {
    let mut buf = [0u8; 36];
    match load_input_by_field(&mut buf, 0, index, Source::GroupInput, InputField::OutPoint) {
        Ok(36) => Some(buf),
        _ => None,
    }
}

/// 校验 Cell 的完整 type script 等于规范脚本（code_hash + hash_type + args 全匹配）
pub fn cell_type_matches(index: usize, source: Source, code: &[u8; 32], args: &[u8]) -> bool {
    if cell_code_hash(index, source).as_ref() != Some(code) {
        return false;
    }
    if cell_type_hash_type(index, source) != Some(HASH_TYPE_DATA1) {
        return false;
    }
    let mut buf = [0u8; 256];
    match load_cell_type_args(&mut buf, index, source) {
        Some(a) => a == args,
        None => false,
    }
}

/// cat args 的 event id 必须等于所消费的 egg / 创世 input outpoint
pub fn cat_event_id_matches(args: &[u8], outpoint: &[u8; 36]) -> bool {
    args.len() == CAT_ARGS_LEN && &args[..36] == &outpoint[..]
}

/// egg args 的 event id 必须等于两只父猫 outpoint 严格按字典序拼接后的唯一规范字节串（防 [A||B]+[B||A] 双蛋）
pub fn egg_event_id_matches(args: &[u8], a: &[u8; 36], b: &[u8; 36]) -> bool {
    if args.len() != EGG_ARGS_LEN {
        return false;
    }
    let (lo, hi) = if a <= b { (a, b) } else { (b, a) };
    &args[..36] == &lo[..] && &args[36..72] == &hi[..]
}

/// 创世猫蛋 args 的 event id 必须等于 `[inputs[0] outpoint 36B][0x00 * 36]`（全局唯一，防单输入多造创世蛋）
pub fn genesis_egg_event_id_matches(args: &[u8], first_input: &[u8; 36]) -> bool {
    if args.len() != EGG_ARGS_LEN {
        return false;
    }
    &args[..36] == &first_input[..] && args[36..72].iter().all(|b| *b == 0)
}

/// 读第 index 个 header dep 的区块号
pub fn header_number(index: usize) -> Option<u64> {
    let mut raw = [0u8; 208];
    match load_header(&mut raw, 0, index, Source::HeaderDep) {
        Ok(n) if n >= 24 => Some(u64::from_le_bytes([
            raw[16], raw[17], raw[18], raw[19], raw[20], raw[21], raw[22], raw[23],
        ])),
        _ => None,
    }
}

/// 找第一个区块号等于 `height` 的 header dep，返回孵化用的种子。
///
/// 种子 = parent_hash[i] ^ nonce[i % 16]。
///
/// Header 是 molecule **struct**（固定布局，208 字节）：
/// `parent_hash` 在 32..64，`nonce`（Uint128）在 192..208。
/// nonce 是 PoW 的一部分 —— 区块挖出来之前没人知道，所以既有熵，又好复现。
pub fn header_seed_at(height: u64) -> Option<[u8; 32]> {
    let mut raw = [0u8; 208];
    for i in 0..MAX_CELLS {
        match load_header(&mut raw, 0, i, Source::HeaderDep) {
            Ok(n) if n >= 208 => {
                let number = u64::from_le_bytes([
                    raw[16], raw[17], raw[18], raw[19], raw[20], raw[21], raw[22], raw[23],
                ]);
                if number == height {
                    let mut seed = [0u8; 32];
                    for k in 0..32 {
                        seed[k] = raw[32 + k] ^ raw[192 + (k % 16)];
                    }
                    return Some(seed);
                }
            }
            _ => return None,
        }
    }
    None
}

/// 读取 header_deps[0] 的 `(block_number, header_seed)`，用于 0-conf 直出创世与直出繁育。
pub fn header_seed_first() -> Option<(u64, [u8; 32])> {
    let mut raw = [0u8; 208];
    match load_header(&mut raw, 0, 0, Source::HeaderDep) {
        Ok(n) if n >= 208 => {
            let number = u64::from_le_bytes([
                raw[16], raw[17], raw[18], raw[19], raw[20], raw[21], raw[22], raw[23],
            ]);
            let mut seed = [0u8; 32];
            for k in 0..32 {
                seed[k] = raw[32 + k] ^ raw[192 + (k % 16)];
            }
            Some((number, seed))
        }
        _ => None,
    }
}

/// 读本脚本自己的 args
pub fn script_args() -> ([u8; 256], usize) {
    let mut buf = [0u8; 256];
    let n = match load_script(&mut buf, 0) {
        Ok(n) => n,
        Err(_) => return (buf, 0),
    };
    (buf, n)
}

/// 从序列化的 Script 里取 args 切片
pub fn args_of(script_bytes: &[u8]) -> &[u8] {
    if script_bytes.len() < 53 {
        return &[];
    }
    let off = u32::from_le_bytes([script_bytes[12], script_bytes[13], script_bytes[14], script_bytes[15]]) as usize;
    if off + 4 > script_bytes.len() {
        return &[];
    }
    let len = u32::from_le_bytes([
        script_bytes[off],
        script_bytes[off + 1],
        script_bytes[off + 2],
        script_bytes[off + 3],
    ]) as usize;
    if off + 4 + len > script_bytes.len() {
        return &[];
    }
    &script_bytes[off + 4..off + 4 + len]
}

/* ------------------------------------------------------------------ *
 * ConfigCell
 * ------------------------------------------------------------------ */

/// 经济参数 + 协议身份锚（治理用）。v2 为定长 256 字节。
///
/// ```text
/// 0..1    version u8 = 2
/// 1..3    max_breed u16
/// 3..7    cooldown_base u32
/// 7..11   cooldown_step u32
/// 11..19  breed_fee u64
/// 19..23  hatch_delay u32
/// 24..56  treasury lock hash
/// 56..64  genesis_fee u64
/// 64..96  cat_code_hash     规范猫 type code hash（绑定猫种，防 C1）
/// 96..128 egg_code_hash     规范蛋 type code hash
/// 128..160 old_cat_code_hash  迁移白名单：旧猫 code hash
/// 160..192 old_egg_code_hash  迁移白名单：旧蛋 code hash
/// 192..224 migration_lock_hash 迁移授权 lock（治理签名，防止自授权伪造旧猫）
/// 224..256 old_config_hash     迁移白名单：旧官方 ConfigCell type hash（防假 ConfigCell 任意 DNA 猫洗白）
/// ```
pub const CONFIG_MIN_LEN: usize = 256;
pub const CONFIG_LEN: usize = 256;
pub const CONFIG_EXT_LEN: usize = 256;

/// 规范 ConfigCell 的 type script code hash（config-type 二进制）。
///
/// FINDING 1 修复：`load_config` 原先只按调用方传入的 type hash 匹配 cell dep，
/// 而猫/蛋 args 里的 config hash 可以由攻击者自报。攻击者只需用任意
/// always-success 脚本造一个"假 ConfigCell"，把它的 type hash 写进自己的猫/蛋
/// args，就能让合约按假配置放行：任意 DNA、零费用、无冷却、无繁殖上限。
///
/// 这里把配置来源锚定到规范 config-type 代码 + 规范 Type ID。CKB 标准 Type ID
/// 由创建交易的 first input 与 output index 决定（blake2b 256-bit），攻击者无法
/// 为同一 Type ID 再造一个 Cell（preimage 不可行），因此这两项足以唯一标识官方
/// ConfigCell；ConfigCell 的 data 更新（1 进 1 出）不会改变 type script，故锚点稳定。
///
/// 注意：更换 config-type 二进制或重建 ConfigCell（新 Type ID）时必须同步更新
/// 下面两个常量并重新编译 cat-type / egg-type。
pub const CONFIG_TYPE_CODE_HASH: [u8; 32] = [
    0x99, 0xf5, 0x58, 0x03, 0xa4, 0xd7, 0xe1, 0xa9, 0x11, 0x11, 0xf9, 0xd0, 0xc2, 0xad, 0x12, 0x36,
    0x5b, 0x33, 0xb3, 0x03, 0x15, 0x26, 0x3f, 0x9e, 0x7c, 0xa8, 0x85, 0x16, 0xe1, 0xda, 0xd1, 0xa9,
];
/// 规范 ConfigCell 的 Type ID = 规范 config script args[..32]。
pub const CONFIG_TYPE_ID: [u8; 32] = [
    0x13, 0xe0, 0xdc, 0xfb, 0xb0, 0xd2, 0x10, 0x86, 0xb4, 0x86, 0x00, 0x59, 0xce, 0x9d, 0xc5, 0x0d,
    0x1a, 0x47, 0x1f, 0xc9, 0x11, 0x8d, 0xd0, 0x7e, 0x12, 0xa9, 0x7f, 0x2a, 0x19, 0x63, 0x63, 0x44,
];

/// 某个 Cell 的 type script 是否为规范 ConfigCell：code_hash + hash_type + Type ID 三重校验。
///
/// 仅比对 type hash 不够——攻击者能自造一个符合该 hash 的脚本（C1/V-03 同理），
/// 必须回到脚本结构本身确认它确实是治理签发的那份 ConfigCell。
pub fn is_canonical_config_cell(index: usize, source: Source) -> bool {
    let mut buf = [0u8; 256];
    let n = match load_cell_by_field(&mut buf, 0, index, source, CellField::Type) {
        Ok(n) => n,
        Err(_) => return false,
    };
    if code_hash_of(&buf[..n]).as_ref() != Some(&CONFIG_TYPE_CODE_HASH) {
        return false;
    }
    if hash_type_of(&buf[..n]) != Some(HASH_TYPE_DATA1) {
        return false;
    }
    let args = args_of(&buf[..n]);
    args.len() == 2 * 32 && &args[..32] == &CONFIG_TYPE_ID[..]
}

#[derive(Clone, Copy)]
pub struct Config<'a>(pub &'a [u8]);

impl<'a> Config<'a> {
    pub fn parse(data: &'a [u8]) -> Result<Self, Error> {
        if data.len() < CONFIG_MIN_LEN || data[0] != CONFIG_VERSION {
            return Err(Error::WrongFormat);
        }
        Ok(Config(data))
    }

    pub fn max_breed(&self) -> u16 {
        u16::from_le_bytes([self.0[1], self.0[2]])
    }

    pub fn cooldown_base(&self) -> u32 {
        u32::from_le_bytes([self.0[3], self.0[4], self.0[5], self.0[6]])
    }

    pub fn cooldown_step(&self) -> u32 {
        u32::from_le_bytes([self.0[7], self.0[8], self.0[9], self.0[10]])
    }

    pub fn breed_fee(&self) -> u64 {
        u64::from_le_bytes([
            self.0[11], self.0[12], self.0[13], self.0[14], self.0[15], self.0[16], self.0[17],
            self.0[18],
        ])
    }

    pub fn hatch_delay(&self) -> u32 {
        u32::from_le_bytes([self.0[19], self.0[20], self.0[21], self.0[22]])
    }

    /// 收款地址；老格式（没有这一段）返回 None
    pub fn treasury(&self) -> Option<[u8; 32]> {
        if self.0.len() < CONFIG_LEN {
            return None;
        }
        let mut out = [0u8; 32];
        out.copy_from_slice(&self.0[24..56]);
        if out.iter().all(|b| *b == 0) {
            return None;
        }
        Some(out)
    }

    /// 创世领养费（shannon）；老格式（< 64 字节）返回 0（免费/测试网开放）
    pub fn genesis_fee(&self) -> u64 {
        if self.0.len() < CONFIG_EXT_LEN {
            return 0;
        }
        u64::from_le_bytes([
            self.0[56], self.0[57], self.0[58], self.0[59], self.0[60], self.0[61], self.0[62],
            self.0[63],
        ])
    }

    /// 规范 cat type code hash —— 合约只认这个猫种
    pub fn cat_code_hash(&self) -> [u8; 32] {
        let mut out = [0u8; 32];
        out.copy_from_slice(&self.0[64..96]);
        out
    }

    /// 规范 egg type code hash —— 孵化只认这个蛋种
    pub fn egg_code_hash(&self) -> [u8; 32] {
        let mut out = [0u8; 32];
        out.copy_from_slice(&self.0[96..128]);
        out
    }

    /// 迁移白名单：旧 cat code hash
    pub fn old_cat_code_hash(&self) -> [u8; 32] {
        let mut out = [0u8; 32];
        out.copy_from_slice(&self.0[128..160]);
        out
    }

    /// 迁移白名单：旧 egg code hash
    pub fn old_egg_code_hash(&self) -> [u8; 32] {
        let mut out = [0u8; 32];
        out.copy_from_slice(&self.0[160..192]);
        out
    }

    /// 迁移授权 lock hash：必须有该 lock 的 input 才能做 v1 -> v2 迁移
    pub fn migration_lock_hash(&self) -> [u8; 32] {
        let mut out = [0u8; 32];
        out.copy_from_slice(&self.0[192..224]);
        out
    }

    /// 迁移白名单：旧官方 ConfigCell type hash（绑定迁移来源，防止假 ConfigCell 任意 DNA 资产洗白）
    pub fn old_config_hash(&self) -> [u8; 32] {
        let mut out = [0u8; 32];
        out.copy_from_slice(&self.0[224..256]);
        out
    }

    /// 第 gen 代的冷却块数：base * 2^(gen / step)，上限 64 倍
    pub fn cooldown_for(&self, gen: u16) -> u64 {
        let step = self.cooldown_step().max(1) as u64;
        let shift = (gen as u64 / step).min(6);
        (self.cooldown_base() as u64).saturating_mul(1u64 << shift)
    }
}

/// 从 cell deps 里找 governance config，并校验它的 type hash
///
/// 缓冲区由调用方提供，避免依赖 alloc。
pub fn load_config<'a>(
    buf: &'a mut [u8; CONFIG_EXT_LEN],
    config_type_hash: &[u8; 32],
) -> Result<Config<'a>, Error> {
    for i in 0..MAX_CELLS {
        let mut th = [0u8; 32];
        let is_config = match ckb_std::syscalls::load_cell_by_field(
            &mut th,
            0,
            i,
            Source::CellDep,
            CellField::TypeHash,
        ) {
            Ok(32) => th == *config_type_hash,
            _ => false,
        };

        if is_config {
            // FINDING 1: type hash 匹配还不够，必须确认这是治理锚定的规范 ConfigCell。
            if !is_canonical_config_cell(i, Source::CellDep) {
                return Err(Error::BadConfig);
            }
            let n = match load_data(buf, i, Source::CellDep) {
                Ok(n) => n,
                Err(_) => return Err(Error::MissingConfig),
            };
            return Config::parse(&buf[..n]);
        }

        if !cell_exists(i, Source::CellDep) {
            break;
        }
    }
    Err(Error::MissingConfig)
}

/* ------------------------------------------------------------------ *
 * CatData
 * ------------------------------------------------------------------ */

#[derive(Clone, Copy)]
pub struct Cat<'a>(pub &'a [u8]);

impl<'a> Cat<'a> {
    pub fn parse(data: &'a [u8]) -> Result<Self, Error> {
        if data.len() != CAT_LEN || data[0] != VERSION {
            return Err(Error::WrongFormat);
        }
        Ok(Cat(data))
    }

    pub fn dna(&self) -> [u8; 32] {
        let mut out = [0u8; 32];
        out.copy_from_slice(&self.0[1..33]);
        out
    }

    pub fn generation(&self) -> u16 {
        u16::from_le_bytes([self.0[33], self.0[34]])
    }

    pub fn birth_height(&self) -> u64 {
        u64::from_le_bytes([
            self.0[35], self.0[36], self.0[37], self.0[38], self.0[39], self.0[40], self.0[41], self.0[42],
        ])
    }

    pub fn cooldown_end(&self) -> u64 {
        u64::from_le_bytes([
            self.0[43], self.0[44], self.0[45], self.0[46], self.0[47], self.0[48], self.0[49], self.0[50],
        ])
    }

    pub fn breed_count(&self) -> u16 {
        u16::from_le_bytes([self.0[51], self.0[52]])
    }

    pub fn parents(&self) -> &[u8] {
        &self.0[53..117]
    }

    pub fn flags(&self) -> u8 {
        self.0[117]
    }
}

/* ------------------------------------------------------------------ *
 * EggData
 * ------------------------------------------------------------------ */

/// ```text
/// 0     version u8 = 1
/// 1..33   dna_a
/// 33..65  dna_b
/// 65..73  hatch_height u64
/// 73..109 parent_a 完整 outpoint（tx_hash 32 + index 4）
/// 109..145 parent_b
/// 145..147 generation（双亲代数，子代 = +1）
/// ```
#[derive(Clone, Copy)]
pub struct Egg<'a>(pub &'a [u8]);

impl<'a> Egg<'a> {
    pub fn parse(data: &'a [u8]) -> Result<Self, Error> {
        if data.len() != EGG_LEN || data[0] != VERSION {
            return Err(Error::WrongFormat);
        }
        Ok(Egg(data))
    }

    pub fn dna_a(&self) -> [u8; 32] {
        let mut out = [0u8; 32];
        out.copy_from_slice(&self.0[1..33]);
        out
    }

    pub fn dna_b(&self) -> [u8; 32] {
        let mut out = [0u8; 32];
        out.copy_from_slice(&self.0[33..65]);
        out
    }

    pub fn hatch_height(&self) -> u64 {
        u64::from_le_bytes([
            self.0[65], self.0[66], self.0[67], self.0[68], self.0[69], self.0[70], self.0[71], self.0[72],
        ])
    }

    /// 父猫的完整 outpoint
    pub fn parent_a_out(&self) -> [u8; 36] {
        let mut out = [0u8; 36];
        out.copy_from_slice(&self.0[73..109]);
        out
    }

    pub fn parent_b_out(&self) -> [u8; 36] {
        let mut out = [0u8; 36];
        out.copy_from_slice(&self.0[109..145]);
        out
    }

    /// 只取 outpoint 的 tx hash 部分（写进子代 CatData 用）
    pub fn parent_a(&self) -> [u8; 32] {
        let mut out = [0u8; 32];
        out.copy_from_slice(&self.0[73..105]);
        out
    }

    pub fn parent_b(&self) -> [u8; 32] {
        let mut out = [0u8; 32];
        out.copy_from_slice(&self.0[109..141]);
        out
    }

    pub fn generation(&self) -> u16 {
        u16::from_le_bytes([self.0[145], self.0[146]])
    }

    /// 创世猫蛋判定（Commit-Reveal 领养 Gen0）：双亲 DNA、双亲 outpoint 与代数全为 0。
    /// 普通繁育蛋要求两只不同父猫输入，parent_a_out != parent_b_out，不可能全零。
    pub fn is_genesis(&self) -> bool {
        self.0[1..65].iter().all(|b| *b == 0)
            && self.0[73..145].iter().all(|b| *b == 0)
            && self.generation() == 0
    }
}

#[cfg(test)]
mod tests {
    extern crate std;
    use super::blake2b_256;

    fn hex32(s: &str) -> [u8; 32] {
        let b = s.as_bytes();
        let mut out = [0u8; 32];
        for i in 0..32 {
            out[i] = u8::from_str_radix(core::str::from_utf8(&b[i * 2..i * 2 + 2]).unwrap(), 16).unwrap();
        }
        out
    }

    fn parse_hex_test(s: &str) -> std::vec::Vec<u8> {
        extern crate std;
        let t = s.strip_prefix("0x").unwrap_or(s);
        assert_eq!(t.len() % 2, 0);
        (0..t.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&t[i..i + 2], 16).unwrap())
            .collect::<std::vec::Vec<u8>>()
    }

    #[test]
    fn fee_nonce_matches_frontend_fixtures() {
        extern crate std;
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/feenonce.txt");
        let text = std::fs::read_to_string(path).expect("找不到 fixtures/feenonce.txt");
        let mut count = 0;
        for line in text.lines() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') { continue; }
            let mut it = line.split_whitespace();
            assert_eq!(it.next(), Some("f"));
            let domain: u8 = it.next().unwrap().parse().unwrap();
            let event = it.next().unwrap();
            let want = it.next().unwrap();
            assert!(it.next().is_none());
            let e = parse_hex_test(event);
            let w = parse_hex_test(want);
            assert_eq!(w.len(), 9, "nonce 必须 9 字节");
            assert_eq!(&super::fee_nonce(domain, &e)[..], w.as_slice(), "fee nonce 与前端不一致: domain={domain} {event}");
            count += 1;
        }
        assert!(count >= 8, "fee nonce 向量太少: {count}");
        // 不同域对同一事件摘要必须不同，防止跨合约复用付款 Cell
        let ev = [0x11u8; 36];
        assert_ne!(super::fee_nonce(super::FEE_DOMAIN_GENESIS, &ev), super::fee_nonce(super::FEE_DOMAIN_SALE, &ev));
        assert_ne!(super::fee_nonce(super::FEE_DOMAIN_GENESIS, &ev), super::fee_nonce(super::FEE_DOMAIN_BREED, &ev));
        assert_ne!(super::fee_nonce(super::FEE_DOMAIN_BREED, &ev), super::fee_nonce(super::FEE_DOMAIN_SALE, &ev));
    }

    #[test]
    fn blake2b_matches_standard_vectors() {
        // 与 Python hashlib.blake2b(digest_size=32) 对齐
        assert_eq!(blake2b_256(b"abc"), hex32("bddd813c634239723171ef3fee98579b94964e3bb1cb3e427262c8c068d52319"));
        assert_eq!(blake2b_256(b""), hex32("0e5751c026e543b2e8ab2eb06099daa1d1e5df47778f7787faab45cdf12fe3a8"));
        let mut buf = [0u8; 208];
        for i in 0..208 {
            buf[i] = i as u8;
        }
        assert_eq!(blake2b_256(&buf), hex32("0b5ce2869ebbbc91bcc4d2e9560bcc21f4da20fffc96cd4eec422b795641c808"));
    }

    #[test]
    fn genesis_and_hatch_seed_match_js() {
        // 与前端 web/gene.js::genesisSeed 和 web/tx-builder.js::deriveHatchSeed 逐字节对齐
        let mut ev = [0u8; 36];
        ev[..32].copy_from_slice(&[0x12u8; 32]);
        ev[32..36].copy_from_slice(&7u32.to_le_bytes());
        let bs = [0x5au8; 32];
        assert_eq!(
            super::genesis_seed_hash(&ev, &bs),
            hex32("713917fd34c3b29cae697e5c264da0f7215854f6ef9452d01fed920d06c99d96")
        );

        let ph = [0x34u8; 32];
        // nonce = 0x0102030405060708090a0b0c0d0e0f10 (u128 LE: 0x10, 0x0f, ..., 0x01)
        let nonce: [u8; 16] = [
            0x10, 0x0f, 0x0e, 0x0d, 0x0c, 0x0b, 0x0a, 0x09,
            0x08, 0x07, 0x06, 0x05, 0x04, 0x03, 0x02, 0x01,
        ];
        let mut header_seed = [0u8; 32];
        for k in 0..32 {
            header_seed[k] = ph[k] ^ nonce[k % 16];
        }
        assert_eq!(
            super::hatch_seed_hash(&header_seed, &ev),
            hex32("a5704c757979b1aa49eb6f3f15183f4579c55cde0748c7b350baa0698f856ef6")
        );
    }
}

/// JS 侧 `scripts/lib/config-layout.mjs` 是 64 字节 ConfigData 的唯一定义，
/// 这里用 `scripts/config-parity.mjs` 生成的向量守住 Rust 侧的字段偏移。
#[cfg(test)]
mod config_fixture_tests {
    extern crate std;

    use super::{Config, CONFIG_EXT_LEN};
    use std::fs;
    use std::vec::Vec;

    fn parse_hex(s: &str) -> Vec<u8> {
        let t = s.strip_prefix("0x").unwrap_or(s);
        assert_eq!(t.len() % 2, 0, "hex 长度必须为偶数: {s}");
        let mut out = Vec::with_capacity(t.len() / 2);
        for i in (0..t.len()).step_by(2) {
            out.push(u8::from_str_radix(&t[i..i + 2], 16).expect("非法 hex"));
        }
        out
    }

    #[test]
    fn js_config_fixtures_match_rust_layout() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/configs.txt");
        let text = fs::read_to_string(path)
            .expect("找不到 fixtures/configs.txt，请先运行 node scripts/config-parity.mjs");
        let mut count = 0usize;
        for line in text.lines() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let mut it = line.split_whitespace();
            assert_eq!(it.next(), Some("c"), "fixture 行格式错误: {line}");
            let bytes = parse_hex(it.next().unwrap());
            assert_eq!(bytes.len(), CONFIG_EXT_LEN, "ConfigData 长度错误");

            let max_breed: u16 = it.next().unwrap().parse().unwrap();
            let cooldown_base: u32 = it.next().unwrap().parse().unwrap();
            let cooldown_step: u32 = it.next().unwrap().parse().unwrap();
            let breed_fee: u64 = it.next().unwrap().parse().unwrap();
            let hatch_delay: u32 = it.next().unwrap().parse().unwrap();
            let treasury_hex = it.next().unwrap();
            let genesis_fee: u64 = it.next().unwrap().parse().unwrap();
            let cat_hex = it.next().unwrap();
            let egg_hex = it.next().unwrap();
            let old_cat_hex = it.next().unwrap();
            let old_egg_hex = it.next().unwrap();
            let migration_hex = it.next().unwrap();
            let old_cfg_hex = it.next().unwrap();
            assert!(it.next().is_none(), "fixture 存在多余字段: {line}");

            let cfg = Config::parse(&bytes).expect("Config::parse 失败");
            assert_eq!(cfg.max_breed(), max_breed);
            assert_eq!(cfg.cooldown_base(), cooldown_base);
            assert_eq!(cfg.cooldown_step(), cooldown_step);
            assert_eq!(cfg.breed_fee(), breed_fee);
            assert_eq!(cfg.hatch_delay(), hatch_delay);
            assert_eq!(cfg.genesis_fee(), genesis_fee);

            let expected_treasury = parse_hex(treasury_hex);
            let mut arr = [0u8; 32];
            arr.copy_from_slice(&expected_treasury);
            if arr.iter().all(|b| *b == 0) {
                assert_eq!(cfg.treasury(), None, "全零 treasury 应返回 None");
            } else {
                assert_eq!(cfg.treasury(), Some(arr));
            }

            macro_rules! assert_hash {
                ($field:ident, $hex:expr) => {{
                    let bytes = parse_hex($hex);
                    let mut want = [0u8; 32];
                    want.copy_from_slice(&bytes);
                    assert_eq!(cfg.$field(), want, "{} 字段偏移不一致", stringify!($field));
                }};
            }
            assert_hash!(cat_code_hash, cat_hex);
            assert_hash!(egg_code_hash, egg_hex);
            assert_hash!(old_cat_code_hash, old_cat_hex);
            assert_hash!(old_egg_code_hash, old_egg_hex);
            assert_hash!(migration_lock_hash, migration_hex);
            assert_hash!(old_config_hash, old_cfg_hex);
            count += 1;
        }
        assert!(count >= 10, "配置向量太少: {count}");
    }
}
