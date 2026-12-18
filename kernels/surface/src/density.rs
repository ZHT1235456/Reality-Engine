use crate::Grid;

#[derive(Clone, Copy)]
struct Pair {
    first: usize,
    other: usize,
    r1: f32,
    r2: f32,
}
impl Pair {
    const EMPTY: Self = Self {
        first: 0,
        other: 0,
        r1: f32::INFINITY,
        r2: f32::INFINITY,
    };
    fn add(&mut self, id: usize, r: f64, labels: &[i32]) {
        if r >= self.r2 as f64 {
            return;
        }
        let same = self.r1.is_finite() && labels[self.first] == labels[id];
        if r < self.r1 as f64 {
            if !same {
                self.r2 = self.r1;
                self.other = self.first;
            }
            self.r1 = r as f32;
            self.first = id;
        } else if !same {
            self.r2 = r as f32;
            self.other = id;
        }
    }
}

/// Cell-centred volume samples, reflecting walls, compact support and
/// a separation bound for disconnected liquids. Preserve the order of
/// operations and the f32 rounding points of the TS reference.
pub(super) struct Density {
    pub values: Vec<f32>,
    pub field: Vec<f32>,
    pub cap: Vec<f32>,
    pub active: Vec<u8>,
    pub band: Vec<[u16; 3]>,
    rows: Vec<[u16; 2]>,
    pair: Vec<Pair>,
    drop: Vec<f32>,
}
impl Density {
    pub fn new(g: Grid) -> Self {
        Self {
            values: vec![0.; g.len],
            field: vec![0.; g.len],
            cap: vec![0.; g.len],
            active: vec![0; g.len],
            band: Vec::with_capacity(g.len),
            rows: vec![[0; 2]; g.n[1] * g.n[2]],
            pair: vec![Pair::EMPTY; g.len],
            drop: vec![0.; g.len],
        }
    }

    pub fn build(
        &mut self,
        g: Grid,
        c: &[f64; 12],
        x: &[f64],
        labels: Option<&[i32]>,
        passes: usize,
    ) {
        self.values.fill(0.);
        self.field.fill(0.); // zero ghost scratch, matching the TS temporary buffer
        self.cap.fill(1.);
        self.drop.fill(-0.5);
        if labels.is_some() {
            self.pair.fill(Pair::EMPTY)
        }
        let h = c[1];
        let radius = 1.87 * c[0] / h;
        let inv = 1. / (radius * radius);
        let [nx, ny, nz] = g.n;
        let factor = c[11];
        for (id, particle) in x.as_chunks::<3>().0.iter().enumerate() {
            let a = (particle[0] - c[8]) / h;
            let b = (particle[1] - c[9]) / h;
            let z = (particle[2] - c[10]) / h;
            // Float-to-usize conversion saturates at zero.
            let start = |u: f64| (u - radius).ceil() as usize;
            let end = |u: f64, size: usize| (((u + radius).floor() + 1.) as usize).min(size);
            for k in start(z)..end(z, nz) {
                let dz = k as f64 - z;
                for j in start(b)..end(b, ny) {
                    let dy = j as f64 - b;
                    let yz = inv * (dz * dz + dy * dy);
                    if yz >= 1. {
                        continue;
                    }
                    let base = nx * (k * ny + j);
                    for i in start(a)..end(a, nx) {
                        let dx = i as f64 - a;
                        let r2 = yz + inv * (dx * dx);
                        let t = 1. - r2;
                        if t <= 0. {
                            continue;
                        }
                        let at = base + i;
                        if let Some(l) = labels {
                            self.pair[at].add(id, r2, l)
                        }
                        self.values[at] = (self.values[at] as f64 + factor * t * t * t) as f32;
                        self.drop[at] = self.drop[at].max((0.22 - 2.96 * r2) as f32);
                    }
                }
            }
        }
        if labels.is_some() {
            for (bound, p) in self.cap.iter_mut().zip(&self.pair) {
                if !p.r2.is_finite() {
                    continue;
                }
                let delta = |k: usize| x[p.first * 3 + k] - x[p.other * 3 + k];
                let (u, v, w) = (delta(0), delta(1), delta(2));
                let d = (u * u + v * v + w * w).sqrt() / c[0];
                if d > 0. {
                    *bound = (0.5
                        * ((p.r2 as f64 - p.r1 as f64) * (1.87 * 1.87) / d - (d - 1.).min(1.)))
                        as f32
                }
            }
        }
        let p = g.pad;
        for q in 0..3 {
            let (a, b) = ((q + 1) % 3, (q + 2) % 3);
            let inc = g.s[q];
            for k in 0..g.n[b] {
                for j in 0..g.n[a] {
                    let off = k * g.s[b] + j * g.s[a];
                    for i in 0..p {
                        self.values[off + (p + i) * inc] += self.values[off + (p - 1 - i) * inc];
                        self.values[off + (g.n[q] - p - 1 - i) * inc] +=
                            self.values[off + (g.n[q] - p + i) * inc];
                    }
                }
            }
        }
        for _ in 0..passes {
            for d in 0..3 {
                self.filter(g, d);
                std::mem::swap(&mut self.values, &mut self.field);
            }
        }
        // The host holds stable views of both buffers across updates.
        if passes % 2 == 1 {
            std::mem::swap(&mut self.values, &mut self.field);
            self.values.copy_from_slice(&self.field);
        }
        for z in p..nz - p {
            for y in p..ny - p {
                let a = nx * (y + ny * z);
                for i in a + p..a + nx - p {
                    self.values[i] = (self.values[i] - 0.5).max(self.drop[i])
                }
            }
        }
        self.field.fill(-0.5);
        self.candidates(g);
    }

    // Certify whether an entire dual cell remains uniformly positive
    // or uniformly nonpositive for *all* admissible Newton iterates.
    // 1 = possibly dry, 2 = possibly wet. Sorted traversal preserves
    // triangle ordering and summation order. Track the incident rows.
    fn candidates(&mut self, g: Grid) {
        let [nx, ny, nz] = g.n;
        let p = g.pad;
        self.band.clear();
        self.rows.fill([nx as u16, 0]);
        self.active.fill(1);
        for z in p..nz - p {
            for y in p..ny - p {
                let a = nx * (y + ny * z);
                for i in a + p..a + nx - p {
                    let d = self.values[i] as f64;
                    let wet = self.cap[i] > 0.;
                    self.active[i] = if !wet || d <= -0.24 {
                        1
                    } else if d > 0.24 {
                        2
                    } else {
                        3
                    };
                }
            }
        }
        let sz = nx * ny;
        let state = |i: usize| {
            self.active[i] | self.active[i + nx] | self.active[i + sz] | self.active[i + sz + nx]
        };
        for k in p - 1..nz - p {
            for j in p - 1..ny - p {
                let row = j + ny * k;
                let key = row * nx;
                let mut last = state(key + p - 1);
                let mut min = nx;
                let mut end = 0;
                for i in p - 1..nx - p {
                    let next = state(key + i + 1);
                    if (last | next) == 3 {
                        self.band.push([i as u16, j as u16, k as u16]);
                        min = min.min(i);
                        end = i + 2;
                    }
                    last = next;
                }
                if end != 0 {
                    for a in [row, row + 1, row + ny, row + ny + 1] {
                        let span = &mut self.rows[a];
                        span[0] = span[0].min(min.max(p) as u16);
                        span[1] = span[1].max(end.min(nx - p) as u16);
                    }
                }
            }
        }
        self.active.fill(0);
    }

    fn filter(&mut self, g: Grid, d: usize) {
        let p = g.pad;
        let [nx, ny, nz] = g.n;
        let h = g.s[d];
        let at = |i: usize| self.values[i] as f64;
        let avg = |a, b, c| ((at(a) + 2. * at(b) + at(c)) * 0.25) as f32;
        for z in p..nz - p {
            for y in p..ny - p {
                let j = if d == 1 { y } else { z };
                let l = if d != 0 && j == p { 0 } else { h };
                let r = if d != 0 && j == g.n[d] - p - 1 { 0 } else { h };
                let row = nx * (y + ny * z);
                let (a, b) = (p + row, row + nx - p - 1);
                self.field[a] = avg(if d == 0 { a } else { a - l }, a, a + r);
                for (j, value) in self.field[a + 1..b].iter_mut().enumerate() {
                    let i = j + a + 1;
                    *value = avg(i - l, i, i + r)
                }
                self.field[b] = avg(b - l, b, if d == 0 { b } else { b + r });
            }
        }
    }
    pub fn shift(&mut self, g: Grid, c: &[f64; 12], q: &[f64; 7], complete: bool) {
        let [nx, ny, nz] = g.n;
        let p = g.pad;
        let center = g.n.map(|n| (n - 1) as f64 * 0.5);
        let dx = 2. * c[1] / c[5] * q[4];
        let dy = 2. * c[1] / c[6] * q[5];
        let dz = 2. * c[1] / c[7] * q[6];
        for z in p..nz - p {
            for y in p..ny - p {
                let u = q[3] + dy * (y as f64 - center[1]) + dz * (z as f64 - center[2]);
                let row = nx * (y + ny * z);
                let [a, b] = self.rows[y + ny * z];
                let (left, right) = if complete {
                    (p, nx - p)
                } else {
                    (a as usize, b as usize)
                };
                for j in left..right {
                    let i = row + j;
                    let t = u + dx * (j as f64 - center[0]);
                    let v = self.values[i] as f64 + t.clamp(-0.24, 0.24);
                    let bound = self.cap[i] as f64;
                    self.active[i] = u8::from(t.abs() < 0.24 && v < bound);
                    self.field[i] = v.min(bound) as f32;
                }
            }
        }
    }
}
