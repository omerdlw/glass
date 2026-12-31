//! Port of the pixel loops in `src/refraction/maps.ts`.

use crate::corner::Probe;

pub const STEPS: usize = 512;
const RIM_SAMPLES: usize = 4;

/// `powf` is a slow library call in WebAssembly, unlike in V8, and the optics
/// mostly raise to small whole or quarter powers: spell those out.
fn pow(x: f64, e: f64) -> f64 {
    if e == 1.0 {
        x
    } else if e == 2.0 {
        x * x
    } else if e == 3.0 {
        x * x * x
    } else if e == 4.0 {
        (x * x) * (x * x)
    } else if e == 5.0 {
        (x * x) * (x * x) * x
    } else if e == 1.5 {
        x * x.sqrt()
    } else if e == 0.25 {
        x.sqrt().sqrt()
    } else if e == -0.75 {
        1.0 / (x.sqrt() * x.sqrt().sqrt())
    } else {
        x.powf(e)
    }
}

#[derive(Clone, Copy)]
pub struct Shape {
    pub slice: f64,
    pub radius: f64,
    pub bezel: f64,
    pub density: f64,
}

pub struct Glass {
    pub ior: f64,
    pub thickness: f64,
    pub power: f64,
}

pub struct Light {
    pub angle: f64,
    pub key: f64,
    pub fill: f64,
    pub focus: f64,
    pub ambient: f64,
    pub glare: f64,
    pub spread: f64,
}

impl Shape {
    fn side(&self) -> f64 {
        self.slice * 2.0 + 2.0
    }

    pub fn size(&self) -> usize {
        (self.side() * self.density).round() as usize
    }

    fn probe(&self) -> Probe {
        Probe::new(self.side(), self.side(), self.radius)
    }
}

impl Glass {
    fn tilt(&self, t: f64) -> f64 {
        let s = 1.0 - t.clamp(0.0, 1.0);
        let base = 1.0 - pow(s, self.power);
        let slope = if base > 0.0 {
            pow(s, self.power - 1.0) * pow(base, 1.0 / self.power - 1.0)
        } else {
            f64::INFINITY
        };
        (self.thickness * slope).atan()
    }
}

fn fresnel(ior: f64, cosine: f64) -> f64 {
    let f0 = ((ior - 1.0) / (ior + 1.0)).powi(2);
    f0 + (1.0 - f0) * pow(1.0 - cosine.clamp(0.0, 1.0), 5.0)
}

fn mask(shape: &Shape, out: &mut Vec<u8>, shade: impl Fn(f64, f64, f64) -> f64) {
    let size = shape.size();
    let density = shape.density;
    let probe = shape.probe();
    let half = shape.side() / 2.0;
    let shaded = |px: f64, py: f64| {
        let (depth, nx, ny) = probe.at(px, py);
        if depth <= 0.0 {
            0.0
        } else {
            shade(depth, nx, ny).clamp(0.0, 1.0)
        }
    };
    let step = 1.0 / (density * RIM_SAMPLES as f64);
    out.clear();
    out.reserve(size * size * 4);
    for y in 0..size {
        let cy = (y as f64 + 0.5) / density - half;
        for x in 0..size {
            let cx = (x as f64 + 0.5) / density - half;
            let depth = probe.at(cx, cy).0;
            let lit = if depth.abs() < 1.0 {
                let mut sum = 0.0;
                for j in 0..RIM_SAMPLES {
                    let py = y as f64 / density + (j as f64 + 0.5) * step - half;
                    for i in 0..RIM_SAMPLES {
                        sum += shaded(x as f64 / density + (i as f64 + 0.5) * step - half, py);
                    }
                }
                sum / (RIM_SAMPLES * RIM_SAMPLES) as f64
            } else if depth > 0.0 {
                shaded(cx, cy)
            } else {
                0.0
            };
            let value = (lit as f32 as f64 * 255.0).round() as u8;
            out.extend_from_slice(&[value, value, value, 255]);
        }
    }
}

pub fn edge_light(shape: &Shape, glass: &Glass, light: &Light, out: &mut Vec<u8>) {
    let turn = light.angle.to_radians();
    let (lx, ly) = (turn.sin(), -turn.cos());
    let f0 = fresnel(glass.ior, 1.0);
    mask(shape, out, |depth, nx, ny| {
        let tilt = glass.tilt(depth / shape.bezel.max(1.0));
        let rim = (fresnel(glass.ior, tilt.cos()) - f0) / (1.0 - f0);
        let facing = nx * lx + ny * ly;
        let key = pow(facing.max(0.0), light.focus);
        let fill = pow((-facing).max(0.0), light.focus);
        // The soft wash is off by default: skip its work then.
        let wash_light = if light.glare == 0.0 {
            0.0
        } else {
            let fade = pow((1.0 - depth / (shape.slice - 1.0).max(1.0)).max(0.0), 1.5);
            let band = (-depth / (shape.bezel * light.spread).max(0.5)).exp() * fade;
            let glow = pow(facing.max(0.0), light.focus * 0.5);
            let wash = pow((-facing).max(0.0), light.focus * 0.5);
            light.glare * band * (glow + 0.35 * wash)
        };
        rim * (light.key * key + light.fill * fill + light.ambient)
            + wash_light
            + tilt.sin() * light.ambient * 0.25 * (1.0 - depth / shape.bezel.max(1.0)).max(0.0)
    });
}

fn ign(x: f64, y: f64) -> f64 {
    let f = 0.06711056 * x + 0.00583715 * y;
    let g = 52.9829189 * (f - f.floor());
    g - g.floor()
}

fn r1(n: f64) -> f64 {
    let f = 0.5 + 0.6180339887 * n;
    f - f.floor()
}

pub fn refraction(shape: &Shape, curve: &[f64; STEPS + 1], out: &mut Vec<u8>) {
    let size = shape.size();
    let density = shape.density;
    let side = shape.side();
    let probe = shape.probe();
    let corner = (shape.slice * (size as f64 / side)).round() as usize;
    let far = size.saturating_sub(corner);
    out.clear();
    out.reserve(size * size * 4);
    for y in 0..size {
        let py = (y as f64 + 0.5) / density - side / 2.0;
        for x in 0..size {
            let (depth, nx, ny) = probe.at((x as f64 + 0.5) / density - side / 2.0, py);
            let (mut sx, mut sy) = (0.0, 0.0);
            if depth > -0.5 / density && depth < shape.bezel {
                let at = (depth.max(0.0) / shape.bezel).clamp(0.0, 1.0) * STEPS as f64;
                let low = at.floor() as usize;
                let high = (low + 1).min(STEPS);
                let magnitude = curve[low] + (curve[high] - curve[low]) * (at - low as f64);
                sx = (-nx * magnitude) as f32 as f64;
                sy = (-ny * magnitude) as f32 as f64;
            }
            let middle_x = x >= corner && x < far;
            let middle_y = y >= corner && y < far;
            let noise = if middle_x && !middle_y {
                r1(y as f64)
            } else if middle_y && !middle_x {
                r1(x as f64)
            } else {
                ign(x as f64, y as f64)
            };
            // `as u8` saturates, as Uint8ClampedArray does.
            out.extend_from_slice(&[
                (128.0 + sx * 127.0 + noise).floor() as u8,
                (128.0 + sy * 127.0 + noise).floor() as u8,
                128,
                255,
            ]);
        }
    }
}
