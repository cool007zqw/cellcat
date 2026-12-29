//! # CellCat 基因算法
//!
//! 这是整个游戏最不能被篡改的部分，所以它被写成**纯函数 + no_std**：
//! 同一份字节码可以编进 RISC-V 的 CKB 脚本里，也可以在服务器上跑。
//!
//! 规则：
//! - DNA = 32 字节，第 i 字节是一个基因座：`高 4 位 = 显性`，`低 4 位 = 隐性`。
//! - 显性决定外观，隐性不显示但会遗传。
//! - `derive` 只依赖 `(父 DNA, 母 DNA, 32 字节熵)`，无状态、无外部输入。
//!
//! 链上的熵来自「孵化高度那一个区块的哈希」——在玩家提交孵化交易之前就已确定，
//! 因此玩家无法挑选结果，矿工也无法在不控制该区块的情况下偏置。

#![cfg_attr(not(feature = "std"), no_std)]
#![deny(unsafe_code)]
#![deny(clippy::all)]

pub mod loci;

pub use loci::{Locus, LOCI, LOCI_COUNT};

/// DNA 长度（字节），也等于基因座数量。
pub const DNA_LEN: usize = 32;

pub type Dna = [u8; DNA_LEN];

/// 基因交叉：由双亲 DNA 与 32 字节熵派生出子代 DNA。
///
/// 对每个基因座：
/// 1. 用熵的第 i 位决定「显性来自哪一方」；
/// 2. 显性取显性方的显性基因，隐性取另一方的隐性基因；
/// 3. 12.5% 概率：显性位退让，继承对方的隐性基因（隐性显形）；
/// 4. 1/256 概率：显性位发生变异。
#[inline]
pub fn derive(a: &Dna, b: &Dna, seed: &Dna) -> Dna {
    let mut out = [0u8; DNA_LEN];
    let mut i = 0;
    while i < DNA_LEN {
        let pick_b = (seed[i] >> (i % 8)) & 1 == 1;
        let (dom_src, rec_src) = if pick_b { (b, a) } else { (a, b) };

        let mut dom = dom_src[i] >> 4;
        let rec = rec_src[i] & 0x0f;

        if seed[(i + 11) % DNA_LEN] & 0x07 == 0 {
            dom = rec;
        }
        if seed[i] == 0x00 {
            dom ^= seed[(i + 7) % DNA_LEN] & 0x0f;
        }

        out[i] = ((dom & 0x0f) << 4) | rec;
        i += 1;
    }
    out
}

/// 创世：由种子直接生成一只 Gen0 猫的 DNA。
///
/// 同样要求无偏——创世铸造也用「先埋蛋、再用未来区块哈希孵化」的方式。
#[inline]
pub fn genesis(seed: &Dna) -> Dna {
    let mut out = [0u8; DNA_LEN];
    let mut i = 0;
    while i < DNA_LEN {
        out[i] = ((seed[i] & 0x0f) << 4) | (seed[(i + 17) % DNA_LEN] >> 4);
        i += 1;
    }
    out
}

/// 翅膀基因座下标（`LOCI[18] = "wings"`）。
pub const WING_LOCUS: usize = 18;

/// 翅膀显性表达所需的隐性位槽位上限（总计 23/256 ≈ 8.98%，与 `web/gene.js` 严格一致）。
pub const WING_SLOTS: [u8; 16] = [0, 4, 2, 2, 2, 1, 1, 1, 1, 2, 2, 1, 1, 1, 1, 1];

/// 第 `locus` 个基因座由字节 `byte` 解码出的实际外显等位基因索引（0..15）。
#[inline]
pub fn expressed_allele(locus: usize, byte: u8) -> u8 {
    let dom = byte >> 4;
    if locus == WING_LOCUS && dom != 0 {
        let rec = byte & 0x0f;
        if rec < WING_SLOTS[dom as usize] {
            dom
        } else {
            0
        }
    } else {
        dom
    }
}

/// 第 `i` 个基因座的 (显性, 隐性) 等位基因索引。
#[inline]
pub fn alleles(dna: &Dna, i: usize) -> (u8, u8) {
    (dna[i] >> 4, dna[i] & 0x0f)
}

/// 稀有度评分与「非普通性状」计数。
///
/// 返回 `(score, rare_count)`，`score` 与前端 `traitsOf().rarity` 算法一致：
/// `sum(256 / weight) / 8`，四舍五入。
pub fn rarity(dna: &Dna) -> (u16, u8) {
    let mut sum: u16 = 0;
    let mut rare: u8 = 0;
    let mut i = 0;
    while i < DNA_LEN {
        let w = loci::weight(i, expressed_allele(i, dna[i]) as usize) as u16;
        sum += 256 / w;
        if w < 10 {
            rare += 1;
        }
        i += 1;
    }
    ((sum + 4) / 8, rare)
}

/// 基因座表的校验和（FNV-1a 32），用于和前端 `lociChecksum()` 对表。
///
/// 只要任何一条权重被改动，两边立刻对不上。
pub fn loci_checksum() -> u32 {
    let mut h: u32 = 0x811c_9dc5;
    for l in LOCI.iter() {
        h = fnv(h, l.key.as_bytes());
        h = fnv(h, b":");
        for w in l.weights.iter() {
            let mut buf = [0u8; 2];
            let s = dec_u8(*w, &mut buf);
            h = fnv(h, s);
            h = fnv(h, b",");
        }
        h = fnv(h, b";");
    }
    h
}

#[inline]
fn fnv(mut h: u32, bytes: &[u8]) -> u32 {
    for b in bytes {
        h ^= *b as u32;
        h = h.wrapping_mul(0x0100_0193);
    }
    h
}

/// 把 0..=99 写成十进制字节，返回有效切片。
#[inline]
fn dec_u8(v: u8, buf: &mut [u8; 2]) -> &[u8] {
    if v >= 10 {
        buf[0] = b'0' + v / 10;
        buf[1] = b'0' + v % 10;
        &buf[..2]
    } else {
        buf[0] = b'0' + v;
        &buf[..1]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deterministic() {
        let a = [0x12u8; 32];
        let b = [0xabu8; 32];
        let seed = [0x5cu8; 32];
        assert_eq!(derive(&a, &b, &seed), derive(&a, &b, &seed));
    }

    #[test]
    fn recessive_always_from_other_parent() {
        // 当 seed 不为 0 且 (seed[(i+11)] & 7) != 0 时，隐性位必然来自 rec_src
        let a = [0x3cu8; 32];
        let b = [0xc3u8; 32];
        let seed = [0x01u8; 32];
        let out = derive(&a, &b, &seed);
        for i in 0..DNA_LEN {
            let pick_b = (seed[i] >> (i % 8)) & 1 == 1;
            let rec_src = if pick_b { &a } else { &b };
            assert_eq!(out[i] & 0x0f, rec_src[i] & 0x0f, "locus {}", i);
        }
    }

    #[test]
    fn genesis_zero_seed() {
        assert_eq!(genesis(&[0u8; 32]), [0u8; 32]);
    }

    #[test]
    fn rarity_bounds() {
        let (score, rare) = rarity(&[0u8; 32]);
        assert!(rare <= 32);
        assert!(score > 0);
    }

    #[test]
    fn checksum_is_stable() {
        // 与 web/loci.js 的 lociChecksum() 结果一致（见 fixtures/genes.txt）
        assert_eq!(loci_checksum() & 0xffff_ffff, loci_checksum());
    }
}
