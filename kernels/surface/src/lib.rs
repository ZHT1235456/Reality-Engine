//! Optional accelerator for a mass and first-moment constrained display
//! mesh. No force, boundary condition or time integration lives in this crate.
//! All arrays are allocated before the first host view is created.
mod density;
mod mesh;
use density::Density;
use mesh::Mesh;
use std::cell::RefCell;

#[derive(Clone, Copy)]
struct Grid {
    n: [usize; 3],
    s: [usize; 3],
    pad: usize,
    len: usize,
}
impl Grid {
    fn new(nx: usize, ny: usize, nz: usize, pad: usize) -> Option<Self> {
        let n = [nx, ny, nz];
        if !(1..=32).contains(&pad) || n.iter().any(|&q| q > 2048 || q < 3 * pad + 1) {
            return None;
        }
        let len = nx.checked_mul(ny)?.checked_mul(nz)?;
        if len > 1_000_000 {
            return None;
        }
        Some(Self {
            n,
            s: [1, nx, nx * ny],
            pad,
            len,
        })
    }
}

struct State {
    grid: Grid,
    // pitch, spacing, box minimum, box dimensions, lattice origin, kernel factor
    config: [f64; 12],
    // origin, offset, derivatives, vertex/triangle index counts
    query: [f64; 7],
    result: [f64; 22],
    positions: Vec<f64>,
    labels: Vec<i32>,
    density: Density,
    mesh: Mesh,
    ready: bool,
}

thread_local! {
    static INSTANCE:RefCell<Option<State>>=const{RefCell::new(None)};
}

#[unsafe(no_mangle)]
pub extern "C" fn create(
    nx: usize,
    ny: usize,
    nz: usize,
    pad: usize,
    points: usize,
    cap: usize,
) -> i32 {
    let Some(grid) = Grid::new(nx, ny, nz, pad) else {
        return 0;
    };
    if points == 0 || points > 200_000 || cap == 0 || cap > 400_000 {
        return 0;
    }
    INSTANCE.with_borrow_mut(|cell| {
        *cell = Some(State {
            grid,
            config: [0.; 12],
            query: [0.; 7],
            result: [0.; 22],
            positions: vec![0.; 3 * points],
            labels: vec![0; points],
            density: Density::new(grid),
            mesh: Mesh::new(grid, cap),
            ready: false,
        });
    });
    1
}

#[unsafe(no_mangle)]
pub extern "C" fn field(id: usize) -> usize {
    INSTANCE.with_borrow_mut(|cell| {
        let Some(s) = cell.as_mut() else { return 0 };
        match id {
            0 => s.config.as_mut_ptr() as usize,
            1 => s.query.as_mut_ptr() as usize,
            2 => s.result.as_mut_ptr() as usize,
            3 => s.positions.as_mut_ptr() as usize,
            4 => s.labels.as_mut_ptr() as usize,
            5 => s.density.field.as_mut_ptr() as usize,
            6 => s.mesh.xyz.as_mut_ptr() as usize,
            7 => s.mesh.tri.as_mut_ptr() as usize,
            8 => s.mesh.wall.as_mut_ptr() as usize,
            9 => s.density.values.as_mut_ptr() as usize,
            10 => s.density.cap.as_mut_ptr() as usize,
            _ => 0,
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn prepare(n: usize, passes: usize, separate: i32) -> i32 {
    INSTANCE.with_borrow_mut(|cell| {
        let Some(s) = cell.as_mut() else { return 0 };
        s.ready = false;
        if n == 0
            || n > s.labels.len()
            || passes > 64
            || s.config.iter().any(|v| !v.is_finite())
            || s.config[0] <= 0.
            || s.config[1] <= 0.
            || s.config[5..8].iter().any(|&x| x <= 0.)
            || (s.config[0] * 1.87 / s.config[1]).ceil() != s.grid.pad as f64
            || s.positions[..3 * n].iter().any(|v| !v.is_finite())
        {
            return 0;
        }
        let labels = if separate != 0 {
            Some(&s.labels[..n])
        } else {
            None
        };
        s.density
            .build(s.grid, &s.config, &s.positions[..3 * n], labels, passes);
        s.ready = true;
        1
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn evaluate(jac: i32) -> i32 {
    INSTANCE.with_borrow_mut(|cell| {
        let Some(s) = cell.as_mut() else { return 0 };
        if !s.ready || s.query.iter().any(|v| !v.is_finite()) {
            return 0;
        }
        let grad = jac != 0;
        s.density.shift(s.grid, &s.config, &s.query, false);
        if !s.mesh.extract(s.grid, &s.config, &s.density, grad) {
            return 0;
        }
        s.mesh.integrate(&s.query, grad, &mut s.result);
        1
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn finish() {
    INSTANCE.with_borrow_mut(|cell| {
        if let Some(s) = cell.as_mut()
            && s.ready
        {
            s.density.shift(s.grid, &s.config, &s.query, true);
        }
    })
}
