//! Fixed-capacity particle kernels. One WebAssembly instance per Liquid.
//! Set up before exposing typed-array views. Hot paths never allocate.
//! No contraction, relaxed SIMD, parallel reductions or fast-math.
#![deny(unsafe_op_in_unsafe_fn)]

use std::cell::RefCell;
mod interpolate;
mod pairs;

type Three = [f64; 3];

struct Grid {
    dim: usize,
    nx: usize,
    ny: usize,
    nz: usize,
    sy: usize,
    sz: usize,
    first: usize,
    dx: f64,
    lo: Three,
    u: [Vec<f64>; 3],
    weight: [Vec<f64>; 3],
    old: [Vec<f64>; 3],
    kind: Vec<u8>,
    pressure: Vec<f64>,
}

struct Markers {
    x: Vec<f64>,
    v: Vec<f64>,
    g: Vec<f64>,
    advection: Vec<f64>,
    pressure: Vec<f64>,
}

struct Storage {
    grid: Grid,
    p: Markers,
    cells: pairs::Bins,
    stats: [f64; 8],
}

impl Storage {
    fn new(nx: usize, ny: usize, nz: usize, np: usize, dx: f64, lo: Three) -> Option<Self> {
        if nx == 0
            || ny == 0
            || nz == 0
            || np == 0
            || np > 500_000
            || !(1..=65535).contains(&nx.max(ny).max(nz))
            || !dx.is_finite()
            || dx <= 0.0
            || !lo.iter().all(|x| x.is_finite())
        {
            return None;
        }
        let sy = nx + 4;
        let sz = sy.checked_mul(ny + 4)?;
        let n = sz.checked_mul(nz + 4)?;
        // Bound storage, including linked lists and per-cell bounds.
        if n > 1_000_000 || 19 * np + 18 * n > 20_000_000 {
            return None;
        }
        let faces = || std::array::from_fn(|_| vec![0.0; n]);
        let grid = Grid {
            dim: if nz == 1 { 2 } else { 3 },
            nx,
            ny,
            nz,
            sy,
            sz,
            first: 2 * (1 + sy + sz),
            dx,
            lo,
            u: faces(),
            weight: faces(),
            old: faces(),
            kind: vec![0; n],
            pressure: vec![0.0; n],
        };
        let p = Markers {
            x: vec![0.0; 3 * np],
            v: vec![0.0; 3 * np],
            g: vec![0.0; 9 * np],
            advection: vec![0.0; 3 * np],
            pressure: vec![0.0; np],
        };
        let cells = pairs::Bins::new(&grid, np);
        Some(Self {
            grid,
            p,
            cells,
            stats: [0.0; 8],
        })
    }
}

thread_local! {
    static STORAGE:RefCell<Option<Storage>>=const{RefCell::new(None)};
}

fn with<R>(f: impl FnOnce(&mut Storage) -> R) -> R {
    STORAGE.with_borrow_mut(|s| f(s.as_mut().unwrap()))
}

#[unsafe(no_mangle)]
pub extern "C" fn create(
    nx: usize,
    ny: usize,
    nz: usize,
    count: usize,
    dx: f64,
    x: f64,
    y: f64,
    z: f64,
) -> u32 {
    STORAGE.with_borrow_mut(|slot| {
        if slot.is_some() {
            return 0;
        }
        *slot = Storage::new(nx, ny, nz, count, dx, [x, y, z]);
        u32::from(slot.is_some())
    })
}

/// Return the address of a fixed-size field in this instance's linear memory.
/// No pointer is accepted from JS. Field 15 is bytes. All others are f64.
#[unsafe(no_mangle)]
pub extern "C" fn field(id: usize) -> *mut u8 {
    with(|s| {
        let a: &mut [f64] = match id {
            0 => &mut s.p.x,
            1 => &mut s.p.v,
            2 => &mut s.p.g,
            3 => &mut s.p.advection,
            4 => &mut s.p.pressure,
            5 => &mut s.grid.pressure,
            6..=8 => &mut s.grid.u[id - 6],
            9..=11 => &mut s.grid.weight[id - 9],
            12..=14 => &mut s.grid.old[id - 12],
            15 => return s.grid.kind.as_mut_ptr(),
            16 => &mut s.stats,
            _ => return std::ptr::null_mut(),
        };
        a.as_mut_ptr().cast()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn transfer(scatter: u32, affine: u32, blend: f64) {
    with(|s| match (s.grid.dim, scatter) {
        (2, 1) => interpolate::transfer::<1, true>(&mut s.grid, &mut s.p, affine != 0, blend),
        (3, 1) => interpolate::transfer::<2, true>(&mut s.grid, &mut s.p, affine != 0, blend),
        (2, _) => interpolate::transfer::<1, false>(&mut s.grid, &mut s.p, affine != 0, blend),
        _ => interpolate::transfer::<2, false>(&mut s.grid, &mut s.p, affine != 0, blend),
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn sample() {
    with(|s| interpolate::pressure(&s.grid, &mut s.p))
}
#[unsafe(no_mangle)]
pub extern "C" fn midpoint(h: f64) {
    with(|s| interpolate::midpoint(&s.grid, &mut s.p, h))
}
#[unsafe(no_mangle)]
pub extern "C" fn redistribute(mass: f64, radius: f64, relax: f64, prune: u32) {
    with(|s| s.stats = s.cells.apply(&mut s.p, mass, radius, relax, prune != 0))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fixed_bounds() {
        assert!(Storage::new(65535, 65535, 65535, 10, 0.1, [0.; 3]).is_none());
        assert!(Storage::new(10, 10, 10, 1_000_000, 0.1, [0.; 3]).is_none());
        assert!(Storage::new(10, 9, 1, 0, 0.1, [0.; 3]).is_none());
        assert!(Storage::new(10, 9, 1, 3, 0.1, [0.; 3]).is_some());
    }
    #[test]
    fn uniform_field() {
        let mut s = Storage::new(10, 9, 5, 1, 0.1, [0.; 3]).unwrap();
        s.p.x.copy_from_slice(&[0.123, 0.28, 0.28]);
        let velocity = [1.2, -0.78, 0.31];
        s.p.v.copy_from_slice(&velocity);
        interpolate::transfer::<2, true>(&mut s.grid, &mut s.p, true, 0.);
        interpolate::transfer::<2, false>(&mut s.grid, &mut s.p, true, 0.);
        for (a, b) in s.p.v.iter().zip(velocity) {
            assert!((a - b).abs() < 1e-14);
        }
        assert!(s.p.g.iter().all(|v| v.abs() < 1e-13));
    }
}
