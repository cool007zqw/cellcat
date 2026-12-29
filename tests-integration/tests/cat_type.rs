//! cat-type 集成测试（创世、转让/锚定、孵化、熔猫、拆分拒绝）

mod common;

use ckb_testtool::ckb_types::{
    bytes::Bytes,
    core::{TransactionBuilder, TransactionView},
    packed::{CellInput, CellOutput},
    prelude::*,
};
use cellcat_gene::{derive, genesis};
use common::{
    assert_rejected, assert_rejected_code, cat_data, cat_data_with_birth, cat_data_with_flags,
    egg_data, genesis_seed_with_header, hatch_seed_with_egg, setup, setup_full, CKB, Env,
    FLAG_COOLDOWN_PENDING,
};

/* ------------------------------ 创世（AUD-02 Commit-Reveal 创世猫蛋） ------------------------------ */

#[test]
fn mint_ok() {
    let mut env = setup();
    let h_commit = env.header(100);
    let h_reveal = env.header(200);
    let egg = env.egg_cell(common::genesis_egg_data(200));
    env.link_cell_to_block(egg.clone(), &h_commit);
    let seed = genesis_seed_with_header(&egg, &h_reveal);
    let dna = genesis(&seed);

    let script = env.cat_script_for(&egg);
    let out = env.cell(1000 * CKB, Some(script));
    let tx = TransactionBuilder::default()
        .input(CellInput::new(egg, 0))
        .output(out)
        .output_data(cat_data_with_birth(&dna, 0, 200, 0, 0, [0u8; 64], 0))
        .header_dep(h_commit.hash())
        .header_dep(h_reveal.hash())
        .build();

    env.verify(tx).expect("创世猫蛋按未来区块头破壳应该通过");
}

#[test]
fn direct_one_step_genesis_ok() {
    let mut env = setup();
    let h_tip = env.header(100);
    // 0-conf：funding Cell 本身无需 link_cell_to_block
    let funding = env.seed_cell(10_000 * CKB, Bytes::new());
    let seed = genesis_seed_with_header(&funding, &h_tip);
    let dna = genesis(&seed);

    let script = env.cat_script_for(&funding);
    let tx = TransactionBuilder::default()
        .input(CellInput::new(funding, 0))
        .output(env.cell(1000 * CKB, Some(script)))
        .output_data(cat_data_with_birth(&dna, 0, 100, 0, 0, [0u8; 64], 0))
        .header_dep(h_tip.hash())
        .build();

    env.verify(tx).expect("0-conf 单步创世直出小猫应该通过");
}

#[test]
fn mint_without_input_header_fails() {
    let mut env = setup();
    let h_commit = env.header(100);
    let h_reveal = env.header(200);
    let egg = env.egg_cell(common::genesis_egg_data(200));
    env.link_cell_to_block(egg.clone(), &h_commit);
    let seed = genesis_seed_with_header(&egg, &h_reveal);
    let dna = genesis(&seed);

    let script = env.cat_script_for(&egg);
    let tx = TransactionBuilder::default()
        .input(CellInput::new(egg, 0))
        .output(env.cell(1000 * CKB, Some(script)))
        .output_data(cat_data_with_birth(&dna, 0, 200, 0, 0, [0u8; 64], 0))
        .header_dep(h_reveal.hash())
        .build();

    assert_rejected_code(&mut env, tx, 14, "缺少创世蛋上链区块头必须拒绝");
}

#[test]
fn mint_with_wrong_dna_fails() {
    let mut env = setup();
    let h_commit = env.header(100);
    let h_reveal = env.header(200);
    let egg = env.egg_cell(common::genesis_egg_data(200));
    env.link_cell_to_block(egg.clone(), &h_commit);
    let script = env.cat_script_for(&egg);
    let out = env.cell(1000 * CKB, Some(script));
    let tx = TransactionBuilder::default()
        .input(CellInput::new(egg, 0))
        .output(out)
        .output_data(cat_data_with_birth(&[7u8; 32], 0, 200, 0, 0, [0u8; 64], 0))
        .header_dep(h_commit.hash())
        .header_dep(h_reveal.hash())
        .build();

    assert_rejected_code(&mut env, tx, 6, "伪造创世基因");
}

#[test]
fn genesis_hatch_with_wrong_birth_height_fails() {
    let mut env = setup();
    let h_commit = env.header(100);
    let h_reveal = env.header(200);
    let egg = env.egg_cell(common::genesis_egg_data(200));
    env.link_cell_to_block(egg.clone(), &h_commit);
    let seed = genesis_seed_with_header(&egg, &h_reveal);
    let dna = genesis(&seed);
    let script = env.cat_script_for(&egg);
    let tx = TransactionBuilder::default()
        .input(CellInput::new(egg, 0))
        .output(env.cell(1000 * CKB, Some(script)))
        .output_data(cat_data_with_birth(&dna, 0, 999_999, 0, 0, [0u8; 64], 0))
        .header_dep(h_commit.hash())
        .header_dep(h_reveal.hash())
        .build();

    assert_rejected_code(&mut env, tx, 15, "AUD-09 创世猫 birth_height 必须等于创世蛋 hatch_height");
}

#[test]
fn mint_enforces_genesis_fee() {
    const GENESIS_FEE: u64 = 200 * CKB;

    // Commit 阶段未付创世领养费 -> 拒绝（FeeNotPaid = 21）
    {
        let mut env = setup_full(8, 100, 6, 10, 0, GENESIS_FEE);
        let funding = env.seed_cell(10_000 * CKB, Bytes::new());
        let script = env.genesis_egg_script_for(&funding);
        let tx = TransactionBuilder::default()
            .input(CellInput::new(funding, 0))
            .output(env.cell(1000 * CKB, Some(script)))
            .output_data(common::genesis_egg_data(200))
            .build();
        assert_rejected_code(&mut env, tx, 21, "未付创世领养费不得埋下创世蛋");
    }

    // Commit 阶段付足创世领养费 -> 通过
    {
        let mut env = setup_full(8, 100, 6, 10, 0, GENESIS_FEE);
        let funding = env.seed_cell(10_000 * CKB, Bytes::new());
        let script = env.genesis_egg_script_for(&funding);
        let treasury = env.treasury.clone();
        let tx = TransactionBuilder::default()
            .input(CellInput::new(funding.clone(), 0))
            .output(env.cell(1000 * CKB, Some(script)))
            .output(CellOutput::new_builder().capacity(GENESIS_FEE).lock(treasury).build())
            .output_data(common::genesis_egg_data(200))
            .output_data(common::genesis_fee_nonce(&funding))
            .build();
        env.verify(tx).expect("Commit 阶段付足创世领养费应该通过");
    }
}

/* ------------------------------ 转让 / 更新 / 冷却锚定 ------------------------------ */

#[test]
fn transfer_keeps_data() {
    let mut env = setup();
    let dna = [0x2au8; 32];
    let cat = env.cat_cell(1, cat_data(&dna, 1, 0, 0, [0u8; 64]));
    let script = env.cat_script(1);
    let out = env.cell(1000 * CKB, Some(script));

    let tx = TransactionBuilder::default()
        .input(CellInput::new(cat, 0))
        .output(out)
        .output_data(cat_data(&dna, 1, 0, 0, [0u8; 64]))
        .build();

    env.verify(tx).expect("转让应该通过");
}

#[test]
fn changing_dna_fails() {
    let mut env = setup();
    let dna = [0x2au8; 32];
    let mut m = dna;
    m[7] = 0xff;
    let cat = env.cat_cell(1, cat_data(&dna, 1, 0, 0, [0u8; 64]));
    let script = env.cat_script(1);
    let out = env.cell(1000 * CKB, Some(script));

    let tx = TransactionBuilder::default()
        .input(CellInput::new(cat, 0))
        .output(out)
        .output_data(cat_data(&m, 1, 0, 0, [0u8; 64]))
        .build();

    assert_rejected(&mut env, tx, "改 DNA");
}

#[test]
fn clearing_cooldown_pending_must_anchor_to_real_block() {
    let mut env = setup(); // cooldown_base = 100
    let dna = [0x2bu8; 32];
    let h_bred = env.header(5000);
    // 模拟上次在块 5000 繁殖完，但攻击者把 cooldown_end 写成很小的 200
    let cat = env.cat_cell(
        1,
        cat_data_with_flags(&dna, 0, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING),
    );
    env.link_cell_to_block(cat.clone(), &h_bred);
    let script = env.cat_script(1);

    // 试图在非繁殖更新时清掉 FLAG_COOLDOWN_PENDING 却不把 cooldown_end 锚定到 5000+100 -> 拒绝
    let bad_tx = TransactionBuilder::default()
        .input(CellInput::new(cat.clone(), 0))
        .output(env.cell(1000 * CKB, Some(script.clone())))
        .output_data(cat_data_with_flags(&dna, 0, 1, 200, [0u8; 64], 0))
        .header_dep(h_bred.hash())
        .build();
    assert_rejected(&mut env, bad_tx, "清 pending 标志但未锚定真实块高冷却");

    // 锚定到 5000 + 100 = 5100 并清掉 pending -> 通过
    let ok_tx = TransactionBuilder::default()
        .input(CellInput::new(cat, 0))
        .output(env.cell(1000 * CKB, Some(script)))
        .output_data(cat_data_with_flags(&dna, 0, 1, 5100, [0u8; 64], 0))
        .header_dep(h_bred.hash())
        .build();
    env.verify(ok_tx).expect("按真实上链块高锚定冷却后清除 pending 应该通过");
}

/* ------------------------------ 孵化 ------------------------------ */

fn hatch_tx(
    env: &mut Env,
    egg_block_num: u64,
    hatch_height: u64,
    header_height: u64,
    tamper: bool,
) -> TransactionView {
    let dna_a = [0x31u8; 32];
    let dna_b = [0x42u8; 32];
    let a = env.seed_cell(1000 * CKB, Bytes::new());
    let b = env.seed_cell(1000 * CKB, Bytes::new());

    let h_egg = env.header(egg_block_num);
    let h_hatch = env.header(header_height);
    let egg = env.egg_cell(egg_data(&dna_a, &dna_b, hatch_height, &a, &b, 0));
    env.link_cell_to_block(egg.clone(), &h_egg);
    let mut seed = hatch_seed_with_egg(&h_hatch, &egg);
    if tamper {
        seed[0] ^= 1;
    }
    let child = derive(&dna_a, &dna_b, &seed);
    let parents = {
        let mut p = [0u8; 64];
        p[..32].copy_from_slice(a.tx_hash().as_slice());
        p[32..].copy_from_slice(b.tx_hash().as_slice());
        p
    };

    let tc = env.cat_script_for(&egg);

    TransactionBuilder::default()
        .input(CellInput::new(egg, 0))
        .output(env.cell(1000 * CKB, Some(tc)))
        .output_data(cat_data_with_birth(&child, 1, hatch_height, 0, 0, parents, 0))
        .header_dep(h_egg.hash())
        .header_dep(h_hatch.hash())
        .build()
}

#[test]
fn hatch_ok() {
    let mut env = setup(); // hatch_delay = 10
    let tx = hatch_tx(&mut env, 100, 200, 200, false);
    env.verify(tx).expect("孵化应该通过");
}

#[test]
fn hatch_with_past_or_too_early_height_fails() {
    let mut env = setup(); // hatch_delay = 10
    // 攻击场景：蛋在块 5000 上链，但攻击者在蛋里填了历史块 150（早已挖出，企图挑基因）
    let past_tx = hatch_tx(&mut env, 5000, 150, 150, false);
    assert_rejected(&mut env, past_tx, "蛋的 hatch_height 指向过去历史块");

    // 蛋在块 5000 上链，但 hatch_height = 5005 < 5000 + 10
    let early_tx = hatch_tx(&mut env, 5000, 5005, 5005, false);
    assert_rejected(&mut env, early_tx, "蛋的 hatch_height 未满足 egg_block + hatch_delay");
}

#[test]
fn hatch_with_wrong_dna_fails() {
    let mut env = setup();
    let tx = hatch_tx(&mut env, 100, 200, 200, true);
    assert_rejected(&mut env, tx, "孵化 DNA 不对");
}

#[test]
fn hatch_without_header_fails() {
    let mut env = setup();
    let dna_a = [0x31u8; 32];
    let dna_b = [0x42u8; 32];
    let a = env.seed_cell(1000 * CKB, Bytes::new());
    let b = env.seed_cell(1000 * CKB, Bytes::new());
    let egg = env.egg_cell(egg_data(&dna_a, &dna_b, 200, &a, &b, 0));
    let tc = env.cat_script_for(&egg);

    let tx = TransactionBuilder::default()
        .input(CellInput::new(egg, 0))
        .output(env.cell(1000 * CKB, Some(tc)))
        .output_data(cat_data(&[0u8; 32], 1, 0, 0, [0u8; 64]))
        .build();

    assert_rejected(&mut env, tx, "没有 header dep");
}

/* ------------------------------ 熔猫 / 拆分 ------------------------------ */

#[test]
fn melt_ok() {
    let mut env = setup();
    let cat = env.cat_cell(1, cat_data(&[0x66u8; 32], 1, 0, 0, [0u8; 64]));
    let tx = TransactionBuilder::default()
        .input(CellInput::new(cat, 0))
        .output(env.cell(1000 * CKB, None))
        .output_data(Bytes::new())
        .build();

    env.verify(tx).expect("熔猫应该通过");
}

#[test]
fn split_into_two_fails() {
    let mut env = setup();
    let dna = [0x55u8; 32];
    let cat = env.cat_cell(1, cat_data(&dna, 1, 0, 0, [0u8; 64]));
    let script = env.cat_script(1);
    let o1 = env.cell(1000 * CKB, Some(script.clone()));
    let o2 = env.cell(1000 * CKB, Some(script));

    let tx = TransactionBuilder::default()
        .input(CellInput::new(cat, 0))
        .output(o1)
        .output(o2)
        .output_data(cat_data(&dna, 1, 0, 0, [0u8; 64]))
        .output_data(cat_data(&dna, 1, 0, 0, [0u8; 64]))
        .build();

    assert_rejected(&mut env, tx, "一只猫拆成两只");
}

/* ------------------------------ v1 迁移 ------------------------------ */

/// 多只旧猫可以同一笔交易迁移：每只新猫都要匹配到自己的旧 input
#[test]
fn migrate_two_cats_in_one_tx_ok() {
    let mut env = setup();
    let dna1 = [0x31u8; 32];
    let dna2 = [0x42u8; 32];
    let c1 = env.old_cat_cell(1, cat_data(&dna1, 1, 0, 0, [0u8; 64]));
    let c2 = env.old_cat_cell(2, cat_data(&dna2, 1, 0, 0, [0u8; 64]));
    // 治理授权 input（lock 与 config 的 migration_lock_hash 一致）
    let gov = env.seed_cell(2000 * CKB, Bytes::new());
    let t1 = env.cat_script_for(&c1);
    let t2 = env.cat_script_for(&c2);

    let tx = TransactionBuilder::default()
        .input(CellInput::new(c1.clone(), 0))
        .input(CellInput::new(c2.clone(), 0))
        .input(CellInput::new(gov.clone(), 0))
        .output(env.cell(1000 * CKB, Some(t1)))
        .output(env.cell(1000 * CKB, Some(t2)))
        .output(env.cell(2000 * CKB, None))
        .output_data(cat_data(&dna1, 1, 0, 0, [0u8; 64]))
        .output_data(cat_data(&dna2, 1, 0, 0, [0u8; 64]))
        .output_data(Bytes::new())
        .build();

    env.verify(tx).expect("两只旧猫同一笔迁移应该通过");
}

/// AUD-07 回归：v2（100 字节 args）旧猫升级迁移到新版 cat-type 必须成功
#[test]
fn migrate_v2_cat_100b_args_ok() {
    let mut env = setup();
    let dna = [0x88u8; 32];
    let old_v2 = env.old_cat_v2_cell(7, cat_data(&dna, 2, 1, 500, [0u8; 64]));
    let gov = env.seed_cell(2000 * CKB, Bytes::new());
    let next_t = env.cat_script_for(&old_v2);

    let tx = TransactionBuilder::default()
        .input(CellInput::new(old_v2, 0))
        .input(CellInput::new(gov, 0))
        .output(env.cell(1000 * CKB, Some(next_t)))
        .output(env.cell(2000 * CKB, None))
        .output_data(cat_data(&dna, 2, 1, 500, [0u8; 64]))
        .output_data(Bytes::new())
        .build();

    env.verify(tx).expect("v2 (100B args) 旧猫迁移应该通过");
}

/* ------------------------------ 0-conf 直出繁育（无冷却） ------------------------------ */

#[test]
fn direct_breed_zero_cooldown_ok() {
    let mut env = common::setup_full(8, 0, 6, 0, 0, 0);
    let h_tip = env.header(150);
    let dna_a = [0x11u8; 32];
    let dna_b = [0x22u8; 32];
    let sa = env.cat_script(1);
    let sb = env.cat_script(2);
    let ca = env.cat_cell(1, cat_data(&dna_a, 0, 0, 0, [0u8; 64]));
    let cb = env.cat_cell(2, cat_data(&dna_b, 0, 0, 0, [0u8; 64]));

    let op_a = common::outpoint_bytes(&ca);
    let op_b = common::outpoint_bytes(&cb);
    let (lo_op, hi_op, lo_pt, dna_lo, dna_hi) = if op_a <= op_b {
        (op_a, op_b, &ca, &dna_a, &dna_b)
    } else {
        (op_b, op_a, &cb, &dna_b, &dna_a)
    };
    let hs = common::header_seed(&h_tip);
    let seed = cat_common::breed_direct_seed_hash(&hs, &lo_op, &hi_op);
    let child_dna = derive(dna_lo, dna_hi, &seed);
    let mut parents = [0u8; 64];
    parents[..32].copy_from_slice(&lo_op[..32]);
    parents[32..].copy_from_slice(&hi_op[..32]);

    let child_script = env.cat_script_for(lo_pt);
    let tx = TransactionBuilder::default()
        .input(CellInput::new(ca, 0))
        .input(CellInput::new(cb, 0))
        .output(env.cell(1000 * CKB, Some(sa)))
        .output(env.cell(1000 * CKB, Some(sb)))
        .output(env.cell(1000 * CKB, Some(child_script)))
        .output_data(cat_data(&dna_a, 0, 1, 0, [0u8; 64]))
        .output_data(cat_data(&dna_b, 0, 1, 0, [0u8; 64]))
        .output_data(cat_data_with_birth(&child_dna, 1, 150, 0, 0, parents, 0))
        .header_dep(h_tip.hash())
        .build();

    env.verify(tx).expect("0-conf 直出繁育（0冷却免 pending flag）应该通过");
}
