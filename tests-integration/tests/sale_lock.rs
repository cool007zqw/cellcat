//! sale-lock 集成测试
//!
//! 场景：卖家把猫挂单 → 买家付款即成交 / 卖家自己撤单。

mod common;

use ckb_testtool::ckb_types::{
    bytes::Bytes,
    core::{ScriptHashType, TransactionBuilder, TransactionView},
    packed::{CellDep, CellInput, CellOutput, OutPoint, Script, ScriptOpt},
    prelude::*,
};
use ckb_testtool::context::Context;

const MAX_CYCLES: u64 = 20_000_000;
const CAT_BIN: &[u8] = include_bytes!("../../target/riscv64imac-unknown-none-elf/release/cat-type");
const SALE_BIN: &[u8] = include_bytes!("../../target/riscv64imac-unknown-none-elf/release/sale-lock");

const CKB: u64 = 100_000_000;
const PRICE: u64 = 500 * CKB;

fn cat_data(dna: &[u8; 32]) -> Bytes {
    let mut d = vec![0u8; 134];
    d[0] = 1;
    d[1..33].copy_from_slice(dna);
    Bytes::from(d)
}

struct Env {
    context: Context,
    cat_code: OutPoint,
    sale_code: OutPoint,
    always: OutPoint,
    seller: Script,
    buyer: Script,
    cat_type: Script,
}

fn setup() -> Env {
    let mut context = Context::default();
    let cat_code = context.deploy_cell(Bytes::from(CAT_BIN.to_vec()));
    let sale_code = context.deploy_cell(Bytes::from(SALE_BIN.to_vec()));
    let always = context.deploy_cell(Bytes::from(ckb_testtool::builtin::ALWAYS_SUCCESS.to_vec()));
    let seller = context.build_script(&always, Bytes::from(vec![1u8; 20])).unwrap();
    let buyer = context.build_script(&always, Bytes::from(vec![2u8; 20])).unwrap();
    let cat_type = context
        .build_script_with_hash_type(&cat_code, ScriptHashType::Data1, Bytes::from(vec![0x11u8; 100]))
        .unwrap();
    Env { context, cat_code, sale_code, always, seller, buyer, cat_type }
}

impl Env {
    /// 挂单 lock：args = [seller_lock_hash 32][price 8 LE]
    fn sale_lock(&mut self, price: u64) -> Script {
        let mut args = Vec::new();
        args.extend_from_slice(self.seller.calc_script_hash().as_slice());
        args.extend_from_slice(&price.to_le_bytes());
        self.context
            .build_script_with_hash_type(&self.sale_code, ScriptHashType::Data1, Bytes::from(args))
            .unwrap()
    }

    fn cell(&self, cap: u64, lock: Script, t: Option<Script>) -> CellOutput {
        CellOutput::new_builder()
            .capacity(cap)
            .lock(lock)
            .type_(ScriptOpt::new_builder().set(t).build())
            .build()
    }

    fn seed(&mut self, cap: u64, lock: Script) -> OutPoint {
        let c = self.cell(cap, lock, None);
        self.context.create_cell(c, Bytes::new())
    }

    fn listed_cat(&mut self) -> OutPoint {
        let lock = self.sale_lock(PRICE);
        let c = self.cell(400 * CKB, lock, Some(self.cat_type.clone()));
        self.context.create_cell(c, cat_data(&[0x2au8; 32]))
    }

    fn verify(&mut self, tx: TransactionView) -> Result<(), String> {
        let dep = |op: &OutPoint| CellDep::new_builder().out_point(op.clone()).build();
        let tx = tx
            .as_advanced_builder()
            .cell_dep(dep(&self.always))
            .cell_dep(dep(&self.cat_code))
            .cell_dep(dep(&self.sale_code))
            .build();
        self.context.verify_tx(&tx, MAX_CYCLES).map(|_| ()).map_err(|e| format!("{e:?}"))
    }
}

fn assert_rejected_code(env: &mut Env, tx: TransactionView, code: i8, why: &str) {
    match env.verify(tx) {
        Ok(()) => panic!("{why}：竟然通过了"),
        Err(e) => {
            assert!(!e.contains("ScriptNotFound"), "{why}：失败原因是缺依赖 -> {e}");
            let needle = format!("error code {code}");
            assert!(e.contains(&needle), "{why}：期望退出码 {code}，实际 -> {e}");
            println!("  ✗ {why} (code {code}) -> {e}");
        }
    }
}

#[test]
fn buy_with_enough_payment() {
    let mut env = setup();
    let cat = env.listed_cat();
    let funding = env.seed(10_000 * CKB, env.buyer.clone());

    let cat_out = env.cell(400 * CKB, env.buyer.clone(), Some(env.cat_type.clone()));
    let pay = env.cell(PRICE, env.seller.clone(), None);

    let tx = TransactionBuilder::default()
        .input(CellInput::new(cat.clone(), 0))
        .input(CellInput::new(funding, 0))
        .output(cat_out)
        .output(pay)
        .output_data(cat_data(&[0x2au8; 32]))
        // 付款必须绑定这笔挂单的域分离 outpoint 摘要（C4/H1/F-07）
        .output_data(common::sale_fee_nonce(&cat))
        .build();

    env.verify(tx).expect("足额付款应该成交");
}

#[test]
fn buy_with_short_payment_fails() {
    let mut env = setup();
    let cat = env.listed_cat();
    let funding = env.seed(10_000 * CKB, env.buyer.clone());

    let cat_out = env.cell(400 * CKB, env.buyer.clone(), Some(env.cat_type.clone()));
    let pay = env.cell(PRICE - 1, env.seller.clone(), None);

    let tx = TransactionBuilder::default()
        .input(CellInput::new(cat.clone(), 0))
        .input(CellInput::new(funding, 0))
        .output(cat_out)
        .output(pay)
        .output_data(cat_data(&[0x2au8; 32]))
        .output_data(common::sale_fee_nonce(&cat))
        .build();

    assert_rejected_code(&mut env, tx, 11, "付款少 1 shannon（携带合法 nonce）");
}

#[test]
fn buy_paying_wrong_address_fails() {
    let mut env = setup();
    let cat = env.listed_cat();
    let funding = env.seed(10_000 * CKB, env.buyer.clone());

    let cat_out = env.cell(400 * CKB, env.buyer.clone(), Some(env.cat_type.clone()));
    // 钱打给了买家自己（即使带合法 nonce 也必须拒绝）
    let pay = env.cell(PRICE, env.buyer.clone(), None);

    let tx = TransactionBuilder::default()
        .input(CellInput::new(cat.clone(), 0))
        .input(CellInput::new(funding, 0))
        .output(cat_out)
        .output(pay)
        .output_data(cat_data(&[0x2au8; 32]))
        .output_data(common::sale_fee_nonce(&cat))
        .build();

    assert_rejected_code(&mut env, tx, 11, "钱没打给卖家（携带合法 nonce）");
}

#[test]
fn seller_can_cancel() {
    let mut env = setup();
    let cat = env.listed_cat();
    let seller_fund = env.seed(1_000 * CKB, env.seller.clone());

    // 撤单：把猫拿回自己 lock 下
    let cat_out = env.cell(400 * CKB, env.seller.clone(), Some(env.cat_type.clone()));

    let tx = TransactionBuilder::default()
        .input(CellInput::new(cat, 0))
        .input(CellInput::new(seller_fund, 0))
        .output(cat_out)
        .output_data(cat_data(&[0x2au8; 32]))
        .build();

    env.verify(tx).expect("卖家撤单应该通过");
}

#[test]
fn owner_cancel_cannot_steal_to_stranger() {
    let mut env = setup();
    let cat = env.listed_cat();
    let seller_fund = env.seed(1_000 * CKB, env.seller.clone());

    // 即使卖家签了其他 input（如结亲共签），也不能把挂单猫无付款转给第三方（F-01 链上防线）
    let stolen = env.cell(1000 * CKB, env.buyer.clone(), Some(env.cat_type.clone()));
    let tx = TransactionBuilder::default()
        .input(CellInput::new(cat, 0))
        .input(CellInput::new(seller_fund, 0))
        .output(stolen)
        .output_data(cat_data(&[0x2au8; 32]))
        .build();

    assert_rejected_code(&mut env, tx, 13, "F-01 owner_signed 不得将挂单猫转给第三方");
}

#[test]
fn owner_cancel_cannot_melt_listed_cat() {
    let mut env = setup();
    let cat = env.listed_cat();
    let seller_fund = env.seed(1_000 * CKB, env.seller.clone());

    // 即使卖家签了其他 input，也不能直接熔掉挂单猫把押金转给第三方（F-01 链上防线）
    let stolen_ckb = env.cell(1000 * CKB, env.buyer.clone(), None);
    let tx = TransactionBuilder::default()
        .input(CellInput::new(cat, 0))
        .input(CellInput::new(seller_fund, 0))
        .output(stolen_ckb)
        .output_data(Bytes::new())
        .build();

    assert_rejected_code(&mut env, tx, 13, "F-01 owner_signed 不得直接熔掉挂单猫");
}

#[test]
fn stranger_cannot_take_without_paying() {
    let mut env = setup();
    let cat = env.listed_cat();
    // 陌生人自己的钱，但不付给卖家
    let stranger_fund = env.seed(10_000 * CKB, env.buyer.clone());

    let cat_out = env.cell(1000 * CKB, env.buyer.clone(), Some(env.cat_type.clone()));

    let tx = TransactionBuilder::default()
        .input(CellInput::new(cat, 0))
        .input(CellInput::new(stranger_fund, 0))
        .output(cat_out)
        .output_data(cat_data(&[0x2au8; 32]))
        .build();

    assert_rejected_code(&mut env, tx, 11, "不付钱直接拿走");
}
