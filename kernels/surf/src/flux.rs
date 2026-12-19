//! Face-local fluxes for a thin layer over fixed bathymetry. All lengths
//! are metres, time seconds. The pressure correction is on each side of
//! the face, not an independently sampled derivative of the bottom.
use super::{Cell, DRY, G, Rate};

#[inline]
pub fn face<const X: bool>(a: Cell, b: Cell, ra: &mut Rate, rb: &mut Rate) {
    let dz = b.bottom - a.bottom;
    let hl = (a.h - dz.max(0.)).max(0.);
    let hr = (b.h - (-dz).max(0.)).max(0.);
    let (ul, vl, ur, vr) = if X {
        (a.u, a.v, b.u, b.v)
    } else {
        (a.v, a.u, b.v, b.u)
    };

    // Water striking an uphill step. Only the intercepted part of the
    // moving column can feed the local run-up/impact loss.
    if dz > 0. && ul > 0. && a.h > DRY {
        impact::<X>(ra, a.h, ul, a.h - hl, 1.);
    } else if dz < 0. && ur < 0. && b.h > DRY {
        impact::<X>(rb, b.h, -ur, b.h - hr, -1.);
    }
    if hl == 0. && hr == 0. {
        return;
    }

    // Audusse et al. hydrostatic reconstruction, HLL gravity-wave flux.
    // Use a dry-front rarefaction bound when one side has no column.
    let cl = (G * hl).sqrt();
    let cr = (G * hr).sqrt();
    let (sl, sr) = if hr == 0. {
        ((ul - cl).min(0.), (ul + 2. * cl).max(0.))
    } else if hl == 0. {
        ((ur - 2. * cr).min(0.), (ur + cr).max(0.))
    } else {
        (
            (ul - cl).min(ur - cr).min(0.),
            (ul + cl).max(ur + cr).max(0.),
        )
    };
    let inv = 1. / (sr - sl);
    let pl = 0.5 * G * hl * hl;
    let pr = 0.5 * G * hr * hr;
    let ml = hl * ul;
    let mr = hr * ur;
    let mass = (sr * ml - sl * mr + sl * sr * (hr - hl)) * inv;
    let momentum = (sr * (ml * ul + pl) - sl * (mr * ur + pr) + sl * sr * (mr - ml)) * inv;
    let tangent = mass * if mass >= 0. { vl } else { vr };
    let foam = mass * if mass >= 0. { a.foam } else { b.foam };
    ra.h -= mass;
    rb.h += mass;
    ra.gas -= foam;
    rb.gas += foam;
    if X {
        ra.x -= momentum - pl;
        rb.x += momentum - pr;
        ra.z -= tangent;
        rb.z += tangent;
    } else {
        ra.x -= tangent;
        rb.x += tangent;
        ra.z -= momentum - pl;
        rb.z += momentum - pr;
    }

    // Compressive hydraulic jump. Use only a finite wet column ahead
    // of the bore; exposed faces are handled by the impact term instead.
    let lo = hl.min(hr);
    let hi = hl.max(hr);
    if ul > ur && lo > 0.001 && hi > 1.28 * lo {
        let dh = hi - lo;
        let discharge = (0.5 * G * lo * hi * (lo + hi)).sqrt();
        let jump_power = G * dh * dh * dh * discharge / (4. * lo * hi);
        let power = jump_power.min(0.5 * (ul - ur).powi(2) * discharge);
        if hl > hr {
            ra.breaking::<X>(power, 1.);
        } else {
            rb.breaking::<X>(power, -1.);
        }
    }
}

#[inline]
fn impact<const X: bool>(r: &mut Rate, h: f64, speed: f64, blocked: f64, sign: f64) {
    // Fr = u/sqrt(gh). A static waterline or slow rising tide cannot
    // produce parcels. Intercepted kinetic flux per width, divided by rho.
    let intensity = ((speed * speed / (G * h) - 0.14) * 1.6).clamp(0., 1.);
    let loss = 0.5 * blocked * speed.powi(3) * intensity;
    r.breaking::<X>(loss, sign);
}

impl Rate {
    #[inline]
    fn breaking<const X: bool>(&mut self, power: f64, sign: f64) {
        self.power += power;
        if X {
            self.nx += power * sign;
        } else {
            self.nz += power * sign;
        }
    }
}
