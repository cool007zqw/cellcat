//! 基因座表（与 `web/loci.js` 严格对应）。
//!
//! Rust 侧只保留「键 + 权重」：权重决定稀有度与经济，键决定校验和。
//! 显示用的中文名、配色、SVG 参数属于前端，不进链。

/// 一个基因座：16 个等位基因的常见度权重。
///
/// `10+ = 普通, 5-9 = 少见, 2-4 = 稀有, 1 = 传说`
#[derive(Clone, Copy)]
pub struct Locus {
    pub key: &'static str,
    pub weights: [u8; 16],
}

pub const LOCI_COUNT: usize = 32;

pub const LOCI: [Locus; LOCI_COUNT] = [
    Locus { key: "body", weights: [13, 12, 10, 11, 8, 8, 6, 7, 12, 11, 11, 10, 10, 3, 4, 3] },
    Locus { key: "coat", weights: [12, 15, 13, 11, 7, 8, 9, 4, 4, 3, 4, 2, 3, 13, 1, 10] },
    Locus { key: "pattern", weights: [15, 14, 7, 12, 8, 6, 3, 11, 10, 5, 5, 4, 2, 3, 2, 1] },
    Locus { key: "belly", weights: [15, 13, 12, 11, 12, 4, 6, 4, 5, 7, 3, 6, 10, 8, 8, 11] },
    Locus { key: "eyes", weights: [14, 12, 7, 3, 8, 2, 6, 7, 13, 12, 3, 5, 13, 10, 1, 1] },
    Locus { key: "eyeShape", weights: [14, 9, 11, 14, 3, 6, 13, 11, 10, 10, 7, 12, 6, 5, 2, 1] },
    Locus { key: "ears", weights: [15, 7, 9, 10, 8, 5, 3, 3, 12, 9, 7, 6, 11, 11, 4, 1] },
    Locus { key: "tail", weights: [15, 11, 12, 10, 6, 2, 3, 12, 7, 3, 11, 6, 13, 14, 9, 1] },
    Locus { key: "chest", weights: [15, 13, 12, 5, 7, 6, 9, 3, 3, 8, 11, 11, 7, 4, 4, 1] },
    Locus { key: "mouth", weights: [14, 12, 8, 11, 15, 12, 11, 10, 10, 10, 8, 10, 13, 6, 7, 4] },
    Locus { key: "whiskers", weights: [15, 13, 13, 12, 7, 7, 11, 11, 11, 12, 3, 6, 3, 4, 10, 2] },
    Locus { key: "nose", weights: [15, 8, 12, 14, 14, 13, 14, 6, 7, 4, 5, 6, 8, 10, 3, 2] },
    Locus { key: "fur", weights: [15, 13, 10, 8, 11, 7, 7, 13, 11, 12, 5, 6, 9, 10, 10, 4] },
    Locus { key: "brow", weights: [16, 12, 11, 11, 11, 9, 11, 8, 5, 7, 6, 11, 12, 12, 10, 10] },
    Locus { key: "blush", weights: [16, 13, 12, 11, 6, 5, 11, 11, 6, 9, 8, 4, 10, 5, 5, 3] },
    Locus { key: "headwear", weights: [16, 10, 7, 2, 8, 6, 11, 6, 4, 10, 12, 8, 9, 7, 2, 1] },
    Locus { key: "neck", weights: [16, 13, 9, 10, 10, 6, 11, 5, 6, 8, 7, 3, 11, 12, 2, 1] },
    Locus { key: "horns", weights: [16, 8, 2, 6, 5, 3, 4, 4, 3, 2, 6, 3, 3, 1, 1, 1] },
    Locus { key: "wings", weights: [16, 8, 5, 4, 5, 2, 3, 3, 2, 4, 6, 3, 1, 2, 1, 1] },
    Locus { key: "halo", weights: [16, 8, 6, 3, 3, 3, 5, 3, 4, 4, 5, 2, 6, 2, 1, 1] },
    Locus { key: "bg", weights: [13, 6, 9, 12, 14, 11, 7, 11, 9, 7, 1, 10, 4, 8, 2, 16] },
    Locus { key: "sparkle", weights: [16, 13, 12, 10, 8, 6, 8, 11, 7, 6, 7, 9, 5, 5, 2, 1] },
    Locus { key: "marking", weights: [16, 7, 8, 10, 10, 9, 11, 12, 11, 11, 6, 10, 12, 13, 2, 2] },
    Locus { key: "pupil", weights: [14, 15, 8, 3, 4, 4, 4, 11, 7, 6, 5, 2, 3, 3, 2, 1] },
    Locus { key: "tongue", weights: [16, 13, 12, 10, 6, 5, 5, 14, 3, 8, 3, 12, 10, 2, 4, 2] },
    Locus { key: "fangs", weights: [16, 12, 11, 10, 8, 6, 6, 5, 11, 3, 3, 3, 3, 1, 13, 2] },
    Locus { key: "socks", weights: [16, 13, 12, 11, 14, 11, 6, 8, 10, 5, 8, 9, 12, 10, 3, 2] },
    Locus { key: "tailTip", weights: [16, 13, 13, 10, 4, 6, 3, 3, 3, 6, 8, 8, 7, 2, 2, 5] },
    Locus { key: "eyelash", weights: [16, 14, 11, 10, 10, 13, 6, 13, 8, 4, 3, 11, 11, 7, 5, 5] },
    Locus { key: "temper", weights: [11, 13, 13, 14, 12, 11, 10, 14, 12, 7, 8, 10, 7, 10, 5, 6] },
    Locus { key: "voice", weights: [15, 12, 10, 11, 14, 7, 13, 11, 11, 10, 9, 6, 7, 12, 12, 5] },
    Locus { key: "aura", weights: [16, 8, 6, 2, 3, 4, 8, 3, 7, 3, 6, 6, 5, 2, 2, 1] },
];

/// 取第 `locus` 个基因座、第 `allele` 个等位基因的权重。
#[inline]
pub fn weight(locus: usize, allele: usize) -> u8 {
    LOCI[locus].weights[allele & 0x0f]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn table_shape() {
        assert_eq!(LOCI.len(), LOCI_COUNT);
        for l in LOCI.iter() {
            assert!(l.weights.iter().all(|w| *w >= 1 && *w <= 16), "权重越界: {}", l.key);
        }
    }
}
