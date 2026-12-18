//! Optional acceleration of the display grid only. The radiation solve
//! and the vessel dynamics never depend on this image.
mod transform;
use std::cell::RefCell;
use transform::Plan;

struct State {
    n: usize,
    band: usize,
    m: usize,
    plan: Plan,
    grid: [Vec<f64>; 4],
    // (coordinate, wrapped grid index, cos, sin, directional pairs...)
    x: Vec<f64>,
    z: Vec<f64>,
    wave: Vec<f64>,
    p: Vec<f32>,
    normal: Vec<f32>,
}
thread_local! {
    static DATA: RefCell<Option<State>>=const {RefCell::new(None)};
}
#[unsafe(no_mangle)]
pub extern "C" fn create(n: usize, band: usize, m: usize, waves: usize) -> u32 {
    if !(8..=512).contains(&n)
        || !n.is_power_of_two()
        || band >= n / 2
        || !(3..=641).contains(&m)
        || waves > 32
    {
        return 0;
    }
    DATA.with(|cell| {
        *cell.borrow_mut() = Some(State {
            n,
            band,
            m,
            plan: Plan::new(n),
            grid: std::array::from_fn(|_| vec![0.; n * n]),
            x: vec![0.; m * (4 + 2 * waves)],
            z: vec![0.; m * (4 + 2 * waves)],
            wave: vec![0.; 2 + 2 * waves],
            p: vec![0.; 3 * m * m],
            normal: vec![0.; 3 * m * m],
        });
    });
    1
}
#[unsafe(no_mangle)]
pub extern "C" fn field(id: usize) -> usize {
    DATA.with(|cell| {
        let mut data = cell.borrow_mut();
        let Some(d) = data.as_mut() else { return 0 };
        match id {
            0..4 => d.grid[id].as_mut_ptr() as usize,
            4 => d.plan.cos.as_mut_ptr() as usize,
            5 => d.plan.sin.as_mut_ptr() as usize,
            6 => d.x.as_mut_ptr() as usize,
            7 => d.z.as_mut_ptr() as usize,
            8 => d.wave.as_mut_ptr() as usize,
            9 => d.p.as_mut_ptr() as usize,
            10 => d.normal.as_mut_ptr() as usize,
            _ => 0,
        }
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn transform() {
    DATA.with(|cell| {
        let mut data = cell.borrow_mut();
        let Some(d) = data.as_mut() else { return };
        let [h, p, x, z] = &mut d.grid;
        d.plan.square(h, p, d.band);
        d.plan.square(x, z, d.band);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn project() {
    DATA.with(|cell| {
        let mut data = cell.borrow_mut();
        let Some(d) = data.as_mut() else { return };
        let [h, _, dx, dz] = &d.grid;
        let mask = d.n - 1;
        let k = d.wave.len() + 2;
        let mut index = 0;
        for z in d.z.chunks_exact(k) {
            let row = (z[1] as usize & mask) * d.n;
            let (a, b) = (z[2], z[3]);
            for x in d.x.chunks_exact(k) {
                let q = row + (x[1] as usize & mask);
                let (cs, sn) = (x[2], x[3]);
                let v = a * sn + b * cs;
                let mut sx = dx[q] - d.wave[0] * v;
                let mut sz = dz[q] - d.wave[1] * v;
                let mut y = h[q] + a * cs - b * sn;
                for j in (4..k).step_by(2) {
                    let dy = x[j] * z[j + 1] + x[j + 1] * z[j];
                    y += x[j] * z[j] - x[j + 1] * z[j + 1];
                    sx -= d.wave[j - 2] * dy;
                    sz -= d.wave[j - 1] * dy;
                }
                let t = 1. / (1. + sx * sx + sz * sz).sqrt();
                d.p[index..index + 3].copy_from_slice(&[x[0] as f32, (-z[0]) as f32, y as f32]);
                d.normal[index..index + 3].copy_from_slice(&[
                    (-sx * t) as f32,
                    (sz * t) as f32,
                    t as f32,
                ]);
                index += 3;
            }
        }
        debug_assert_eq!(index, 3 * d.m * d.m);
    });
}
