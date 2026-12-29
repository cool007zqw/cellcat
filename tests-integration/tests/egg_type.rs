//! egg-type 独立集成测试（含繁育交叉校验、共识 since 冷却、防历史块绕过、防伪造蛋数据）

mod common;

use ckb_testtool::ckb_types::{
    bytes::Bytes,
    core::{TransactionBuilder, TransactionView},
    packed::{CellInput, CellOutput},
    prelude::*,
};
use common::{
    assert_rejected, cat_data, cat_data_with_flags, egg_data, setup, setup_with, CKB, Env,
    FLAG_COOLDOWN_PENDING,
};

fn breed_tx(env: &mut Env, hatch: u64, since_a: u64, since_b: u64) -> TransactionView {
    let dna_a = [0x31u8; 32];
    let dna_b = [0x42u8; 32];
    let a = env.cat_cell(1, cat_data(&dna_a, 0, 0, 0, [0u8; 64]));
    let b = env.cat_cell(2, cat_data(&dna_b, 0, 0, 0, [0u8; 64]));
    let funding = env.seed_cell(10_000 * CKB, Bytes::new());

    let ta = env.cat_script(1);
    let tb = env.cat_script(2);
    let oe = env.egg_script_for(&a, &b);

    TransactionBuilder::default()
        .input(CellInput::new(a.clone(), since_a))
        .input(CellInput::new(b.clone(), since_b))
        .input(CellInput::new(funding, 0))
        .output(env.cell(1000 * CKB, Some(ta)))
        .output(env.cell(1000 * CKB, Some(tb)))
        .output(env.cell(1000 * CKB, Some(oe)))
        .output_data(cat_data_with_flags(&dna_a, 0, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(cat_data_with_flags(&dna_b, 0, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(egg_data(&dna_a, &dna_b, hatch, &a, &b, 0))
        .build()
}

#[test]
fn breed_ok() {
    let mut env = setup();
    let tx = breed_tx(&mut env, 200, 0, 0);
    env.verify(tx).expect("繁育应该通过");
}

#[test]
fn breed_without_incrementing_breed_count_fails() {
    let mut env = setup();
    let dna_a = [0x31u8; 32];
    let dna_b = [0x42u8; 32];
    let a = env.cat_cell(1, cat_data(&dna_a, 0, 0, 0, [0u8; 64]));
    let b = env.cat_cell(2, cat_data(&dna_b, 0, 0, 0, [0u8; 64]));
    let funding = env.seed_cell(10_000 * CKB, Bytes::new());

    let ta = env.cat_script(1);
    let tb = env.cat_script(2);
    let oe = env.egg_script_for(&a, &b);

    // 攻击场景：输入 A, B，输出 A', B' 保持 breed_count = 0 不变 + 产出一枚蛋
    let tx = TransactionBuilder::default()
        .input(CellInput::new(a.clone(), 0))
        .input(CellInput::new(b.clone(), 0))
        .input(CellInput::new(funding, 0))
        .output(env.cell(1000 * CKB, Some(ta)))
        .output(env.cell(1000 * CKB, Some(tb)))
        .output(env.cell(1000 * CKB, Some(oe)))
        .output_data(cat_data_with_flags(&dna_a, 0, 0, 0, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(cat_data_with_flags(&dna_b, 0, 0, 0, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(egg_data(&dna_a, &dna_b, 200, &a, &b, 0))
        .build();

    assert_rejected(&mut env, tx, "繁育不给输出猫 breed_count + 1（无限生蛋攻击）");
}

#[test]
fn breed_while_melting_parent_fails() {
    let mut env = setup();
    let dna_a = [0x31u8; 32];
    let dna_b = [0x42u8; 32];
    let a = env.cat_cell(1, cat_data(&dna_a, 0, 0, 0, [0u8; 64]));
    let b = env.cat_cell(2, cat_data(&dna_b, 0, 0, 0, [0u8; 64]));
    let funding = env.seed_cell(10_000 * CKB, Bytes::new());

    let tb = env.cat_script(2);
    let oe = env.egg_script_for(&a, &b);

    // 攻击场景：繁育时把父猫 A 直接熔掉，不输出 A'
    let tx = TransactionBuilder::default()
        .input(CellInput::new(a.clone(), 0))
        .input(CellInput::new(b.clone(), 0))
        .input(CellInput::new(funding, 0))
        .output(env.cell(1000 * CKB, Some(tb)))
        .output(env.cell(1000 * CKB, Some(oe)))
        .output_data(cat_data_with_flags(&dna_b, 0, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(egg_data(&dna_a, &dna_b, 200, &a, &b, 0))
        .build();

    assert_rejected(&mut env, tx, "繁育时直接熔掉父猫");
}

#[test]
fn breed_without_cooldown_pending_flag_fails() {
    let mut env = setup();
    let dna_a = [0x31u8; 32];
    let dna_b = [0x42u8; 32];
    let a = env.cat_cell(1, cat_data(&dna_a, 0, 0, 0, [0u8; 64]));
    let b = env.cat_cell(2, cat_data(&dna_b, 0, 0, 0, [0u8; 64]));
    let funding = env.seed_cell(10_000 * CKB, Bytes::new());

    let ta = env.cat_script(1);
    let tb = env.cat_script(2);
    let oe = env.egg_script_for(&a, &b);

    // 攻击场景：breed_count +1 但故意不置位 FLAG_COOLDOWN_PENDING
    let tx = TransactionBuilder::default()
        .input(CellInput::new(a.clone(), 0))
        .input(CellInput::new(b.clone(), 0))
        .input(CellInput::new(funding, 0))
        .output(env.cell(1000 * CKB, Some(ta)))
        .output(env.cell(1000 * CKB, Some(tb)))
        .output(env.cell(1000 * CKB, Some(oe)))
        .output_data(cat_data_with_flags(&dna_a, 0, 1, 200, [0u8; 64], 0))
        .output_data(cat_data_with_flags(&dna_b, 0, 1, 200, [0u8; 64], 0))
        .output_data(egg_data(&dna_a, &dna_b, 200, &a, &b, 0))
        .build();

    assert_rejected(&mut env, tx, "繁育未置位 FLAG_COOLDOWN_PENDING");
}

#[test]
fn breed_with_forged_egg_dna_fails() {
    let mut env = setup();
    let dna_a = [0x31u8; 32];
    let dna_b = [0x42u8; 32];
    let forged_dna = [0xFFu8; 32];
    let a = env.cat_cell(1, cat_data(&dna_a, 0, 0, 0, [0u8; 64]));
    let b = env.cat_cell(2, cat_data(&dna_b, 0, 0, 0, [0u8; 64]));
    let funding = env.seed_cell(10_000 * CKB, Bytes::new());

    let ta = env.cat_script(1);
    let tb = env.cat_script(2);
    let oe = env.egg_script_for(&a, &b);

    let tx = TransactionBuilder::default()
        .input(CellInput::new(a.clone(), 0))
        .input(CellInput::new(b.clone(), 0))
        .input(CellInput::new(funding, 0))
        .output(env.cell(1000 * CKB, Some(ta)))
        .output(env.cell(1000 * CKB, Some(tb)))
        .output(env.cell(1000 * CKB, Some(oe)))
        .output_data(cat_data_with_flags(&dna_a, 0, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(cat_data_with_flags(&dna_b, 0, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(egg_data(&forged_dna, &dna_b, 200, &a, &b, 0))
        .build();

    assert_rejected(&mut env, tx, "猫蛋伪造父本 DNA");
}

#[test]
fn breed_with_forged_egg_generation_fails() {
    let mut env = setup();
    let dna_a = [0x31u8; 32];
    let dna_b = [0x42u8; 32];
    let a = env.cat_cell(1, cat_data(&dna_a, 3, 0, 0, [0u8; 64]));
    let b = env.cat_cell(2, cat_data(&dna_b, 1, 0, 0, [0u8; 64]));
    let funding = env.seed_cell(10_000 * CKB, Bytes::new());

    let ta = env.cat_script(1);
    let tb = env.cat_script(2);
    let oe = env.egg_script_for(&a, &b);

    // 双亲最大代数为 3，但蛋里伪造 generation = 0
    let tx = TransactionBuilder::default()
        .input(CellInput::new(a.clone(), 0))
        .input(CellInput::new(b.clone(), 0))
        .input(CellInput::new(funding, 0))
        .output(env.cell(1000 * CKB, Some(ta)))
        .output(env.cell(1000 * CKB, Some(tb)))
        .output(env.cell(1000 * CKB, Some(oe)))
        .output_data(cat_data_with_flags(&dna_a, 3, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(cat_data_with_flags(&dna_b, 1, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(egg_data(&dna_a, &dna_b, 200, &a, &b, 0))
        .build();

    assert_rejected(&mut env, tx, "猫蛋伪造双亲代数");
}

#[test]
fn breed_when_cooldown_active_fails() {
    let mut env = setup();
    let dna_a = [0x31u8; 32];
    let dna_b = [0x42u8; 32];
    let a = env.cat_cell(1, cat_data(&dna_a, 0, 0, 500, [0u8; 64])); // 冷却到 500
    let b = env.cat_cell(2, cat_data(&dna_b, 0, 0, 0, [0u8; 64]));
    let funding = env.seed_cell(10_000 * CKB, Bytes::new());

    let ta = env.cat_script(1);
    let tb = env.cat_script(2);
    let oe = env.egg_script_for(&a, &b);

    // since = 100 < 500 -> 拒绝
    let tx = TransactionBuilder::default()
        .input(CellInput::new(a.clone(), 100))
        .input(CellInput::new(b.clone(), 0))
        .input(CellInput::new(funding, 0))
        .output(env.cell(1000 * CKB, Some(ta)))
        .output(env.cell(1000 * CKB, Some(tb)))
        .output(env.cell(1000 * CKB, Some(oe)))
        .output_data(cat_data_with_flags(&dna_a, 0, 1, 600, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(cat_data_with_flags(&dna_b, 0, 1, 600, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(egg_data(&dna_a, &dna_b, 200, &a, &b, 0))
        .build();

    assert_rejected(&mut env, tx, "冷却中（since < cooldown_end）");
}

#[test]
fn breed_with_relative_since_fails() {
    let mut env = setup();
    // 最高位置 1（relative since）必须被拒，强制绝对区块号
    let relative_since = (1u64 << 63) | 500;
    let tx = breed_tx(&mut env, 200, relative_since, 0);
    assert_rejected(&mut env, tx, "使用非法相对 since");
}

#[test]
fn breed_cannot_bypass_cooldown_via_fake_low_cooldown_end() {
    let mut env = setup(); // cooldown_base = 100
    let dna_a = [0x31u8; 32];
    let dna_b = [0x42u8; 32];

    // 模拟猫 A 在块 5000 刚繁殖过，攻击者把 cooldown_end 故意写成 200
    let h_bred = env.header(5000);
    let a = env.cat_cell(
        1,
        cat_data_with_flags(&dna_a, 0, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING),
    );
    env.link_cell_to_block(a.clone(), &h_bred);
    let b = env.cat_cell(2, cat_data(&dna_b, 0, 0, 0, [0u8; 64]));
    let funding = env.seed_cell(10_000 * CKB, Bytes::new());

    let ta = env.cat_script(1);
    let tb = env.cat_script(2);
    let oe = env.egg_script_for(&a, &b);

    // 攻击者传 since = 300（> 假 cooldown_end 200，但 < 真实 5000 + 100 = 5100）-> 拒绝
    let bad_tx = TransactionBuilder::default()
        .input(CellInput::new(a.clone(), 300))
        .input(CellInput::new(b.clone(), 0))
        .input(CellInput::new(funding.clone(), 0))
        .output(env.cell(1000 * CKB, Some(ta.clone())))
        .output(env.cell(1000 * CKB, Some(tb.clone())))
        .output(env.cell(1000 * CKB, Some(oe.clone())))
        .output_data(cat_data_with_flags(&dna_a, 0, 2, 5200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(cat_data_with_flags(&dna_b, 0, 1, 5200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(egg_data(&dna_a, &dna_b, 5200, &a, &b, 0))
        .header_dep(h_bred.hash())
        .build();
    assert_rejected(&mut env, bad_tx, "企图用假 cooldown_end 绕过真实块高冷却");

    // 老实等到 since = 5100（>= 5000 + 100）-> 通过
    let ok_tx = TransactionBuilder::default()
        .input(CellInput::new(a.clone(), 5100))
        .input(CellInput::new(b.clone(), 0))
        .input(CellInput::new(funding, 0))
        .output(env.cell(1000 * CKB, Some(ta)))
        .output(env.cell(1000 * CKB, Some(tb)))
        .output(env.cell(1000 * CKB, Some(oe)))
        .output_data(cat_data_with_flags(&dna_a, 0, 2, 5200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(cat_data_with_flags(&dna_b, 0, 1, 5200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(egg_data(&dna_a, &dna_b, 5200, &a, &b, 0))
        .header_dep(h_bred.hash())
        .build();
    env.verify(ok_tx).expect("满足真实块高冷却 since 后应该通过");
}

#[test]
fn breed_without_second_cat_fails() {
    let mut env = setup();
    let dna_a = [0x31u8; 32];
    let a = env.cat_cell(1, cat_data(&dna_a, 0, 0, 0, [0u8; 64]));
    let b = env.seed_cell(1000 * CKB, cat_data(&[0x42u8; 32], 0, 0, 0, [0u8; 64]));
    let funding = env.seed_cell(10_000 * CKB, Bytes::new());

    let ta = env.cat_script(1);
    let oe = env.egg_script_for(&a, &b);

    let tx = TransactionBuilder::default()
        .input(CellInput::new(a.clone(), 0))
        .input(CellInput::new(b.clone(), 0))
        .input(CellInput::new(funding, 0))
        .output(env.cell(1000 * CKB, Some(ta)))
        .output(env.cell(1000 * CKB, Some(oe)))
        .output_data(cat_data_with_flags(&dna_a, 0, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(egg_data(&dna_a, &[0x42u8; 32], 200, &a, &b, 0))
        .build();

    assert_rejected(&mut env, tx, "只有一只真猫");
}

#[test]
fn breed_limit_comes_from_config() {
    let mut env = setup_with(2, 100, 6, 10, 0);
    let dna_a = [0x31u8; 32];
    let dna_b = [0x42u8; 32];
    let a = env.cat_cell(1, cat_data(&dna_a, 0, 2, 0, [0u8; 64]));
    let b = env.cat_cell(2, cat_data(&dna_b, 0, 2, 0, [0u8; 64]));
    let funding = env.seed_cell(10_000 * CKB, Bytes::new());
    let ta = env.cat_script(1);
    let tb = env.cat_script(2);
    let oe = env.egg_script_for(&a, &b);

    let tx = TransactionBuilder::default()
        .input(CellInput::new(a.clone(), 0))
        .input(CellInput::new(b.clone(), 0))
        .input(CellInput::new(funding, 0))
        .output(env.cell(1000 * CKB, Some(ta)))
        .output(env.cell(1000 * CKB, Some(tb)))
        .output(env.cell(1000 * CKB, Some(oe)))
        .output_data(cat_data_with_flags(&dna_a, 0, 3, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(cat_data_with_flags(&dna_b, 0, 3, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(egg_data(&dna_a, &dna_b, 200, &a, &b, 0))
        .build();

    assert_rejected(&mut env, tx, "超过 config 的繁殖上限");
}

#[test]
fn breed_fee_is_enforced() {
    const FEE: u64 = 500 * CKB;

    // 不付费 -> 拒绝
    {
        let mut env = setup_with(8, 100, 6, 10, FEE);
        let dna_a = [0x31u8; 32];
        let dna_b = [0x42u8; 32];
        let a = env.cat_cell(1, cat_data(&dna_a, 0, 0, 0, [0u8; 64]));
        let b = env.cat_cell(2, cat_data(&dna_b, 0, 0, 0, [0u8; 64]));
        let funding = env.seed_cell(10_000 * CKB, Bytes::new());
        let ta = env.cat_script(1);
        let tb = env.cat_script(2);
        let oe = env.egg_script_for(&a, &b);

        let tx = TransactionBuilder::default()
            .input(CellInput::new(a.clone(), 0))
            .input(CellInput::new(b.clone(), 0))
            .input(CellInput::new(funding, 0))
            .output(env.cell(1000 * CKB, Some(ta)))
            .output(env.cell(1000 * CKB, Some(tb)))
            .output(env.cell(1000 * CKB, Some(oe)))
            .output_data(cat_data_with_flags(&dna_a, 0, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
            .output_data(cat_data_with_flags(&dna_b, 0, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
            .output_data(egg_data(&dna_a, &dna_b, 200, &a, &b, 0))
            .build();

        assert_rejected(&mut env, tx, "没付繁殖费");
    }

    // 付了 -> 通过
    {
        let mut env = setup_with(8, 100, 6, 10, FEE);
        let dna_a = [0x31u8; 32];
        let dna_b = [0x42u8; 32];
        let a = env.cat_cell(1, cat_data(&dna_a, 0, 0, 0, [0u8; 64]));
        let b = env.cat_cell(2, cat_data(&dna_b, 0, 0, 0, [0u8; 64]));
        let funding = env.seed_cell(10_000 * CKB, Bytes::new());
        let ta = env.cat_script(1);
        let tb = env.cat_script(2);
        let oe = env.egg_script_for(&a, &b);
        let treasury = env.treasury.clone();

        let tx = TransactionBuilder::default()
            .input(CellInput::new(a.clone(), 0))
            .input(CellInput::new(b.clone(), 0))
            .input(CellInput::new(funding, 0))
            .output(env.cell(1000 * CKB, Some(ta)))
            .output(env.cell(1000 * CKB, Some(tb)))
            .output(env.cell(1000 * CKB, Some(oe)))
            .output(CellOutput::new_builder().capacity(FEE).lock(treasury).build())
            .output_data(cat_data_with_flags(&dna_a, 0, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
            .output_data(cat_data_with_flags(&dna_b, 0, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
            .output_data(egg_data(&dna_a, &dna_b, 200, &a, &b, 0))
            .output_data(common::event_bytes(&a, &b))
            .build();

        env.verify(tx).expect("付了繁殖费应该通过");
    }
}

#[test]
fn egg_is_immutable() {
    let mut env = setup();
    let dna_a = [0x31u8; 32];
    let dna_b = [0x42u8; 32];
    let a = env.seed_cell(1000 * CKB, Bytes::new());
    let b = env.seed_cell(1000 * CKB, Bytes::new());
    let egg = env.egg_cell(egg_data(&dna_a, &dna_b, 200, &a, &b, 0));
    let te = env.egg_script();

    let tx = TransactionBuilder::default()
        .input(CellInput::new(egg, 0))
        .output(env.cell(1000 * CKB, Some(te)))
        .output_data(egg_data(&dna_a, &dna_b, 300, &a, &b, 0))
        .build();

    assert_rejected(&mut env, tx, "改猫蛋");
}

/// AUD-07 回归：v2（136 字节 args）旧蛋升级迁移到新版 egg-type 必须成功
#[test]
fn migrate_v2_egg_136b_args_ok() {
    let mut env = setup();
    let dna_a = [0x31u8; 32];
    let dna_b = [0x42u8; 32];
    let pa = env.seed_cell(1000 * CKB, Bytes::new());
    let pb = env.seed_cell(1000 * CKB, Bytes::new());
    let data = egg_data(&dna_a, &dna_b, 200, &pa, &pb, 0);
    let old_v2 = env.old_egg_v2_cell(9, data.clone());
    let gov = env.seed_cell(2000 * CKB, Bytes::new());
    let next_t = env.egg_script_for(&pa, &pb);

    let tx = TransactionBuilder::default()
        .input(CellInput::new(old_v2, 0))
        .input(CellInput::new(gov, 0))
        .output(env.cell(1000 * CKB, Some(next_t)))
        .output(env.cell(2000 * CKB, None))
        .output_data(data)
        .output_data(Bytes::new())
        .build();

    env.verify(tx).expect("v2 (136B args) 旧蛋迁移应该通过");
}

#[test]
fn breed_different_owners_fails() {
    let mut env = setup();
    let dna_a = [0x31u8; 32];
    let dna_b = [0x42u8; 32];
    let a = env.cat_cell(1, cat_data(&dna_a, 0, 0, 0, [0u8; 64]));
    let tb = env.cat_script(2);
    let other_lock = env.lock.clone().as_builder().args(Bytes::from(vec![0x99u8; 20]).pack()).build();
    let b_out = CellOutput::new_builder()
        .capacity(1000 * CKB)
        .lock(other_lock.clone())
        .type_(Some(tb.clone()).pack())
        .build();
    let b = env.context.create_cell(b_out, cat_data(&dna_b, 0, 0, 0, [0u8; 64]));
    let funding = env.seed_cell(10_000 * CKB, Bytes::new());

    let ta = env.cat_script(1);
    let oe = env.egg_script_for(&a, &b);

    let tx = TransactionBuilder::default()
        .input(CellInput::new(a.clone(), 0))
        .input(CellInput::new(b.clone(), 0))
        .input(CellInput::new(funding, 0))
        .output(env.cell(1000 * CKB, Some(ta)))
        .output(CellOutput::new_builder().capacity(1000 * CKB).lock(other_lock).type_(Some(tb).pack()).build())
        .output(env.cell(1000 * CKB, Some(oe)))
        .output_data(cat_data_with_flags(&dna_a, 0, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(cat_data_with_flags(&dna_b, 0, 1, 200, [0u8; 64], FLAG_COOLDOWN_PENDING))
        .output_data(egg_data(&dna_a, &dna_b, 200, &a, &b, 0))
        .build();

    assert_rejected(&mut env, tx, "不同小屋的两只猫不得直接繁育（已移除结亲）");
}
