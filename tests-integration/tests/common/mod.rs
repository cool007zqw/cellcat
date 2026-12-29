#![allow(dead_code)]

use ckb_testtool::ckb_types::{
    bytes::Bytes,
    core::{EpochNumberWithFraction, HeaderBuilder, HeaderView, ScriptHashType, TransactionView},
    packed::{CellDep, CellOutput, OutPoint, Script, ScriptOpt},
    prelude::*,
};
use ckb_testtool::context::Context;
use cellcat_gene::Dna;

pub const MAX_CYCLES: u64 = 20_000_000;
pub const CAT_BIN: &[u8] = include_bytes!("../../../target/riscv64imac-unknown-none-elf/release/cat-type");
pub const EGG_BIN: &[u8] = include_bytes!("../../../target/riscv64imac-unknown-none-elf/release/egg-type");
pub const CONFIG_BIN: &[u8] = include_bytes!("../../../target/riscv64imac-unknown-none-elf/release/config-type");

pub const CKB: u64 = 100_000_000;

pub const CAT_LEN: usize = 134;
pub const EGG_LEN: usize = 147;
pub const CONFIG_EXT_LEN: usize = 256;
pub const FLAG_COOLDOWN_PENDING: u8 = 0x01;

/// 创世基础种子 = tx_hash 的 32 字节，末 4 字节异或 output_index（小端）。
pub fn genesis_seed(op: &OutPoint) -> Dna {
    let mut seed: Dna = op.tx_hash().as_slice().try_into().unwrap();
    let index = u32::from(op.index()) as u64;
    for k in 0..4 {
        seed[28 + k] ^= (index >> (8 * k)) as u8;
    }
    seed
}

/// 创世完整种子 = blake2b_personalized("ckb-default-hash")("cellcat-genesis-v2" || event[36] || block_seed[32])
/// 与 crates/cat-common::genesis_seed_hash 逐字节一致。
pub fn genesis_seed_with_header(op: &OutPoint, h: &HeaderView) -> Dna {
    let ev = outpoint_bytes(op);
    let bs = header_seed(h);
    cat_common::genesis_seed_hash(&ev, &bs)
}

/// 孵化完整种子 = blake2b_personalized("ckb-default-hash")("cellcat-hatch-v2" || header_seed[32] || egg_op[36])
/// 与 crates/cat-common::hatch_seed_hash 逐字节一致。
pub fn hatch_seed_with_egg(h: &HeaderView, egg_op: &OutPoint) -> Dna {
    let hs = header_seed(h);
    let ev = outpoint_bytes(egg_op);
    cat_common::hatch_seed_hash(&hs, &ev)
}

/// 构造 256 字节 ConfigCell v2 数据
pub fn config_data(
    max_breed: u16,
    cooldown_base: u32,
    step: u32,
    hatch_delay: u32,
    breed_fee: u64,
    treasury: [u8; 32],
    genesis_fee: u64,
    cat_ch: [u8; 32],
    egg_ch: [u8; 32],
    migration_lock: [u8; 32],
    old_cat_ch: [u8; 32],
    old_egg_ch: [u8; 32],
    old_cfg_hash: [u8; 32],
) -> Bytes {
    let mut d = vec![0u8; CONFIG_EXT_LEN];
    d[0] = 2;
    d[1..3].copy_from_slice(&max_breed.to_le_bytes());
    d[3..7].copy_from_slice(&cooldown_base.to_le_bytes());
    d[7..11].copy_from_slice(&step.to_le_bytes());
    d[11..19].copy_from_slice(&breed_fee.to_le_bytes());
    d[19..23].copy_from_slice(&hatch_delay.to_le_bytes());
    d[24..56].copy_from_slice(&treasury);
    d[56..64].copy_from_slice(&genesis_fee.to_le_bytes());
    d[64..96].copy_from_slice(&cat_ch);
    d[96..128].copy_from_slice(&egg_ch);
    d[128..160].copy_from_slice(&old_cat_ch);
    d[160..192].copy_from_slice(&old_egg_ch);
    d[192..224].copy_from_slice(&migration_lock);
    d[224..256].copy_from_slice(&old_cfg_hash);
    Bytes::from(d)
}

pub fn cat_data_with_birth(
    dna: &Dna,
    generation: u16,
    birth_height: u64,
    breed: u16,
    cooldown: u64,
    parents: [u8; 64],
    flags: u8,
) -> Bytes {
    let mut d = vec![0u8; CAT_LEN];
    d[0] = 1;
    d[1..33].copy_from_slice(dna);
    d[33..35].copy_from_slice(&generation.to_le_bytes());
    d[35..43].copy_from_slice(&birth_height.to_le_bytes());
    d[43..51].copy_from_slice(&cooldown.to_le_bytes());
    d[51..53].copy_from_slice(&breed.to_le_bytes());
    d[53..117].copy_from_slice(&parents);
    d[117] = flags;
    Bytes::from(d)
}

pub fn cat_data_with_flags(
    dna: &Dna,
    generation: u16,
    breed: u16,
    cooldown: u64,
    parents: [u8; 64],
    flags: u8,
) -> Bytes {
    cat_data_with_birth(dna, generation, 100u64, breed, cooldown, parents, flags)
}

pub fn cat_data(dna: &Dna, generation: u16, breed: u16, cooldown: u64, parents: [u8; 64]) -> Bytes {
    cat_data_with_flags(dna, generation, breed, cooldown, parents, 0)
}

pub fn egg_data(a: &Dna, b: &Dna, hatch: u64, pa: &OutPoint, pb: &OutPoint, generation: u16) -> Bytes {
    let mut d = vec![0u8; EGG_LEN];
    d[0] = 1;
    d[1..33].copy_from_slice(a);
    d[33..65].copy_from_slice(b);
    d[65..73].copy_from_slice(&hatch.to_le_bytes());
    d[73..109].copy_from_slice(&outpoint_bytes(pa));
    d[109..145].copy_from_slice(&outpoint_bytes(pb));
    d[145..147].copy_from_slice(&generation.to_le_bytes());
    Bytes::from(d)
}

/// 创世猫蛋（AUD-02 Commit-Reveal）：双亲 DNA / outpoint / 代数全 0，仅写入目标孵化高度
pub fn genesis_egg_data(hatch: u64) -> Bytes {
    let mut d = vec![0u8; EGG_LEN];
    d[0] = 1;
    d[65..73].copy_from_slice(&hatch.to_le_bytes());
    Bytes::from(d)
}

pub fn outpoint_bytes(op: &OutPoint) -> [u8; 36] {
    let mut out = [0u8; 36];
    out[..32].copy_from_slice(op.tx_hash().as_slice());
    out[32..].copy_from_slice(&u32::from(op.index()).to_le_bytes());
    out
}

/// 创世付款 data：域分离的 outpoint 9 字节摘要
pub fn genesis_fee_nonce(op: &OutPoint) -> Bytes {
    Bytes::from(cat_common::fee_nonce(cat_common::FEE_DOMAIN_GENESIS, &outpoint_bytes(op)).to_vec())
}

/// 挂单付款 data：域分离的 outpoint 9 字节摘要
pub fn sale_fee_nonce(op: &OutPoint) -> Bytes {
    Bytes::from(cat_common::fee_nonce(cat_common::FEE_DOMAIN_SALE, &outpoint_bytes(op)).to_vec())
}

/// 繁育付款 data：双亲 outpoint（严格 36 字节字典序）拼成 72 字节 event 后的域分离 9 字节摘要
pub fn event_bytes(a: &OutPoint, b: &OutPoint) -> Bytes {
    let ba = outpoint_bytes(a);
    let bb = outpoint_bytes(b);
    let (x, y) = if ba <= bb { (ba, bb) } else { (bb, ba) };
    let mut event = Vec::with_capacity(72);
    event.extend_from_slice(&x);
    event.extend_from_slice(&y);
    Bytes::from(cat_common::fee_nonce(cat_common::FEE_DOMAIN_BREED, &event).to_vec())
}

pub struct Env {
    pub context: Context,
    pub cat_code: OutPoint,
    pub egg_code: OutPoint,
    pub cfg_code: OutPoint,
    pub cfg_cell: OutPoint,
    pub cfg_hash: [u8; 32],
    pub always: OutPoint,
    pub cat_ch: [u8; 32],
    pub egg_ch: [u8; 32],
    pub old_cat_code: OutPoint,
    pub old_egg_code: OutPoint,
    pub old_cat_ch: [u8; 32],
    pub old_egg_ch: [u8; 32],
    pub lock: Script,
    pub treasury: Script,
}

pub fn setup_full(
    max_breed: u16,
    cooldown_base: u32,
    step: u32,
    hatch_delay: u32,
    breed_fee: u64,
    genesis_fee: u64,
) -> Env {
    let mut context = Context::default();
    let cat_code = context.deploy_cell(Bytes::from(CAT_BIN.to_vec()));
    let egg_code = context.deploy_cell(Bytes::from(EGG_BIN.to_vec()));
    let cfg_code = context.deploy_cell(Bytes::from(CONFIG_BIN.to_vec()));
    let always = context.deploy_cell(Bytes::from(ckb_testtool::builtin::ALWAYS_SUCCESS.to_vec()));
    // 迁移白名单用的"旧合约"占位代码
    let old_cat_code = context.deploy_cell(Bytes::from(ckb_testtool::builtin::ALWAYS_SUCCESS.to_vec()));
    let old_egg_code = context.deploy_cell(Bytes::from(ckb_testtool::builtin::ALWAYS_SUCCESS.to_vec()));
    let lock = context.build_script(&always, Bytes::from(vec![1u8; 20])).expect("lock");

    let cat_probe = context
        .build_script_with_hash_type(&cat_code, ScriptHashType::Data1, Bytes::from(vec![0u8; 96]))
        .unwrap();
    let egg_probe = context
        .build_script_with_hash_type(&egg_code, ScriptHashType::Data1, Bytes::from(vec![0u8; 96]))
        .unwrap();
    let mut cat_ch = [0u8; 32];
    let mut egg_ch = [0u8; 32];
    cat_ch.copy_from_slice(cat_probe.code_hash().as_slice());
    egg_ch.copy_from_slice(egg_probe.code_hash().as_slice());
    let old_cat_probe = context
        .build_script_with_hash_type(&old_cat_code, ScriptHashType::Data1, Bytes::from(vec![0u8; 96]))
        .unwrap();
    let old_egg_probe = context
        .build_script_with_hash_type(&old_egg_code, ScriptHashType::Data1, Bytes::from(vec![0u8; 96]))
        .unwrap();
    let mut old_cat_ch = [0u8; 32];
    let mut old_egg_ch = [0u8; 32];
    old_cat_ch.copy_from_slice(old_cat_probe.code_hash().as_slice());
    old_egg_ch.copy_from_slice(old_egg_probe.code_hash().as_slice());

    // FINDING 1 修复：规范 ConfigCell 的 Type ID 是链上锚点，测试必须与之一致，
    // 否则 cat-common::is_canonical_config_cell 会拒绝（测试直接建 Cell，不走 config-type 创建校验）。
    let mut cfg_args = cat_common::CONFIG_TYPE_ID.to_vec();
    cfg_args.extend_from_slice(lock.calc_script_hash().as_slice());
    let cfg_script = context
        .build_script_with_hash_type(&cfg_code, ScriptHashType::Data1, Bytes::from(cfg_args))
        .unwrap();
    let mut cfg_hash = [0u8; 32];
    cfg_hash.copy_from_slice(cfg_script.calc_script_hash().as_slice());

    let cfg_cell_out = CellOutput::new_builder()
        .capacity(200 * CKB)
        .lock(lock.clone())
        .type_(ScriptOpt::new_builder().set(Some(cfg_script)).build())
        .build();
    let treasury = context.build_script(&always, Bytes::from(vec![9u8; 20])).unwrap();
    let mut treasury_hash = [0u8; 32];
    treasury_hash.copy_from_slice(treasury.calc_script_hash().as_slice());
    let mut gov_hash = [0u8; 32];
    gov_hash.copy_from_slice(lock.calc_script_hash().as_slice());
    let cfg_cell = context.create_cell(
        cfg_cell_out,
        config_data(
            max_breed,
            cooldown_base,
            step,
            hatch_delay,
            breed_fee,
            treasury_hash,
            genesis_fee,
            cat_ch,
            egg_ch,
            gov_hash,
            old_cat_ch,
            old_egg_ch,
            cfg_hash,
        ),
    );

    Env {
        context,
        cat_code,
        egg_code,
        cfg_code,
        cfg_cell,
        cfg_hash,
        always,
        cat_ch,
        egg_ch,
        old_cat_code,
        old_egg_code,
        old_cat_ch,
        old_egg_ch,
        lock,
        treasury,
    }
}

pub fn setup_with(max_breed: u16, cooldown_base: u32, step: u32, hatch_delay: u32, breed_fee: u64) -> Env {
    setup_full(max_breed, cooldown_base, step, hatch_delay, breed_fee, 0)
}

pub fn setup() -> Env {
    setup_with(8, 100, 6, 10, 0)
}

impl Env {
    /// 仅用于 update/transfer 测试：event id 不会被校验
    pub fn cat_script(&mut self, id: u8) -> Script {
        let mut args = vec![id; 36];
        args.extend_from_slice(&self.egg_ch);
        args.extend_from_slice(&self.cfg_hash);
        self.context
            .build_script_with_hash_type(&self.cat_code, ScriptHashType::Data1, Bytes::from(args))
            .expect("cat script")
    }

    /// 出生/迁移/孵化测试：event id 必须等于被消费的 outpoint
    pub fn cat_script_for(&mut self, event: &OutPoint) -> Script {
        let mut args = Vec::with_capacity(100);
        args.extend_from_slice(event.tx_hash().as_slice());
        args.extend_from_slice(&event.index().as_slice()[..4]);
        args.extend_from_slice(&self.egg_ch);
        args.extend_from_slice(&self.cfg_hash);
        self.context
            .build_script_with_hash_type(&self.cat_code, ScriptHashType::Data1, Bytes::from(args))
            .expect("cat script")
    }

    /// v1 旧猫脚本（args 96 字节，第二截指向旧蛋 code hash）
    pub fn old_cat_script(&mut self, id: u8) -> Script {
        let mut args = vec![id; 32];
        args.extend_from_slice(&self.old_egg_ch);
        args.extend_from_slice(&self.cfg_hash);
        self.context
            .build_script_with_hash_type(&self.old_cat_code, ScriptHashType::Data1, Bytes::from(args))
            .expect("old cat script")
    }

    pub fn old_cat_cell(&mut self, id: u8, data: Bytes) -> OutPoint {
        let t = self.old_cat_script(id);
        let c = self.cell(1000 * CKB, Some(t));
        self.context.create_cell(c, data)
    }

    /// v2 旧猫脚本（100B args：[event 36][old_egg 32][cfg 32]，用于验证 v2->v2.1 迁移）
    pub fn old_cat_v2_cell(&mut self, id: u8, data: Bytes) -> OutPoint {
        let mut args = vec![id; 36];
        args.extend_from_slice(&self.old_egg_ch);
        args.extend_from_slice(&self.cfg_hash);
        let t = self
            .context
            .build_script_with_hash_type(&self.old_cat_code, ScriptHashType::Data1, Bytes::from(args))
            .expect("old cat v2 script");
        let c = self.cell(1000 * CKB, Some(t));
        self.context.create_cell(c, data)
    }

    /// v2 旧蛋脚本（136B args：[event 72][old_cat 32][cfg 32]，用于验证 v2->v2.1 迁移）
    pub fn old_egg_v2_cell(&mut self, id: u8, data: Bytes) -> OutPoint {
        let mut args = vec![id; 72];
        args.extend_from_slice(&self.old_cat_ch);
        args.extend_from_slice(&self.cfg_hash);
        let t = self
            .context
            .build_script_with_hash_type(&self.old_egg_code, ScriptHashType::Data1, Bytes::from(args))
            .expect("old egg v2 script");
        let c = self.cell(1000 * CKB, Some(t));
        self.context.create_cell(c, data)
    }

    /// 仅用于消费蛋的测试：args 后缀必须合规，event id 不校验
    pub fn egg_script(&mut self) -> Script {
        let mut args = vec![0xEEu8; 72];
        args.extend_from_slice(&self.cat_ch);
        args.extend_from_slice(&self.cfg_hash);
        self.context
            .build_script_with_hash_type(&self.egg_code, ScriptHashType::Data1, Bytes::from(args))
            .expect("egg script")
    }

    /// 创世猫蛋脚本：event id = [first_input 36B][0x00 * 36]
    pub fn genesis_egg_script_for(&mut self, first_input: &OutPoint) -> Script {
        let mut args = Vec::with_capacity(136);
        args.extend_from_slice(&outpoint_bytes(first_input));
        args.extend_from_slice(&[0u8; 36]);
        args.extend_from_slice(&self.cat_ch);
        args.extend_from_slice(&self.cfg_hash);
        self.context
            .build_script_with_hash_type(&self.egg_code, ScriptHashType::Data1, Bytes::from(args))
            .expect("genesis egg script")
    }

    /// 繁育测试：event id = 双亲 outpoint（严格 36 字节字典序）
    pub fn egg_script_for(&mut self, a: &OutPoint, b: &OutPoint) -> Script {
        let ba = outpoint_bytes(a);
        let bb = outpoint_bytes(b);
        let (x, y) = if ba <= bb { (ba, bb) } else { (bb, ba) };
        let mut args = Vec::with_capacity(136);
        args.extend_from_slice(&x);
        args.extend_from_slice(&y);
        args.extend_from_slice(&self.cat_ch);
        args.extend_from_slice(&self.cfg_hash);
        self.context
            .build_script_with_hash_type(&self.egg_code, ScriptHashType::Data1, Bytes::from(args))
            .expect("egg script")
    }

    pub fn cell(&self, cap: u64, cell_type: Option<Script>) -> CellOutput {
        CellOutput::new_builder()
            .capacity(cap)
            .lock(self.lock.clone())
            .type_(ScriptOpt::new_builder().set(cell_type).build())
            .build()
    }

    pub fn seed_cell(&mut self, cap: u64, data: Bytes) -> OutPoint {
        let c = self.cell(cap, None);
        self.context.create_cell(c, data)
    }

    pub fn cat_cell(&mut self, id: u8, data: Bytes) -> OutPoint {
        let t = self.cat_script(id);
        let c = self.cell(1000 * CKB, Some(t));
        self.context.create_cell(c, data)
    }

    pub fn egg_cell(&mut self, data: Bytes) -> OutPoint {
        let t = self.egg_script();
        let c = self.cell(1000 * CKB, Some(t));
        self.context.create_cell(c, data)
    }

    pub fn header(&mut self, number: u64) -> HeaderView {
        let epoch = EpochNumberWithFraction::new(number / 1000, number % 1000, 1000);
        let h = HeaderBuilder::default()
            .number(number)
            .epoch(epoch.pack())
            .build();
        self.context.insert_header(h.clone());
        h
    }

    pub fn link_cell_to_block(&mut self, out_point: OutPoint, header: &HeaderView) {
        self.context.link_cell_with_block(out_point, header.hash(), 0);
    }

    pub fn verify(&mut self, tx: TransactionView) -> Result<(), String> {
        let dep = |op: &OutPoint| CellDep::new_builder().out_point(op.clone()).build();
        let tx = tx
            .as_advanced_builder()
            .cell_dep(dep(&self.always))
            .cell_dep(dep(&self.cat_code))
            .cell_dep(dep(&self.egg_code))
            .cell_dep(dep(&self.cfg_code))
            .cell_dep(dep(&self.cfg_cell))
            .cell_dep(dep(&self.old_cat_code))
            .cell_dep(dep(&self.old_egg_code))
            .build();
        self.context.verify_tx(&tx, MAX_CYCLES).map(|_| ()).map_err(|e| format!("{e:?}"))
    }
}

pub fn assert_rejected(env: &mut Env, tx: TransactionView, why: &str) {
    match env.verify(tx) {
        Ok(()) => panic!("{why}：竟然通过了"),
        Err(e) => {
            assert!(!e.contains("ScriptNotFound"), "{why}：失败原因是缺依赖 -> {e}");
            println!("  ✗ {why} -> {e}");
        }
    }
}

/// 断言交易必须以精确的合约退出码被拒绝，防止测例在无关错误处提前失败造成「假绿」。
pub fn assert_rejected_code(env: &mut Env, tx: TransactionView, expected_code: i8, why: &str) {
    match env.verify(tx) {
        Ok(()) => panic!("{why}：竟然通过了"),
        Err(e) => {
            assert!(!e.contains("ScriptNotFound"), "{why}：失败原因是缺依赖 -> {e}");
            let needle = format!("error code {expected_code}");
            assert!(
                e.contains(&needle),
                "{why}：期望退出码 {expected_code}，实际错误 -> {e}"
            );
            println!("  ✗ {why} (code {expected_code}) -> {e}");
        }
    }
}

pub fn header_seed(h: &HeaderView) -> Dna {
    let hdata = h.data();
    let hb = hdata.as_slice();
    let mut seed: Dna = [0u8; 32];
    for k in 0..32 {
        seed[k] = hb[32 + k] ^ hb[192 + (k % 16)];
    }
    seed
}
