//! Local depth-integrated surf tiles. No platform imports, heap growth or
//! rendering state during a time step. Quantisation is restricted to replay.
mod flux;
#[cfg(target_arch = "wasm32")]
mod raster;
mod reconstruct;
mod spray;

use flux::face;
use spray::{LIMIT, Parcel};
use std::cell::RefCell;

const G: f64 = 9.81;
const RHO: f64 = 998.2;
const DRY: f64 = 0.0001;

#[repr(C)]
#[derive(Default, Clone, Copy)]
struct Cell {
    bottom: f64,
    h: f64,
    u: f64,
    v: f64,
    foam: f64,
}
impl Cell {
    fn eta(self) -> f64 {
        self.bottom + self.h
    }
    fn ghost(self, edge: [f64; 3], closed: bool, x: bool) -> Self {
        if closed {
            return Self {
                u: if x { -self.u } else { self.u },
                v: if x { self.v } else { -self.v },
                ..self
            };
        }
        Self {
            bottom: self.bottom,
            h: (edge[0] - self.bottom).max(0.),
            u: edge[1],
            v: edge[2],
            foam: 0.,
        }
    }
}
#[derive(Default, Clone, Copy)]
struct Rate {
    h: f64,
    x: f64,
    z: f64,
    gas: f64,
    power: f64,
    nx: f64,
    nz: f64,
}

struct Patch {
    n: usize,
    rows: usize,
    dx: f64,
    tension: f64,
    water: Vec<Cell>,
    faces: Vec<[Cell; 4]>,
    rates: Vec<Rate>,
    edges: Vec<[f64; 3]>,
    air: Vec<Parcel>,
    next: Vec<f64>,
    stats: [f64; 17],
    boundary: f64,
    released: f64,
    returned: f64,
    work: f64,
    launch: f64,
    elapsed: f64,
    serial: usize,
}
impl Patch {
    fn new(n: usize, rows: usize, dx: f64, tension: f64) -> Self {
        Self {
            n,
            rows,
            dx,
            tension,
            water: vec![Cell::default(); n * rows],
            faces: vec![[Cell::default(); 4]; n * rows],
            rates: vec![Rate::default(); n * rows],
            edges: vec![[0.; 3]; 2 * (n + rows)],
            air: Vec::with_capacity(LIMIT),
            next: vec![0.; n * rows],
            stats: [0.; 17],
            elapsed: 0.,
            boundary: 0.,
            released: 0.,
            returned: 0.,
            work: 0.,
            launch: 0.,
            serial: 0,
        }
    }
    fn signal(&self) -> f64 {
        let mut a = 0.001_f64;
        let mut bottom = 0.0_f64;
        for c in &self.water {
            a = a.max(c.u.abs().max(c.v.abs()) + (G * c.h).sqrt());
            bottom = bottom.min(c.bottom);
        }
        for [eta, u, v] in &self.edges {
            a = a.max(u.abs().max(v.abs()) + (G * (eta - bottom).max(0.)).sqrt());
        }
        a
    }
    fn fluxes(&mut self, walls: u32, ratio: f64) {
        let n = self.n;
        let q = &self.water;
        let r = &mut self.rates;
        let f = &mut self.faces;
        if walls & 16 == 0 {
            reconstruct::predict(q, f, r, n, self.rows, ratio);
        } else {
            for (a, c) in f.iter_mut().zip(q) {
                *a = [*c; 4];
            }
        }
        for j in 0..self.rows {
            let start = j * n;
            let end = start + n - 1;
            for i in start..=end {
                // Read only the old conserved state. Each edge contributes
                // once to both neighbours, including the passive foam tracer.
                if i < end {
                    let (a, b) = r.split_at_mut(i + 1);
                    face::<true>(f[i][1], f[i + 1][0], &mut a[i], &mut b[0]);
                }
                if j + 1 < self.rows {
                    let (a, b) = r.split_at_mut(i + n);
                    face::<false>(f[i][3], f[i + n][2], &mut a[i], &mut b[0]);
                }
            }
        }
        let mut exterior = Rate::default();
        let rows = self.rows;
        for j in 0..rows {
            let l = n * j;
            let rgt = l + n - 1;
            let a = f[l][0].ghost(self.edges[j], walls & 1 != 0, true);
            let c = f[rgt][1].ghost(self.edges[rows + j], walls & 2 != 0, true);

            face::<true>(a, f[l][0], &mut exterior, &mut r[l]);
            face::<true>(f[rgt][1], c, &mut r[rgt], &mut exterior);
        }
        for j in 0..n {
            let b = n * (rows - 1) + j;
            let d = f[j][2].ghost(self.edges[rows * 2 + j], walls & 4 != 0, false);
            let e = f[b][3].ghost(self.edges[rows * 2 + n + j], walls & 8 != 0, false);

            face::<false>(d, f[j][2], &mut exterior, &mut r[j]);
            face::<false>(f[b][3], e, &mut r[b], &mut exterior);
        }
        self.stats[13] = if walls & 15 == 15 { 0. } else { -exterior.h };
    }
    fn advance(&mut self, window: f64, walls: u32, cf: f64, eject: bool) -> bool {
        let n = self.n;
        let area = self.dx * self.dx;
        let mut remain = window;
        let mut iterations = 0;
        let mut peak_cfl: f64 = 0.;
        let before = self.work;
        let count = self.serial;
        let mut saturated = 0;
        while remain > 1e-11 {
            iterations += 1;
            if iterations > 128 {
                return false;
            }
            let signal = self.signal();
            let dt = remain.min(0.29 * self.dx / signal);
            let ratio = dt / self.dx;
            self.fluxes(walls, ratio);
            peak_cfl = peak_cfl.max(ratio * signal);
            let decay = (-dt / 0.83).exp();
            self.boundary += self.stats[13] * dt * self.dx;
            self.elapsed += dt;
            for i in 0..n * self.rows {
                let c = &mut self.water[i];
                let r = std::mem::take(&mut self.rates[i]);
                let h = c.h + ratio * r.h;
                if !h.is_finite() || h < -1e-10 {
                    return false;
                }
                if h <= DRY {
                    c.h = h.max(0.);
                    c.u = 0.;
                    c.v = 0.;
                    c.foam = 0.;
                    continue;
                }
                let u = (c.u * c.h + ratio * r.x) / h;
                let v = (c.v * c.h + ratio * r.z) / h;
                let foam = (c.foam * c.h + ratio * r.gas) / h;
                let speed = (u * u + v * v).sqrt();
                let friction = 1. / (1. + cf * speed * dt / h);
                c.h = h;
                c.u = u * friction;
                c.v = v * friction;
                c.foam = (decay * foam).clamp(0., 1.);
                if r.power <= 0. {
                    continue;
                }
                // Resolved hydraulic-jump/impact sink in addition to the
                // HLL flux's numerical diffusion. Do not spend energy twice.
                let kinetic = 0.5 * h * (c.u * c.u + c.v * c.v);
                let lost = (ratio * r.power).min(0.18 * kinetic);
                if lost < 1e-16 {
                    continue;
                }
                let atten = (1. - lost / kinetic).sqrt();
                c.u *= atten;
                c.v *= atten;
                self.work += lost * area * RHO;
                c.foam = 1. - (1. - c.foam) * (-lost / (G * h * 0.003)).exp();
                if eject && self.air.len() >= LIMIT && self.elapsed >= self.next[i] {
                    saturated += 1;
                    continue;
                }
                if eject
                    && self.elapsed >= self.next[i]
                    && let Some(release) =
                        spray::release(c, &r, lost, self.dx, i + self.serial, self.tension)
                {
                    let mut p = release.parcel;
                    p.x = ((i % n) as f64 + 0.5 - 0.5 * n as f64) * self.dx;
                    p.z = ((i / n) as f64 + 0.5 - 0.5 * self.rows as f64) * self.dx;
                    self.serial += 1;
                    self.released += p.volume;
                    self.launch += release.energy;
                    self.air.push(p);
                    self.next[i] = self.elapsed + 0.080;
                }
            }
            self.fly(dt);
            remain -= dt;
        }
        let mut volume = 0.;
        let mut max_speed: f64 = 0.;
        let mut depth = f64::MAX;
        let mut runup: f64 = 0.;
        for c in &self.water {
            volume += c.h * area;
            depth = depth.min(c.h);
            max_speed = max_speed.max(c.u * c.u + c.v * c.v);
            if c.h > 0.001 {
                runup = runup.max(c.bottom);
            }
        }
        let air = self.air.iter().map(|p| p.volume).sum::<f64>();
        self.stats = [
            volume,
            air,
            self.boundary,
            self.work,
            self.launch,
            self.released,
            self.returned,
            self.air.len() as f64,
            (self.work - before) / window,
            peak_cfl,
            iterations as f64,
            depth,
            max_speed.sqrt(),
            runup,
            (self.serial - count) as f64,
            self.elapsed,
            saturated as f64,
        ];
        self.stats.iter().all(|v| v.is_finite())
    }
}

thread_local! {
    static DATA:RefCell<Option<Patch>>=const {RefCell::new(None)};
}
#[unsafe(no_mangle)]
pub extern "C" fn create(n: usize, rows: usize, dx: f64, tension: f64) -> u32 {
    if !(6..=4096).contains(&n)
        || !(2..=4096).contains(&rows)
        || n * rows > 262144
        || !(0.002..=1.).contains(&dx)
        || !(0.001..=0.1).contains(&tension)
    {
        return 0;
    }
    DATA.with(|slot| *slot.borrow_mut() = Some(Patch::new(n, rows, dx, tension)));
    1
}
#[unsafe(no_mangle)]
pub extern "C" fn capacity() -> usize {
    LIMIT
}
#[unsafe(no_mangle)]
pub extern "C" fn field(id: usize) -> usize {
    DATA.with(|slot| {
        let mut data = slot.borrow_mut();
        let Some(p) = data.as_mut() else { return 0 };
        match id {
            0 => p.water.as_mut_ptr() as usize,
            1 => p.edges.as_mut_ptr() as usize,
            2 => p.air.as_mut_ptr() as usize,
            3 => p.stats.as_mut_ptr() as usize,
            _ => 0,
        }
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn advance(window: f64, closed: u32, cf: f64, eject: u32) -> u32 {
    if !(window > 0. && window <= 0.1 && (0.0..=1.).contains(&cf)) {
        return 0;
    }
    DATA.with(|slot| {
        let mut data = slot.borrow_mut();
        let Some(p) = data.as_mut() else { return 0 };
        p.advance(window, closed, cf, eject != 0) as u32
    })
}
