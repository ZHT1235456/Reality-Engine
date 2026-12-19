//! MUSCL-Hancock predictor with free-surface limiting and a piecewise
//! constant bed. At wet/dry interfaces use the underlying first order flux.
use super::{Cell, G, Rate};

#[inline]
fn slope(a: f64, b: f64, c: f64) -> f64 {
    let l = b - a;
    let r = c - b;
    if l * r <= 0. {
        return 0.;
    }
    let limit = (1.4 * l.abs().min(r.abs())).min(0.5 * (l + r).abs());
    0.5 * limit.copysign(l)
}

#[derive(Default, Clone, Copy)]
struct D {
    h: f64,
    u: f64,
    v: f64,
    eta: f64,
}
#[inline]
fn delta(a: Cell, b: Cell, c: Cell) -> D {
    if a.h.min(b.h).min(c.h) < 0.001 {
        return D::default();
    }
    D {
        h: slope(a.h, b.h, c.h),
        u: slope(a.u, b.u, c.u),
        v: slope(a.v, b.v, c.v),
        eta: slope(a.eta(), b.eta(), c.eta()),
    }
}

#[inline]
fn face(c: Cell, d: D, t: f64) -> Cell {
    Cell {
        h: c.h + t * d.eta,
        u: c.u + t * d.u,
        v: c.v + t * d.v,
        ..c
    }
}

pub fn predict(
    q: &[Cell],
    faces: &mut [[Cell; 4]],
    rates: &mut [Rate],
    n: usize,
    rows: usize,
    ratio: f64,
) {
    for j in 0..rows {
        for i in 0..n {
            let k = i + n * j;
            let c = q[k];
            if c.h <= 0.001 {
                faces[k] = [c; 4];
                continue;
            }
            let x = if i == 0 || i + 1 == n {
                D::default()
            } else {
                delta(q[k - 1], c, q[k + 1])
            };
            let z = if j == 0 || j + 1 == rows {
                D::default()
            } else {
                delta(q[k - n], c, q[k + n])
            };
            let h = c.h - ratio * (c.h * (x.u + z.v) + c.u * x.h + c.v * z.h);
            if h - x.eta.abs().max(z.eta.abs()) < 0.5 * c.h || h > 1.5 * c.h {
                faces[k] = [c; 4];
                continue;
            }
            let mid = Cell {
                h,
                u: c.u - ratio * (c.u * x.u + c.v * z.u + G * x.eta),
                v: c.v - ratio * (c.u * x.v + c.v * z.v + G * z.eta),
                ..c
            };
            // Per-face hydrostatic compensation subtracts the local
            // pressure. Restore the within-cell gradient for the two
            // distinct surface states; it vanishes for a lake at rest.
            rates[k].x = -2. * G * h * x.eta;
            rates[k].z = -2. * G * h * z.eta;
            faces[k] = [
                face(mid, x, -1.),
                face(mid, x, 1.),
                face(mid, z, -1.),
                face(mid, z, 1.),
            ];
        }
    }
}
