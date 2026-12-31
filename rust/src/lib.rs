//! Map pixel loops for `@omerdlw/glass`, exported to WebAssembly without
//! bindings: each call fills one shared buffer and returns its address. The
//! bitmap is `size * size * 4` bytes and stays valid until the next call.

mod corner;
mod maps;

use maps::{Glass, Light, Shape};
use std::cell::RefCell;

thread_local! {
    static BUFFER: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static CURVE: RefCell<[f64; maps::STEPS + 1]> = const { RefCell::new([0.0; maps::STEPS + 1]) };
}

fn fill(draw: impl FnOnce(&mut Vec<u8>)) -> *const u8 {
    BUFFER.with_borrow_mut(|buffer| {
        draw(buffer);
        buffer.as_ptr()
    })
}

/// Where the caller writes the pull, from the rim inwards, before it draws a
/// refraction: `maps.ts` alone knows how to work it out.
#[no_mangle]
pub extern "C" fn curve() -> *mut f64 {
    CURVE.with_borrow_mut(|curve| curve.as_mut_ptr())
}

#[no_mangle]
pub extern "C" fn draw_refraction(slice: f64, radius: f64, bezel: f64, density: f64) -> *const u8 {
    let shape = Shape { slice, radius, bezel, density };
    CURVE.with_borrow(|curve| fill(|out| maps::refraction(&shape, curve, out)))
}

#[no_mangle]
pub extern "C" fn draw_edge_light(
    slice: f64,
    radius: f64,
    bezel: f64,
    density: f64,
    ior: f64,
    thickness: f64,
    power: f64,
    angle: f64,
    key: f64,
    fill_light: f64,
    focus: f64,
    ambient: f64,
    glare: f64,
    spread: f64,
) -> *const u8 {
    let shape = Shape { slice, radius, bezel, density };
    let glass = Glass { ior, thickness, power };
    let light = Light { angle, key, fill: fill_light, focus, ambient, glare, spread };
    fill(|out| maps::edge_light(&shape, &glass, &light, out))
}
