use crate::{Grid, density::Density};

#[inline]
fn turn(p: &[[f32; 3]], i: u32, j: u32, k: u32, u: usize, v: usize) -> f64 {
    let [a, b, c] = [i, j, k].map(|id| p[id as usize].map(f64::from));
    (b[u] - a[u]) * (c[v] - a[v]) - (b[v] - a[v]) * (c[u] - a[u])
}

/// One shared index for each active dual cell. The host duplicates only
/// the normals on glass/free edges, after optimization is complete.
pub(super) struct Mesh {
    pub xyz: Vec<[f32; 3]>,
    pub tri: Vec<[u32; 6]>,
    pub wall: Vec<i8>,
    id: Vec<u32>,
    change: Vec<[[f64; 4]; 3]>,
    vertices: usize,
    quads: usize,
}

impl Mesh {
    pub fn new(g: Grid, cap: usize) -> Self {
        Self {
            xyz: vec![[0.; 3]; cap],
            tri: vec![[0; 6]; cap],
            wall: vec![0; cap],
            id: vec![0; g.len],
            change: vec![[[0.; 4]; 3]; cap],
            vertices: 0,
            quads: 0,
        }
    }
    pub fn extract(&mut self, g: Grid, c: &[f64; 12], rho: &Density, jac: bool) -> bool {
        let [_, sy, sz] = g.s;
        let off = [0, 1, sy, sy + 1, sz, sz + 1, sz + sy, sz + sy + 1];
        let hi = g.n.map(|v| v - g.pad - 1);
        let low = g.pad - 1;
        let f = &rho.field;
        let mut num = 0;
        let mut count = 0;
        let center = g.n.map(|n| (n - 1) as f64 * 0.5);
        let scale = [2. * c[1] / c[5], 2. * c[1] / c[6], 2. * c[1] / c[7]];
        for pos in &rho.band {
            let [i, j, k] = pos.map(usize::from);
            let a = i + sy * j + sz * k;
            let solid = f[a] > 0.;
            if off[1..].iter().all(|o| (f[a + o] > 0.) == solid) {
                continue;
            }
            if num == self.xyz.len() {
                return false;
            }
            self.id[a] = num as u32;
            let ijk = [i, j, k];
            let mut mask = 0;
            for d in 0..3 {
                if ijk[d] == low || ijk[d] == hi[d] {
                    mask |= 1 << d
                }
            }
            let mut sum = [0.; 3];
            let mut deriv = [[0.; 4]; 3];
            let mut n = 0;
            for (u, &delta) in off[..7].iter().enumerate() {
                let l = a + delta;
                let left = f[l] as f64;
                let edge = [u & 1, (u >> 1) & 1, (u >> 2) & 1];
                for d in 0..3 {
                    if (1 << d) & (u | mask) != 0 {
                        continue;
                    }
                    let r = l + g.s[d];
                    let right = f[r] as f64;
                    if (left > 0.) == (right > 0.) {
                        continue;
                    }
                    let w = left / (left - right);
                    if jac {
                        let m = c[1] / (left - right);
                        let upper = m * w * rho.active[r] as f64;
                        let both = m * (1. - w) * rho.active[l] as f64 + upper;
                        let slope = &mut deriv[d];
                        slope[0] += both;
                        for q in 0..3 {
                            slope[1 + q] +=
                                both * ((ijk[q] + edge[q]) as f64 - center[q]) * scale[q];
                        }
                        slope[1 + d] += upper * scale[d];
                    }
                    for q in 0..3 {
                        sum[q] += edge[q] as f64 + if d == q { w } else { 0. }
                    }
                    n += 1;
                }
            }
            if jac {
                if n > 1 {
                    for val in deriv.iter_mut().flatten() {
                        *val /= n as f64
                    }
                }
                self.change[num] = deriv;
            }
            for d in 0..3 {
                let bound = mask & (1 << d) != 0;
                self.xyz[num][d] = if bound {
                    c[2 + d] + if ijk[d] == low { 0. } else { c[5 + d] }
                } else {
                    let fraction = if n == 0 { 0.5 } else { sum[d] / n as f64 };
                    c[8 + d] + (ijk[d] as f64 + fraction) * c[1]
                } as f32;
            }
            for d in 0..3 {
                let bound = mask & (1 << d) != 0;
                if (f[a + g.s[d]] > 0.) == solid {
                    continue;
                }
                if count == self.tri.len() {
                    return false;
                }
                self.wall[count] = if !bound {
                    0
                } else if solid {
                    (d + 1) as i8
                } else {
                    -((d + 1) as i8)
                };
                let u = (d + if solid { 1 } else { 2 }) % 3;
                let v = (d + if solid { 2 } else { 1 }) % 3;
                let start = num as u32;
                let b = self.id[a - g.s[u]];
                let opposite = self.id[a - g.s[u] - g.s[v]];
                let e = self.id[a - g.s[v]];
                // Keep the diagonal inside concave coplanar wall quads.
                // No vertex, boundary edge or free-surface diagonal moves.
                self.tri[count] = if bound
                    && (turn(&self.xyz, start, b, opposite, u, v) <= 0.
                        || turn(&self.xyz, start, opposite, e, u, v) <= 0.)
                {
                    [b, opposite, e, b, e, start]
                } else {
                    [start, b, opposite, start, opposite, e]
                };
                count += 1;
            }
            num += 1;
        }
        self.vertices = num;
        self.quads = count;
        true
    }

    /// Signed tetrahedral moments and their boundary shape derivatives.
    /// On fixed walls, every vertex velocity is tangent to the wall plane.
    pub fn integrate(&self, origin: &[f64; 7], jac: bool, out: &mut [f64; 22]) {
        let mut v = 0.;
        let mut first = [0.; 3];
        let mut j = [[0.; 4]; 4];
        let point = |i: usize| {
            let p = self.xyz[i];
            [
                p[0] as f64 - origin[0],
                p[1] as f64 - origin[1],
                p[2] as f64 - origin[2],
            ]
        };
        for (i, quad) in self.tri[..self.quads].iter().enumerate() {
            for tri in quad.as_chunks::<3>().0 {
                let (a, b, c) = (tri[0] as usize, tri[1] as usize, tri[2] as usize);
                let (p, q, r) = (point(a), point(b), point(c));
                let normal = |a: usize, b: usize| {
                    (q[a] - p[a]) * (r[b] - p[b]) - (q[b] - p[b]) * (r[a] - p[a])
                };
                let (nx, ny, nz) = (normal(1, 2), normal(2, 0), normal(0, 1));
                let h = p[0] * nx + p[1] * ny + p[2] * nz;
                let sum = [p[0] + q[0] + r[0], p[1] + q[1] + r[1], p[2] + q[2] + r[2]];
                v += h;
                for d in 0..3 {
                    first[d] += h * sum[d]
                }
                if !jac || self.wall[i] != 0 {
                    continue;
                }
                let speed = |s: usize, k: usize| {
                    let vel = &self.change[s];
                    vel[0][k] * nx + vel[1][k] * ny + vel[2][k] * nz
                };
                for k in 0..4 {
                    let (u, w, t) = (speed(a, k), speed(b, k), speed(c, k));
                    let total = u + w + t;
                    j[0][k] += total;
                    for d in 0..3 {
                        j[d + 1][k] += sum[d] * total + p[d] * u + q[d] * w + r[d] * t
                    }
                }
            }
        }
        out[0] = v / 6.;
        for d in 0..3 {
            out[d + 1] = if v != 0. {
                first[d] / (4. * v) + origin[d]
            } else {
                0.
            }
        }
        for i in 0..4 {
            for k in 0..4 {
                out[4 + 4 * i + k] = j[i][k] / if i == 0 { 6. } else { 24. }
            }
        }
        out[20] = self.vertices as f64;
        out[21] = (6 * self.quads) as f64;
    }
}
