//! The rounded rect the maps are drawn for, with circular corners.

fn sign_or_one(v: f64) -> f64 {
    if v < 0.0 { -1.0 } else { 1.0 }
}

/// Depth (positive inside) and outward unit normal of a rect centred on the origin.
pub struct Probe {
    width: f64,
    height: f64,
    radius: f64,
}

impl Probe {
    pub fn new(width: f64, height: f64, radius: f64) -> Self {
        let radius = radius.min(width / 2.0).min(height / 2.0);
        Probe { width, height, radius }
    }

    pub fn at(&self, px: f64, py: f64) -> (f64, f64, f64) {
        let r = self.radius;
        let qx = px.abs() - (self.width / 2.0 - r);
        let qy = py.abs() - (self.height / 2.0 - r);
        let (ox, oy) = (qx.max(0.0), qy.max(0.0));
        let outside = ox.hypot(oy);
        let depth = r - outside - qx.max(qy).min(0.0);
        let (nx, ny) = if ox > 0.0 && oy > 0.0 {
            (ox / outside, oy / outside)
        } else if qx > qy {
            (1.0, 0.0)
        } else {
            (0.0, 1.0)
        };
        (depth, nx * sign_or_one(px), ny * sign_or_one(py))
    }
}
