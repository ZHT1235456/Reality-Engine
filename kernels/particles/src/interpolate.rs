use crate::{Grid, Markers, Three};

/// Add the left/right pair of faces, preserving each lane's scalar order.
#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
#[inline(always)]
fn scatter(a: &mut [f64], i: usize, l: f64, r: f64, w: f64, k: f64) {
    use core::arch::wasm32::*;
    let p = a[i..i + 2].as_mut_ptr().cast::<v128>();
    // SAFETY: the checked range has exactly two f64 lanes; wasm SIMD
    // loads and stores need no additional alignment. No alias is retained.
    unsafe {
        let t = f64x2_mul(f64x2(l, r), f64x2(w, k));
        v128_store(p, f64x2_add(v128_load(p), t));
    }
}
#[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
#[inline(always)]
fn scatter(a: &mut [f64], i: usize, l: f64, r: f64, w: f64, k: f64) {
    a[i] += l * w;
    a[i + 1] += r * k;
}

#[inline(always)]
fn floor(v: f64) -> (isize, f64) {
    let k = v.floor();
    (k as isize, v - k)
}
impl Grid {
    #[inline(always)]
    fn key(&self, i: isize, j: isize, k: isize) -> usize {
        // Two guard cells at each side cover wall stencils. Never access
        // a marker outside the allocated stencil with unchecked indexing.
        (self.first as isize + i + j * self.sy as isize + k * self.sz as isize) as usize
    }
}

pub(super) fn transfer<const DEPTH: usize, const SCATTER: bool>(
    m: &mut Grid,
    p: &mut Markers,
    affine: bool,
    blend: f64,
) {
    let h = m.dx;
    let [ox, oy, oz] = m.lo;
    for d in 0..(DEPTH + 1) {
        let u = &mut m.u[d];
        let weights = &mut m.weight[d];
        let old = &mut m.old[d];
        if SCATTER {
            u.fill(0.0);
            weights.fill(0.0)
        }
        let sx = if d == 0 { 0. } else { 0.5 };
        let sy = if d == 1 { 0. } else { 0.5 };
        let sz = if d == 2 { 0. } else { 0.5 };
        for (index, point) in p.x.as_chunks::<3>().0.iter().enumerate() {
            let r = index * 3 + d;
            let f = 3 * r;
            let (i, fx) = floor((point[0] - ox) / h - sx);
            let (j, fy) = floor((point[1] - oy) / h - sy);
            let (k, fz) = if DEPTH == 1 {
                (0, 0.0)
            } else {
                floor((point[2] - oz) / h - sz)
            };
            let key = (m.first as isize + i + j * m.sy as isize + k * m.sz as isize) as usize;
            let vp = p.v[r];
            let [gx, gy, gz] = if SCATTER && affine {
                [p.g[f] * h, p.g[f + 1] * h, p.g[f + 2] * h]
            } else {
                [0.0; 3]
            };
            let (mut pic, mut orig, mut ux, mut uy, mut uz) = (0., 0., 0., 0., 0.);
            for z in 0..DEPTH {
                let wz = if z == 0 { 1. - fz } else { fz };
                for y in 0..2 {
                    let wy = if y == 0 { 1. - fy } else { fy };
                    let t = key + z * m.sz + y * m.sy;
                    let w = wy * wz;
                    let l = (1. - fx) * w;
                    let r = fx * w;
                    if SCATTER {
                        let val = vp - fx * gx + (y as f64 - fy) * gy + (z as f64 - fz) * gz;
                        scatter(weights, t, l, r, 1., 1.);
                        scatter(u, t, l, r, val, val + gx);
                    } else {
                        let mid = u[t] * (1. - fx) + u[t + 1] * fx;
                        pic += mid * w;
                        orig += l * old[t] + r * old[t + 1];
                        ux += w * (u[t + 1] - u[t]);
                        uy += if y == 0 { -wz } else { wz } * mid;
                        uz += if z == 0 { -wy } else { wy } * mid;
                    }
                }
            }
            if !SCATTER {
                p.v[r] = pic + blend * (vp - orig);
                p.g[f] = ux / h;
                p.g[f + 1] = uy / h;
                p.g[f + 2] = if DEPTH == 1 { 0. } else { uz / h };
                p.advection[r] = pic;
            }
        }
        if SCATTER {
            for (a, &weight) in u.iter_mut().zip(weights.iter()) {
                if weight > 1e-15 {
                    *a /= weight
                }
            }
            old.copy_from_slice(u)
        }
    }
}

pub(super) fn pressure(m: &Grid, p: &mut Markers) {
    let depth = m.dim - 1;
    for (x, out) in p.x.as_chunks::<3>().0.iter().zip(&mut p.pressure) {
        let (i, fx) = floor((x[0] - m.lo[0]) / m.dx - 0.5);
        let (j, fy) = floor((x[1] - m.lo[1]) / m.dx - 0.5);
        let (k, fz) = if depth == 1 {
            (0, 0.)
        } else {
            floor((x[2] - m.lo[2]) / m.dx - 0.5)
        };
        let base = m.key(i, j, k);
        let (mut sum, mut w) = (0.0, 0.0);
        for z in 0..depth {
            let wz = if z == 0 { 1. - fz } else { fz };
            for y in 0..2 {
                let t = base + z * m.sz + y * m.sy;
                let s = wz * if y == 0 { 1. - fy } else { fy };
                if m.kind[t] == 1 {
                    sum += s * (1. - fx) * m.pressure[t];
                    w += s * (1. - fx)
                }
                if m.kind[t + 1] == 1 {
                    sum += s * fx * m.pressure[t + 1];
                    w += s * fx
                }
            }
        }
        *out = if w > 0. { sum / w } else { 0. };
    }
}

/// Mixed quadratic/linear cardinal spline at a point, shared by both stages
/// of the explicit midpoint advection. Quadratic in the normal component.
#[inline(always)]
fn velocity(m: &Grid, point: Three) -> Three {
    let a = (point[0] - m.lo[0]) / m.dx;
    let b = (point[1] - m.lo[1]) / m.dx;
    let c = if m.dim == 2 {
        0.5
    } else {
        (point[2] - m.lo[2]) / m.dx
    };
    let x = a.clamp(0., m.nx as f64);
    let y = b.clamp(0., m.ny as f64);
    let z = c.clamp(0., m.nz as f64);
    let i = (x - 0.5).floor();
    let j = (y - 0.5).floor();
    let k = (z - 0.5).floor();
    let [x, y, z] = [x - i - 0.5, y - j - 0.5, z - k - 0.5];
    let o = m.key(i as isize, j as isize, k as isize);
    let mut out = [0.; 3];
    for (d, u) in out.iter_mut().enumerate().take(m.dim) {
        let v = &m.u[d];
        let (s, a, b, l, r, f) = match d {
            0 => (1, m.sy, m.sz, y, z, x),
            1 => (m.sy, 1, m.sz, x, z, y),
            _ => (m.sz, 1, m.sy, x, y, z),
        };
        let left = (1. - f) * (1. - f);
        let middle = 0.75 - (f - 0.5) * (f - 0.5);
        let mut sum = 0.0;
        for z in 0..(m.dim - 1) {
            for y in 0..2 {
                let q = o + y * a + z * b;
                let w = (if y == 0 { 1. - l } else { l }) * (if z == 0 { 1. - r } else { r });
                sum += w * (v[q] * 0.5 * left + v[q + s] * middle + v[q + 2 * s] * 0.5 * f * f);
            }
        }
        *u = sum;
    }
    out
}

pub(super) fn midpoint(m: &Grid, p: &mut Markers, h: f64) {
    for (point, out) in
        p.x.as_chunks::<3>()
            .0
            .iter()
            .zip(p.advection.as_chunks_mut::<3>().0)
    {
        let a = [point[0], point[1], point[2]];
        let v = velocity(m, a);
        let b = std::array::from_fn(|i| a[i] + 0.5 * h * v[i]);
        out.copy_from_slice(&velocity(m, b));
    }
}
