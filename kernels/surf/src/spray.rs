//! A parcel is a volume of droplets in a narrow diameter class. A parcel
//! may only be born from the work debited by the bore/impact closure.
use super::{Cell, G, Patch, RHO, Rate};

pub const LIMIT: usize = 8192;
#[repr(C)]
#[derive(Default, Clone, Copy)]
pub struct Parcel {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub u: f64,
    pub w: f64,
    pub v: f64,
    pub volume: f64,
    pub diameter: f64,
}

impl Patch {
    pub fn fly(&mut self, dt: f64) {
        let n = self.n;
        let half = n as f64 * 0.5;
        let rows = self.rows;
        let half_z = rows as f64 * 0.5;
        let dx = self.dx;
        let scale = 1. / (dx * dx);
        let rim = (half - 0.5) * dx;
        let mut used = 0;
        for i in 0..self.air.len() {
            let mut p = self.air[i];
            // Quadratic droplet drag. Semi-implicit speed attenuation,
            // centred position update. Y is positive vertically upwards.
            let speed = (p.u * p.u + p.v * p.v + p.w * p.w).sqrt();
            let inv = 1. / (1. + dt * 3. * 0.47 * 1.225 * speed / (4. * RHO * p.diameter));
            let (u, v, w) = (p.u * inv, p.v * inv, (p.w - G * dt) * inv);
            p.x += 0.5 * dt * (u + p.u);
            p.z += 0.5 * dt * (v + p.v);
            p.y += 0.5 * dt * (w + p.w);
            p.u = u;
            p.v = v;
            p.w = w;
            if p.x.abs() > rim || p.z.abs() > (half_z - 0.5) * dx {
                self.boundary -= p.volume;
                continue;
            }
            let x = p.x / dx + half - 0.5;
            let z = p.z / dx + half_z - 0.5;
            let j = (x as usize).min(n - 2) + n * (z as usize).min(rows - 2);
            let (a, b) = (x.fract(), z.fract());
            let s = &self.water;
            let surface = (1. - b) * ((1. - a) * s[j].eta() + a * s[j + 1].eta())
                + b * ((1. - a) * s[j + n].eta() + a * s[j + n + 1].eta());
            if p.y <= surface {
                // Re-enter the fluid or wet a previously dry rock. Horizontal
                // momentum is mixed in the receiving finite volume.
                let id = (x.round() as usize).min(n - 1) + (z.round() as usize).min(rows - 1) * n;
                let c = &mut self.water[id];
                let h = p.volume * scale;
                let combined = c.h + h;
                c.u = (c.u * c.h + p.u * h) / combined;
                c.v = (c.v * c.h + p.v * h) / combined;
                c.foam = (c.foam * c.h + h) / combined;
                c.h = combined;
                self.returned += p.volume;
            } else {
                self.air[used] = p;
                used += 1;
            }
        }
        self.air.truncate(used);
    }
}

pub struct Release {
    pub parcel: Parcel,
    pub energy: f64,
}

// Numerical angular quadrature of an unresolved impact fan. The state of
// the water sets time, location, volume, impulse and the available work.
// Neither the clock nor a random texture can trigger an emission.
pub fn release(
    c: &mut Cell,
    r: &Rate,
    lost: f64,
    dx: f64,
    code: usize,
    tension: f64,
) -> Option<Release> {
    let a = (code as f64 * 0.6180339887498948).fract();
    let b = (code as f64 * 0.414213562373095).fract();
    let diameter = 0.0011 + 0.0018 * a;
    let ux = c.u;
    let uz = c.v;
    let speed = (ux * ux + uz * uz).sqrt();
    let normal = (r.nx * r.nx + r.nz * r.nz).sqrt();
    if normal < 1e-14 || speed < 0.08 {
        return None;
    }
    let nx = r.nx / normal;
    let nz = r.nz / normal;
    let normal_speed = ux * nx + uz * nz;
    let tangent = -ux * nz + uz * nx;
    // Only a small fraction of the incoming sheet is atomised. Partition
    // its launch direction between rebound and a continuing uprush.
    let side = tangent * 0.5 + speed * (2. * a - 1.) * 0.62;
    let away = (b - 0.76) * speed * 1.45;
    let u = nx * away - nz * side;
    let v = nz * away + nx * side;
    let w = (1.4 + 1.65 * b) * (normal_speed.abs() + 0.30 * speed);
    let surface_energy = 6. * tension / (RHO * diameter);
    let horizontal = 0.5 * ((u - ux).powi(2) + (v - uz).powi(2));
    let vertical = 0.5 * w * w + surface_energy;
    // Removing fraction f from a cell at fixed total horizontal momentum
    // costs an additional f/(1-f) times the relative horizontal energy.
    let specific = horizontal / (1. - 0.003) + vertical;
    // 'lost' is dissipated energy per horizontal area divided by rho.
    let depth = (0.045 * lost / specific).min(0.003 * c.h);
    let volume = depth * dx * dx;
    // Resolve clusters of at least four droplets. Smaller spray events
    // contribute only to the dissipative, aerated layer in this model.
    if volume < 4. * std::f64::consts::PI * diameter.powi(3) / 6. {
        return None;
    }
    c.h -= depth;
    c.u += (ux - u) * depth / c.h;
    c.v += (uz - v) * depth / c.h;
    let parcel = Parcel {
        x: 0.,
        y: c.eta(),
        z: 0.,
        u,
        w,
        v,
        volume,
        diameter,
    };
    Some(Release {
        parcel,
        energy: volume * RHO * (horizontal * (1. + depth / c.h) + vertical),
    })
}
