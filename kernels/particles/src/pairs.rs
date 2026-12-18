use crate::{Grid, Markers, Three};

#[derive(Clone, Copy)]
struct Envelope {
    min: Three,
    max: Three,
}
impl Envelope {
    #[inline(always)]
    fn expand(&mut self, v: Three) {
        for (k, x) in v.into_iter().enumerate() {
            if x < self.min[k] {
                self.min[k] = x
            }
            if x > self.max[k] {
                self.max[k] = x
            }
        }
    }
    /// A linked sample may move outside its original bin. Only the
    /// monotonically expanding envelope, not the bin, bounds its position.
    #[inline(always)]
    fn far(&self, v: Three, d: f64) -> bool {
        (v[0] + d < self.min[0])
            || (v[0] - d > self.max[0])
            || (v[1] + d < self.min[1])
            || (v[1] - d > self.max[1])
            || (v[2] + d < self.min[2])
            || (v[2] - d > self.max[2])
    }
}

pub(crate) struct Bins {
    lo: Three,
    hi: Three,
    inv: f64,
    sy: usize,
    sz: usize,
    depth: usize,
    head: Vec<usize>,
    link: Vec<usize>,
    bounds: Vec<Envelope>,
}

#[inline(always)]
fn limit(lo: f64, hi: f64, a: f64, b: f64, d: f64) -> f64 {
    if d > 0.0 {
        (hi - a).min(b - lo) / d
    } else if d < 0.0 {
        (a - lo).min(hi - b) / -d
    } else {
        f64::INFINITY
    }
}

impl Bins {
    pub fn new(g: &Grid, count: usize) -> Self {
        let sy = g.nx + 2;
        let sz = sy * (g.ny + 2);
        let cells = sz * (g.nz + 2);
        let size = [g.nx, g.ny, g.nz];
        Self {
            sy,
            sz,
            depth: if g.dim == 2 { 0 } else { sz },
            lo: std::array::from_fn(|k| g.lo[k] + g.dx * 0.99e-6),
            hi: std::array::from_fn(|k| g.lo[k] + g.dx * (size[k] as f64 - 0.99e-6)),
            inv: 1.0 / g.dx,
            head: vec![0; cells],
            link: vec![0; count],
            bounds: vec![
                Envelope {
                    min: [0.; 3],
                    max: [0.; 3]
                };
                cells
            ],
        }
    }
    pub fn apply(
        &mut self,
        p: &mut Markers,
        mass: f64,
        radius: f64,
        relax: f64,
        prune: bool,
    ) -> [f64; 8] {
        if prune {
            self.remap::<true>(p, mass, radius, relax)
        } else {
            self.remap::<false>(p, mass, radius, relax)
        }
    }
    /// Preserve TypeScript visit order so remapping remains reproducible.
    /// An index of zero means empty, all other indices are biased by one.
    fn remap<const FILTER: bool>(
        &mut self,
        p: &mut Markers,
        mass: f64,
        radius: f64,
        relax: f64,
    ) -> [f64; 8] {
        let r2 = radius * radius;
        let (mut loss, mut total, mut maximum) = (0., 0., 0.0_f64);
        let (mut count, mut checks, mut skips) = (0_u64, 0_u64, 0_u64);
        let (sy, sz, depth) = (self.sy, self.sz, self.depth);
        let (lo, hi, inv) = (self.lo, self.hi, self.inv);
        self.head.fill(0);
        let x = &mut p.x;
        let v = &mut p.v;
        for i in 0..self.link.len() {
            let j = 3 * i;
            let mut a = [x[j], x[j + 1], x[j + 2]];
            let mut va = [v[j], v[j + 1], v[j + 2]];
            let ix = ((a[0] - lo[0]) * inv).floor() as usize;
            let iy = ((a[1] - lo[1]) * inv).floor() as usize;
            let iz = ((a[2] - lo[2]) * inv).floor() as usize;
            let cell = 1 + sy + sz + ix + sy * iy + sz * iz;
            for layer in 0..=if depth == 0 { 0 } else { 2 } {
                let start = cell - depth + layer * sz - sy;
                for row in 0..3 {
                    let y = start + row * sy;
                    for c in y - 1..=y + 1 {
                        let mut item = self.head[c];
                        if item == 0 {
                            continue;
                        }
                        if FILTER && self.bounds[c].far(a, radius) {
                            skips += 1;
                            continue;
                        }
                        while item != 0 {
                            let q = (item - 1) * 3;
                            item = self.link[item - 1];
                            checks += 1;
                            let ax = a[0] - x[q];
                            let ay = a[1] - x[q + 1];
                            let az = a[2] - x[q + 2];
                            let dd = ax * ax + ay * ay + az * az;
                            if dd >= r2 || dd < 1e-28 {
                                continue;
                            }
                            let r = dd.sqrt();
                            let k = (0.5 * relax * (radius - r) / r)
                                .min(limit(lo[0], hi[0], a[0], x[q], ax))
                                .min(limit(lo[1], hi[1], a[1], x[q + 1], ay))
                                .min(limit(lo[2], hi[2], a[2], x[q + 2], az));
                            if k <= 0.0 {
                                continue;
                            }
                            let ux = va[0] - v[q];
                            let uy = va[1] - v[q + 1];
                            let uz = va[2] - v[q + 2];
                            let normal = (ux * ax + uy * ay + uz * az) / dd;
                            let u = ux - ax * normal;
                            let w = uy - ay * normal;
                            let t = uz - az * normal;
                            let scale = 1. / (1. + 2. * k);
                            let b = 0.5 * (1. - scale);
                            a[0] += k * ax;
                            a[1] += k * ay;
                            a[2] += k * az;
                            x[q] -= k * ax;
                            x[q + 1] -= k * ay;
                            x[q + 2] -= k * az;
                            va[0] -= b * u;
                            va[1] -= b * w;
                            va[2] -= b * t;
                            v[q] += b * u;
                            v[q + 1] += b * w;
                            v[q + 2] += b * t;
                            loss += 0.25 * mass * (1. - scale * scale) * (u * u + w * w + t * t);
                            count += 1;
                            total += 2. * k * r;
                            maximum = maximum.max(k * r);
                            if FILTER {
                                self.bounds[c].expand([x[q], x[q + 1], x[q + 2]])
                            }
                        }
                    }
                }
            }
            x[j..j + 3].copy_from_slice(&a);
            v[j..j + 3].copy_from_slice(&va);
            let head = self.head[cell];
            if FILTER {
                if head == 0 {
                    self.bounds[cell] = Envelope { min: a, max: a }
                } else {
                    self.bounds[cell].expand(a)
                }
            }
            self.link[i] = head;
            self.head[cell] = i + 1;
        }
        [
            loss,
            count as f64,
            total,
            maximum,
            checks as f64,
            skips as f64,
            0.,
            0.,
        ]
    }
}

#[cfg(test)]
mod tests {
    use crate::Storage;
    #[test]
    fn moving_bins() {
        let init = || {
            let mut s = Storage::new(9, 10, 4, 2500, 0.1, [0.; 3]).unwrap();
            let mut seed = 1390u32;
            for (n, v) in s.p.x.iter_mut().enumerate() {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                *v = 0.0001 + ((seed >> 8) as f64 / 16777216.) * [0.84, 0.67, 0.38][n % 3];
                s.p.v[n] = (seed % 10000) as f64 / 2000.;
            }
            s
        };
        let mut a = init();
        let mut b = init();
        for _ in 0..4 {
            let x = a.cells.apply(&mut a.p, 0.5, 0.045, 0.9, true);
            let y = b.cells.apply(&mut b.p, 0.5, 0.045, 0.9, false);
            assert_eq!(x[..4], y[..4]);
            assert!(x[4] < y[4]);
            assert_eq!(a.p.x, b.p.x);
            assert_eq!(a.p.v, b.p.v);
        }
    }
}
