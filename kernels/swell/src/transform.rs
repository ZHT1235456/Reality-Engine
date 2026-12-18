//! Unscaled inverse complex FFT. The twiddles are the very same float64
//! values used by the TypeScript reference. Horizontal transforms are
//! sparse in row number. Vertical butterflies walk two contiguous rows.
pub struct Plan {
    n: usize,
    reversal: Vec<usize>,
    pub cos: Vec<f64>,
    pub sin: Vec<f64>,
}

impl Plan {
    pub fn new(n: usize) -> Plan {
        Plan {
            n,
            reversal: (0..n)
                .map(|i: usize| i.reverse_bits() >> (usize::BITS - n.ilog2()))
                .collect(),
            cos: vec![0.; n / 2],
            sin: vec![0.; n / 2],
        }
    }
    fn row(&self, re: &mut [f64], im: &mut [f64]) {
        for (i, &j) in self.reversal.iter().enumerate() {
            if j > i {
                re.swap(i, j);
                im.swap(i, j);
            }
        }
        let mut len = 1;
        while len < self.n {
            let inc = self.n / (2 * len);
            for (r, i) in re
                .chunks_exact_mut(2 * len)
                .zip(im.chunks_exact_mut(2 * len))
            {
                let (a, b) = r.split_at_mut(len);
                let (c, d) = i.split_at_mut(len);
                for k in 0..len {
                    let (u, v) = (self.cos[k * inc], self.sin[k * inc]);
                    let (x, y) = (u * b[k] - v * d[k], v * b[k] + u * d[k]);
                    b[k] = a[k] - x;
                    d[k] = c[k] - y;
                    a[k] += x;
                    c[k] += y;
                }
            }
            len *= 2;
        }
    }
    pub fn square(&self, re: &mut [f64], im: &mut [f64], band: usize) {
        let n = self.n;
        for (j, (r, i)) in re
            .chunks_exact_mut(n)
            .zip(im.chunks_exact_mut(n))
            .enumerate()
        {
            if j <= band || j + band >= n {
                self.row(r, i);
            }
        }
        for (i, &j) in self.reversal.iter().enumerate() {
            if j > i {
                for arr in [&mut *re, &mut *im] {
                    let (a, b) = arr.split_at_mut(j * n);
                    a[i * n..(i + 1) * n].swap_with_slice(&mut b[..n]);
                }
            }
        }
        let mut len = 1;
        while len < n {
            let inc = n / (2 * len);
            for (rs, is) in re
                .chunks_exact_mut(2 * len * n)
                .zip(im.chunks_exact_mut(2 * len * n))
            {
                let (ra, rb) = rs.split_at_mut(len * n);
                let (ia, ib) = is.split_at_mut(len * n);
                for k in 0..len {
                    let r = k * n..(k + 1) * n;
                    pair(
                        &mut ra[r.clone()],
                        &mut ia[r.clone()],
                        &mut rb[r.clone()],
                        &mut ib[r],
                        self.cos[k * inc],
                        self.sin[k * inc],
                    );
                }
            }
            len *= 2;
        }
    }
}

#[inline]
fn pair(a: &mut [f64], c: &mut [f64], b: &mut [f64], d: &mut [f64], u: f64, v: f64) {
    let n = a.len();
    assert_eq!(b.len(), n);
    assert_eq!(c.len(), n);
    assert_eq!(d.len(), n);
    // These four non-aliasing slices are deliberately plain loops so the
    // same code is vectorized for simd128 and native host test builds.
    for j in 0..n {
        let (x, y) = (u * b[j] - v * d[j], v * b[j] + u * d[j]);
        b[j] = a[j] - x;
        d[j] = c[j] - y;
        a[j] += x;
        c[j] += y;
    }
}

#[cfg(test)]
mod tests {
    use super::Plan;
    use std::f64::consts::TAU;
    #[test]
    fn compare_to_direct_complex_sum() {
        for n in [8, 16, 32] {
            let mut p = Plan::new(n);
            let freq = TAU / (n as f64);
            for i in 0..n / 2 {
                (p.sin[i], p.cos[i]) = (freq * i as f64).sin_cos();
            }
            let mut a = vec![0.; n * n];
            let mut b = a.clone();
            for j in [0, 1, 2, n - 1, n - 2] {
                for i in 0..n {
                    a[j * n + i] = ((i + 3 * j) as f64).cos();
                    b[j * n + i] = ((3 * i + 7 * j) as f64).sin();
                }
            }
            let (mut re, mut im) = (a.clone(), b.clone());
            p.square(&mut re, &mut im, 2);
            for y in 0..n {
                for x in 0..n {
                    let (mut r, mut s) = (0., 0.);
                    for j in 0..n {
                        for i in 0..n {
                            let (v, u) = (freq * ((x * i + y * j) as f64)).sin_cos();
                            r += a[j * n + i] * u - b[j * n + i] * v;
                            s += a[j * n + i] * v + b[j * n + i] * u;
                        }
                    }
                    assert!((r - re[y * n + x]).hypot(s - im[y * n + x]) < 2e-12);
                }
            }
        }
    }
}
