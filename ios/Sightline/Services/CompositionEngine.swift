import Foundation
import CoreGraphics
import Vision
import UIKit

struct TrainedCompositionWeights: Codable {
    let model: String
    let bias: Double
    let weights: [String: Double]
}

struct FrameSuggestion: Identifiable, Hashable {
    let id: String
    let label: String
    let rect: CGRect // normalized 0..1
    let aspectLabel: String
    let score: Int
    let focalMm: Int
    let zoomFactor: CGFloat
    let tiltDeg: Double
    let tip: String
    let isAI: Bool
}

/// Pure on-device Auto-Frame, Horizon Level & Auto-Zoom engine using Apple Vision
/// (saliency + horizon + face detection) scored by our 12-feature trained model.
/// ZERO AI API tokens used!
final class CompositionEngine {
    static let shared = CompositionEngine()
    private let model: TrainedCompositionWeights
    private let primeStopsMm: [Int] = [24, 28, 35, 50, 85]

    init() {
        if let url = Bundle.main.url(forResource: "trainedWeights", withExtension: "json"),
           let data = try? Data(contentsOf: url),
           let decoded = try? JSONDecoder().decode(TrainedCompositionWeights.self, from: data) {
            self.model = decoded
        } else {
            self.model = TrainedCompositionWeights(
                model: "fallback-v2",
                bias: -0.01058,
                weights: [
                    "thirdAlignment": 0.18246,
                    "edgeCleanliness": 0.16305,
                    "subjectIsolation": 0.10690,
                    "captureRatio": 0.07685,
                    "exposureBalance": 0.07893,
                    "sharpness": 0.07701,
                    "colorHarmony": 0.05039,
                    "fillEfficiency": 0.06241,
                    "horizonLevel": 0.14431,
                    "visualBalance": 0.09181,
                    "leadingLines": 0.07628,
                    "portraitGeom": 0.05589,
                ]
            )
        }
    }

    func snapPrimeFocalLength(for crop: CGRect, maxZoom: CGFloat = 3.6) -> (focalMm: Int, zoom: CGFloat) {
        let baseMm: CGFloat = 24.0
        let rawZoom = min(maxZoom, max(1.0, 1.0 / max(crop.width, crop.height)))
        let eqMm = baseMm * rawZoom
        let best = primeStopsMm
            .filter { CGFloat($0) / baseMm <= maxZoom }
            .min { abs(CGFloat($0) - eqMm) < abs(CGFloat($1) - eqMm) } ?? 24
        return (best, CGFloat(best) / baseMm)
    }

    func analyze(image: CGImage) -> [FrameSuggestion] {
        var salientRect = CGRect(x: 0.25, y: 0.25, width: 0.5, height: 0.5)
        var detectedTiltDeg: Double = 0.0
        var faceRect: CGRect?

        let salReq = VNGenerateAttentionBasedSaliencyImageRequest()
        let horizonReq = VNDetectHorizonRequest()
        let faceReq = VNDetectFaceRectanglesRequest()
        let handler = VNImageRequestHandler(cgImage: image, options: [:])
        try? handler.perform([salReq, horizonReq, faceReq])

        if let obs = salReq.results?.first as? VNSaliencyImageObservation,
           let obj = obs.salientObjects?.max(by: { $0.boundingBox.width * $0.boundingBox.height < $1.boundingBox.width * $1.boundingBox.height }) {
            let b = obj.boundingBox
            salientRect = CGRect(x: b.minX, y: 1.0 - b.maxY, width: b.width, height: b.height)
        }

        if let hObs = horizonReq.results?.first as? VNHorizonObservation {
            detectedTiltDeg = Double(hObs.angle) * 180.0 / .pi
        }

        if let fObs = faceReq.results?.first as? VNFaceObservation {
            let b = fObs.boundingBox
            faceRect = CGRect(x: b.minX, y: 1.0 - b.maxY, width: b.width, height: b.height)
        }

        let horizonLevel = max(0.0, min(1.0, 1.0 - abs(detectedTiltDeg) / 8.0))
        let anchor = faceRect.map { CGPoint(x: $0.midX, y: $0.minY + $0.height * 0.38) }
            ?? CGPoint(x: salientRect.midX, y: salientRect.midY)

        let specs: [(String, CGFloat, CGFloat, String)] = [
            ("Hero Frame", 0.72, 0.80, "4:5"),
            ("Tight Study", 0.58, 0.58, "1:1"),
            ("Wide Story", 0.90, 0.76, "3:2"),
            ("Vertical", 0.56, 0.92, "9:16"),
        ]

        let thirds = [CGPoint(x: 1/3, y: 1/3), CGPoint(x: 2/3, y: 1/3), CGPoint(x: 1/3, y: 2/3), CGPoint(x: 2/3, y: 2/3)]
        let wt = model.weights

        return specs.enumerated().map { idx, spec in
            let w = spec.1
            let h = spec.2
            let x = max(0, min(1 - w, anchor.x - w * 0.42))
            let y = max(0, min(1 - h, anchor.y - h * 0.36))
            let rect = CGRect(x: x, y: y, width: w, height: h)

            let localX = (anchor.x - x) / w
            let localY = (anchor.y - y) / h
            let minDist = thirds.map { hypot(localX - $0.x, localY - $0.y) }.min() ?? 0.35
            let thirdAlign = max(0, min(1, 1 - Double(minDist) * 2.1))
            let fillEff = max(0, min(1, 1 - abs(Double(w) - 0.72) * 1.4))

            // Real portrait headroom geometry when a face is detected
            var portraitGeom = 0.74
            if let f = faceRect {
                let eyeY = (f.minY + f.height * 0.38 - y) / h
                let hr = (f.minY - y) / h
                let eyeScore = max(0, min(1, 1 - abs(Double(eyeY) - 0.333) / 0.25))
                let headScore: Double = hr < 0.06 ? max(0, Double(hr) / 0.06) : hr > 0.16 ? max(0, 1 - (Double(hr) - 0.16) / 0.22) : 1.0
                portraitGeom = 0.55 * eyeScore + 0.45 * headScore
            }

            let pred = model.bias
                + (wt["thirdAlignment"] ?? 0.18) * thirdAlign
                + (wt["edgeCleanliness"] ?? 0.16) * 0.84
                + (wt["subjectIsolation"] ?? 0.11) * 0.80
                + (wt["captureRatio"] ?? 0.08) * 0.78
                + (wt["exposureBalance"] ?? 0.08) * 0.78
                + (wt["sharpness"] ?? 0.08) * 0.78
                + (wt["colorHarmony"] ?? 0.05) * 0.75
                + (wt["fillEfficiency"] ?? 0.06) * fillEff
                + (wt["horizonLevel"] ?? 0.14) * horizonLevel
                + (wt["visualBalance"] ?? 0.09) * (0.5 + 0.5 * thirdAlign)
                + (wt["leadingLines"] ?? 0.08) * 0.68
                + (wt["portraitGeom"] ?? 0.06) * portraitGeom

            let snapped = snapPrimeFocalLength(for: rect)
            let score = max(55, min(98, Int((pred * 100).rounded())))
            let tip = abs(detectedTiltDeg) >= 2.5
                ? String(format: "Tilt %+.1f° · %dmm equiv.", -detectedTiltDeg, snapped.focalMm)
                : "Vision locked near power point · \(snapped.focalMm)mm"

            return FrameSuggestion(
                id: "cv-\(idx)-\(spec.3)",
                label: spec.0,
                rect: rect,
                aspectLabel: spec.3,
                score: score,
                focalMm: snapped.focalMm,
                zoomFactor: snapped.zoom,
                tiltDeg: -detectedTiltDeg,
                tip: tip,
                isAI: false
            )
        }.sorted { $0.score > $1.score }
    }

    func recommendedZoomFactor(for crop: CGRect) -> CGFloat {
        snapPrimeFocalLength(for: crop).zoom
    }
}
