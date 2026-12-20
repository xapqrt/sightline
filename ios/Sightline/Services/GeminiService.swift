import Foundation
import UIKit

struct GeminiRerankResult: Codable {
    let pick: Int
    let alt: Int?
    let look: String
    let title: String
    let caption: String
    let tip: String
}

/// Ultra-light Gemini Free API reranker (~75% fewer tokens).
/// Sends a 512px JPEG + top-6 math-proposed crops.
/// Gemini ONLY picks the winner index, film look, title, caption, and tip.
final class GeminiService {
    static let shared = GeminiService()

    private func resizedJpeg(_ image: UIImage, maxEdge: CGFloat = 512) -> Data? {
        let size = image.size
        let scale = min(1.0, maxEdge / max(size.width, size.height))
        let target = CGSize(width: max(128, size.width * scale), height: max(128, size.height * scale))
        let renderer = UIGraphicsImageRenderer(size: target)
        let scaled = renderer.image { _ in image.draw(in: CGRect(origin: .zero, size: target)) }
        return scaled.jpegData(compressionQuality: 0.68)
    }

    func rerankCandidates(
        image: UIImage,
        candidates: [FrameSuggestion],
        apiKey: String,
        model: String = "gemini-2.5-flash"
    ) async throws -> GeminiRerankResult {
        guard let jpeg = resizedJpeg(image, maxEdge: 512) else {
            throw URLError(.cannotDecodeContentData)
        }
        let b64 = jpeg.base64EncodedString()
        let urlString = "https://generativelanguage.googleapis.com/v1beta/models/\(model):generateContent?key=\(apiKey)"
        guard let url = URL(string: urlString) else { throw URLError(.badURL) }

        let candList = candidates.prefix(6).enumerated().map { i, c in
            let r = c.rect
            return "C\(i) \(c.aspectLabel) \(c.focalMm)mm score=\(c.score) [\(Int(r.minY*1000)),\(Int(r.minX*1000)),\(Int(r.maxY*1000)),\(Int(r.maxX*1000))]"
        }.joined(separator: "\n")

        let prompt = """
        Pick the best crop by index, film look, title, caption, and tip. DO NOT invent coordinates.
        Candidates:
        \(candList)
        Return raw JSON only:
        {"pick":0,"alt":1,"look":"portra|gold|cinestill|trix|velvia|matte|noir|natural","title":"2-4 words","caption":"3-6 words","tip":"max 10 words"}
        """

        let body: [String: Any] = [
            "contents": [[
                "parts": [
                    ["text": prompt],
                    ["inline_data": ["mime_type": "image/jpeg", "data": b64]],
                ],
            ]],
            "generationConfig": [
                "temperature": 0.25,
                "maxOutputTokens": 150,
                "responseMimeType": "application/json",
            ],
        ]

        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (data, response) = try await URLSession.shared.data(for: req)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }

        let root = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        let candidatesJson = root?["candidates"] as? [[String: Any]]
        let content = candidatesJson?.first?["content"] as? [String: Any]
        let parts = content?["parts"] as? [[String: Any]]
        let text = (parts?.first?["text"] as? String ?? "{}")
            .replacingOccurrences(of: "```json", with: "")
            .replacingOccurrences(of: "```", with: "")
            .trimmingCharacters(in: .whitespacesAndNewlines)

        return try JSONDecoder().decode(GeminiRerankResult.self, from: Data(text.utf8))
    }
}
