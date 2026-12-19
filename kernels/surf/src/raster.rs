//! SIMD scatter for the display grid only. The dynamics, the shore boundary
//! and the verification probes use FP64 analytic samples in the worker.
use std::arch::wasm32::*;
use std::cell::RefCell;
use std::f32::consts::{FRAC_1_PI, LN_2, LOG2_E, PI};

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Packet {
    x: f32,
    z: f32,
    u: f32,
    v: f32,
    ex: f32,
    ez: f32,
    inv_l2: f32,
    inv_b2: f32,
    height: f32,
    foam: f32,
    k: f32,
    phase: f32,
    speed: f32,
}
struct Surface {
    n: usize,
    x: Vec<f32>,
    z: Vec<f32>,
    packets: Vec<Packet>,
    level: Vec<f32>,
    foam: Vec<f32>,
    jet_x: Vec<f32>,
    jet_z: Vec<f32>,
}
thread_local! {
    static RASTER:RefCell<Option<Surface>>=const{RefCell::new(None)};
}
#[unsafe(no_mangle)]
pub extern "C" fn raster_create(n: usize, count: usize) -> u32 {
    if !(2..=1024).contains(&n) || !(1..=10000).contains(&count) {
        return 0;
    }
    RASTER.with(|d| {
        *d.borrow_mut() = Some(Surface {
            n,
            x: vec![1e4; n + 3],
            z: vec![0.; n],
            packets: vec![Packet::default(); count],
            level: vec![0.; n * n + 3],
            foam: vec![0.; n * n + 3],
            jet_x: vec![0.; n * n + 3],
            jet_z: vec![0.; n * n + 3],
        })
    });
    1
}
#[unsafe(no_mangle)]
pub extern "C" fn raster_field(id: usize) -> usize {
    RASTER.with(|d| {
        let mut binding = d.borrow_mut();
        let Some(s) = binding.as_mut() else { return 0 };
        match id {
            0 => s.x.as_mut_ptr() as usize,
            1 => s.z.as_mut_ptr() as usize,
            2 => s.packets.as_mut_ptr() as usize,
            3 => s.level.as_mut_ptr() as usize,
            4 => s.foam.as_mut_ptr() as usize,
            5 => s.jet_x.as_mut_ptr() as usize,
            6 => s.jet_z.as_mut_ptr() as usize,
            _ => 0,
        }
    })
}

#[inline(always)]
fn axpy(a: f32, b: v128, c: v128) -> v128 {
    f32x4_add(f32x4_mul(f32x4_splat(a), b), c)
}
#[inline(always)]
fn m(a: v128, b: f32) -> v128 {
    f32x4_mul(a, f32x4_splat(b))
}
#[inline(always)]
fn bell(q: v128) -> v128 {
    // exp(-q/2) = 2^j exp(r), |r| <= log(2)/2. Evaluate through r^5.
    let active = f32x4_le(q, f32x4_splat(12.25));
    let a = m(v128_and(q, active), -0.5);
    let j = f32x4_nearest(m(a, LOG2_E));
    let r = axpy(-LN_2, j, a);
    let pow = i32x4_shl(i32x4_add(i32x4_splat(127), i32x4_trunc_sat_f32x4(j)), 23);
    let mut p = axpy(1. / 120., r, f32x4_splat(1. / 24.));
    for c in [1. / 6., 0.5, 1., 1.] {
        p = f32x4_add(f32x4_mul(p, r), f32x4_splat(c));
    }
    v128_and(active, f32x4_mul(p, pow))
}

#[inline(always)]
fn cosine(phase: v128) -> v128 {
    let j = f32x4_nearest(m(phase, FRAC_1_PI));
    let sign = i32x4_shl(i32x4_trunc_sat_f32x4(j), 31);
    let a = axpy(-PI, j, phase);
    let q = f32x4_mul(a, a);
    let mut p = axpy(-1. / 3628800., q, f32x4_splat(1. / 40320.));
    for c in [-1. / 720., 1. / 24., -0.5, 1.] {
        p = f32x4_add(f32x4_mul(p, q), f32x4_splat(c));
    }
    v128_xor(sign, p)
}
#[inline(always)]
fn accumulate(a: &mut [f32], i: usize, b: v128) {
    // A complete slice proves that all four f32 lanes are in this allocation;
    // the WASM unaligned access intrinsics impose no alignment requirements.
    let ptr = a[i..i + 4].as_mut_ptr().cast::<v128>();
    unsafe { v128_store(ptr, f32x4_add(v128_load(ptr), b)) }
}
impl Surface {
    fn render(&mut self, count: usize, diagnostic: bool) {
        self.level.fill(0.);
        self.foam.fill(0.);
        if diagnostic {
            self.jet_x.fill(0.);
            self.jet_z.fill(0.)
        }
        for a in &self.packets[..count] {
            let left = self.x[..self.n].partition_point(|x| *x < a.x - a.ex);
            let right = self.x[..self.n].partition_point(|x| *x < a.x + a.ex);
            if left >= right {
                continue;
            }
            let first = self.z.partition_point(|z| *z < a.z - a.ez);
            let end = self.z.partition_point(|z| *z < a.z + a.ez);
            for j in first..end {
                let dz = self.z[j] - a.z;
                let l0 = f32x4_splat(dz * a.v);
                let b0 = f32x4_splat(dz * a.u);
                for i in (left..right).step_by(4) {
                    let id = j * self.n + i;
                    // x has three extra finite entries, outside every packet.
                    let x = &self.x[i..i + 4];
                    let dx = f32x4_sub(unsafe { v128_load(x.as_ptr().cast()) }, f32x4_splat(a.x));
                    let l = axpy(a.u, dx, l0);
                    let b = axpy(-a.v, dx, b0);
                    let q = f32x4_add(m(f32x4_mul(l, l), a.inv_l2), m(f32x4_mul(b, b), a.inv_b2));
                    let w = bell(q);
                    if a.k == 0. {
                        accumulate(&mut self.level, id, m(w, a.height));
                        accumulate(&mut self.foam, id, m(w, a.foam));
                        if diagnostic {
                            accumulate(&mut self.jet_x, id, m(w, a.u * a.speed));
                            accumulate(&mut self.jet_z, id, m(w, a.v * a.speed));
                        }
                    } else {
                        let c = cosine(axpy(a.k, l, f32x4_splat(a.phase)));
                        let v = f32x4_mul(w, c);
                        accumulate(&mut self.level, id, m(v, a.height));
                        accumulate(&mut self.foam, id, m(f32x4_max(v, f32x4_splat(0.)), a.foam));
                    }
                }
            }
        }
    }
}
#[unsafe(no_mangle)]
pub extern "C" fn raster(count: usize, diagnostic: u32) -> u32 {
    RASTER.with(|d| {
        let mut binding = d.borrow_mut();
        let Some(s) = binding.as_mut() else { return 0 };
        if count > s.packets.len() {
            return 0;
        }
        s.render(count, diagnostic != 0);
        1
    })
}
