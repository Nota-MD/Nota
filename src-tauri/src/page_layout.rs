use serde::Deserialize;

const MAX_MARGIN_PX: f64 = 400.0;
const MIN_SCALE: f64 = 0.5;
const MAX_SCALE: f64 = 3.0;

#[derive(Debug, Clone, Copy, PartialEq, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PageMargins {
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
    pub left: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MarginFrame {
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
    pub left: f64,
}

impl PageMargins {
    pub fn normalized(self) -> Self {
        Self {
            top: clamp_margin(self.top),
            right: clamp_margin(self.right),
            bottom: clamp_margin(self.bottom),
            left: clamp_margin(self.left),
        }
    }

    pub fn millimeters(self) -> MarginFrame {
        let value = self.normalized();
        let convert = |pixels: f64| pixels * 25.4 / 96.0;
        MarginFrame {
            top: convert(value.top),
            right: convert(value.right),
            bottom: convert(value.bottom),
            left: convert(value.left),
        }
    }

    pub fn twips(self) -> MarginFrame {
        let value = self.normalized();
        let convert = |pixels: f64| pixels * 15.0;
        MarginFrame {
            top: convert(value.top),
            right: convert(value.right),
            bottom: convert(value.bottom),
            left: convert(value.left),
        }
    }

    pub fn centimeters(self) -> MarginFrame {
        let value = self.normalized();
        let convert = |pixels: f64| pixels * 2.54 / 96.0;
        MarginFrame {
            top: convert(value.top),
            right: convert(value.right),
            bottom: convert(value.bottom),
            left: convert(value.left),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ExportPageLayout {
    pub margins: Option<PageMargins>,
    pub scale: Option<f64>,
}

impl ExportPageLayout {
    pub fn scale(self) -> f64 {
        clamp_scale(self.scale.unwrap_or(1.0))
    }

    pub fn margins(self) -> Option<PageMargins> {
        self.margins.map(PageMargins::normalized)
    }

    pub fn is_identity(self) -> bool {
        self.margins().is_none() && (self.scale() - 1.0).abs() < 0.0001
    }
}

fn clamp_margin(value: f64) -> f64 {
    if !value.is_finite() {
        return 0.0;
    }
    value.clamp(0.0, MAX_MARGIN_PX)
}

fn clamp_scale(value: f64) -> f64 {
    if !value.is_finite() {
        return 1.0;
    }
    value.clamp(MIN_SCALE, MAX_SCALE)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn margins_convert_between_editor_pixels_and_print_units() {
        let margins = PageMargins {
            top: 48.0,
            right: 56.0,
            bottom: 120.0,
            left: 56.0,
        };
        let mm = margins.millimeters();
        assert!((mm.top - 12.7).abs() < 0.001);
        assert!((mm.right - 14.8167).abs() < 0.001);
        assert!((mm.bottom - 31.75).abs() < 0.001);
        assert!((margins.twips().left - 840.0).abs() < 0.001);
        assert_eq!(margins.centimeters().right, 56.0 * 2.54 / 96.0);
    }

    #[test]
    fn layout_values_are_clamped_before_use() {
        let layout = ExportPageLayout {
            margins: Some(PageMargins {
                top: -10.0,
                right: 900.0,
                bottom: f64::NAN,
                left: 42.0,
            }),
            scale: Some(50.0),
        };
        let margins = layout.margins().expect("margins");
        assert_eq!(margins.top, 0.0);
        assert_eq!(margins.right, 400.0);
        assert_eq!(margins.bottom, 0.0);
        assert_eq!(margins.left, 42.0);
        assert_eq!(layout.scale(), 3.0);
        assert!(!layout.is_identity());
        assert!(ExportPageLayout::default().is_identity());
    }
}
