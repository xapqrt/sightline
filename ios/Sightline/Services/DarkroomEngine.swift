import CoreImage
import CoreImage.CIFilterBuiltins
import UIKit

enum FilmLook: String, CaseIterable, Identifiable {
    case natural, portra, gold, cinestill, trix, velvia, matte, noir
    var id: String { rawValue }
    var displayName: String { rawValue.capitalized }
}

enum BorderStyle: String, CaseIterable, Identifiable {
    case plain, white, paper, black, negative, specs
    var id: String { rawValue }
}

/// Pure deterministic CoreImage darkroom + EXIF Specs border renderer.
/// Zero AI calls — GPU-accelerated on iPhone.
final class DarkroomEngine {
    static let shared = DarkroomEngine()
    private let context = CIContext()

    func autoEnhance(image: UIImage) -> UIImage {
        guard let ci = CIImage(image: image) else { return image }
        let filters = ci.autoAdjustmentFilters(options: [.enhance: true])
        var out = ci
        for f in filters {
            f.setValue(out, forKey: kCIInputImageKey)
            if let result = f.outputImage { out = result }
        }
        guard let cg = context.createCGImage(out, from: out.extent) else { return image }
        return UIImage(cgImage: cg, scale: image.scale, orientation: image.imageOrientation)
    }

    func applyLook(_ look: FilmLook, to image: UIImage) -> UIImage {
        guard let ci = CIImage(image: image) else { return image }
        var out = ci

        let colorControls = CIFilter.colorControls()
        colorControls.inputImage = out
        switch look {
        case .natural:
            break
        case .portra:
            colorControls.contrast = 1.06
            colorControls.saturation = 0.92
            out = applyTemp(colorControls.outputImage ?? out, kelvin: 5800)
        case .gold:
            colorControls.contrast = 1.12
            colorControls.saturation = 1.14
            out = applyTemp(colorControls.outputImage ?? out, kelvin: 5200)
        case .cinestill:
            colorControls.contrast = 1.18
            colorControls.saturation = 1.08
            out = applyTemp(colorControls.outputImage ?? out, kelvin: 7400)
        case .trix:
            colorControls.contrast = 1.28
            colorControls.saturation = 0
            out = colorControls.outputImage ?? out
        case .velvia:
            colorControls.contrast = 1.20
            colorControls.saturation = 1.28
            out = colorControls.outputImage ?? out
        case .matte:
            colorControls.contrast = 0.90
            colorControls.saturation = 0.82
            out = colorControls.outputImage ?? out
        case .noir:
            colorControls.contrast = 1.42
            colorControls.brightness = -0.05
            colorControls.saturation = 0
            out = colorControls.outputImage ?? out
        }

        guard let cg = context.createCGImage(out, from: out.extent) else { return image }
        return UIImage(cgImage: cg, scale: image.scale, orientation: image.imageOrientation)
    }

    private func applyTemp(_ input: CIImage, kelvin: CGFloat) -> CIImage {
        let temp = CIFilter.temperatureAndTint()
        temp.inputImage = input
        temp.neutral = CIVector(x: 6500, y: 0)
        temp.targetNeutral = CIVector(x: kelvin, y: 0)
        return temp.outputImage ?? input
    }

    func renderBorder(
        image: UIImage,
        style: BorderStyle,
        caption: String,
        specsLine: String = "24mm  ƒ/1.8  1/125s  ISO 100"
    ) -> UIImage {
        guard style != .plain else { return image }
        let base = min(image.size.width, image.size.height)
        let pad = base * 0.055
        let footer = style == .specs ? base * 0.15 : pad
        let size = CGSize(width: image.size.width + pad * 2, height: image.size.height + pad + footer)

        let renderer = UIGraphicsImageRenderer(size: size)
        return renderer.image { ctx in
            let bg: UIColor = (style == .black || style == .negative)
                ? UIColor(white: 0.05, alpha: 1)
                : (style == .paper ? UIColor(red: 0.95, green: 0.93, blue: 0.89, alpha: 1) : .white)
            bg.setFill()
            ctx.fill(CGRect(origin: .zero, size: size))
            image.draw(in: CGRect(x: pad, y: pad, width: image.size.width, height: image.size.height))

            if style == .specs {
                let yMid = pad + image.size.height + footer * 0.5
                let titleAttr: [NSAttributedString.Key: Any] = [
                    .font: UIFont.systemFont(ofSize: max(12, footer * 0.22), weight: .semibold),
                    .foregroundColor: UIColor(white: 0.1, alpha: 1),
                ]
                let subAttr: [NSAttributedString.Key: Any] = [
                    .font: UIFont.monospacedSystemFont(ofSize: max(10, footer * 0.15), weight: .medium),
                    .foregroundColor: UIColor(white: 0.42, alpha: 1),
                ]
                (caption.isEmpty ? "iPhone Camera" : caption).draw(at: CGPoint(x: pad, y: yMid - footer * 0.22), withAttributes: titleAttr)
                specsLine.draw(at: CGPoint(x: pad, y: yMid + footer * 0.08), withAttributes: subAttr)
            }
        }
    }
}
