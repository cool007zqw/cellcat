//! 与前端 `web/gene.js` 的一致性测试。
//!
//! 向量由 `node scripts/parity.mjs` 生成到 `fixtures/genes.txt`。
//! 只要 Rust 或 JS 任何一侧改了算法/权重，这个测试就会失败。

use cellcat_gene::{derive, genesis, loci_checksum, Dna, DNA_LEN};

fn hex32(s: &str) -> Dna {
    let s = s.trim().trim_start_matches("0x");
    assert_eq!(s.len(), DNA_LEN * 2, "hex 长度不对: {}", s);
    let mut out = [0u8; DNA_LEN];
    for i in 0..DNA_LEN {
        out[i] = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).expect("非法 hex");
    }
    out
}

#[test]
fn matches_frontend_fixtures() {
    let txt = include_str!("../../../fixtures/genes.txt");
    let (mut derivations, mut births) = (0, 0);

    for (no, raw) in txt.lines().enumerate() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(rest) = line.strip_prefix("# loci ") {
            let want = u32::from_str_radix(rest.trim().trim_start_matches("0x"), 16).expect("校验和格式");
            assert_eq!(want, loci_checksum(), "基因座权重表与 web/loci.js 不一致");
            continue;
        }
        if line.starts_with('#') {
            continue;
        }

        let f: Vec<&str> = line.split_whitespace().collect();
        match f[0] {
            "d" => {
                assert_eq!(f.len(), 5, "第 {} 行格式错误", no + 1);
                let (a, b, seed, want) = (hex32(f[1]), hex32(f[2]), hex32(f[3]), hex32(f[4]));
                assert_eq!(derive(&a, &b, &seed), want, "第 {} 行 derive 结果不一致", no + 1);
                derivations += 1;
            }
            "g" => {
                assert_eq!(f.len(), 3, "第 {} 行格式错误", no + 1);
                let (seed, want) = (hex32(f[1]), hex32(f[2]));
                assert_eq!(genesis(&seed), want, "第 {} 行 genesis 结果不一致", no + 1);
                births += 1;
            }
            other => panic!("第 {} 行未知类型 {}", no + 1, other),
        }
    }

    assert!(derivations >= 60, "向量太少: {}", derivations);
    assert!(births >= 10, "向量太少: {}", births);
}

#[test]
fn derive_is_pure() {
    let a = [0x11u8; 32];
    let b = [0xe7u8; 32];
    let seed = [0x42u8; 32];
    let x = derive(&a, &b, &seed);
    let y = derive(&a, &b, &seed);
    assert_eq!(x, y);
    assert_ne!(x, derive(&b, &a, &seed), "交换双亲应得到不同结果");
}

#[test]
fn every_byte_is_a_valid_locus() {
    let out = derive(&[0xff; 32], &[0x00; 32], &[0x03; 32]);
    for (i, b) in out.iter().enumerate() {
        assert!(b >> 4 <= 15 && b & 0x0f <= 15, "locus {} 越界", i);
    }
}
