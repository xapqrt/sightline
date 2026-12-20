import SwiftUI
import PhotosUI

struct ContentView: View {
    @StateObject private var camera = CameraEngine()
    @AppStorage("sightline.geminiApiKey") private var apiKey = ""
    @State private var selectedItem: PhotosPickerItem?
    @State private var activeImage: UIImage?
    @State private var frames: [FrameSuggestion] = []
    @State private var selectedLook: FilmLook = .portra
    @State private var borderStyle: BorderStyle = .specs
    @State private var caption = ""
    @State private var statusLine = "On-device Vision ready · 0 AI tokens"
    @State private var showKeySheet = false

    var body: some View {
        ZStack {
            Color(red: 0.03, green: 0.03, blue: 0.035).ignoresSafeArea()

            VStack(spacing: 14) {
                // Header
                HStack {
                    Text("SIGHTLINE")
                        .font(.system(size: 13, weight: .bold))
                        .tracking(2.4)
                    Spacer()
                    Button { showKeySheet = true } label: {
                        Label(apiKey.isEmpty ? "SET AI" : "AI ON", systemImage: "sparkles")
                            .font(.system(size: 11, weight: .bold, design: .monospaced))
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(Color.orange.opacity(0.18))
                            .foregroundStyle(.orange)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                    }
                }
                .padding(.horizontal)

                // Canvas / Preview
                ZStack {
                    if let img = activeImage {
                        let graded = DarkroomEngine.shared.applyLook(selectedLook, to: img)
                        let framed = DarkroomEngine.shared.renderBorder(image: graded, style: borderStyle, caption: caption)
                        Image(uiImage: framed)
                            .resizable()
                            .scaledToFit()
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                    } else {
                        RoundedRectangle(cornerRadius: 16)
                            .fill(Color(white: 0.08))
                            .overlay(
                                VStack(spacing: 10) {
                                    Image(systemName: "camera.viewfinder")
                                        .font(.system(size: 38))
                                        .foregroundStyle(.orange)
                                    Text("Import a photo or shoot live")
                                        .font(.footnote)
                                        .foregroundStyle(.secondary)
                                }
                            )
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .padding(.horizontal)

                Text(statusLine)
                    .font(.system(size: 11, design: .monospaced))
                    .foregroundStyle(.secondary)

                // Film Looks strip
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(FilmLook.allCases) { look in
                            Button(look.displayName) { selectedLook = look }
                                .font(.system(size: 11, weight: .semibold))
                                .padding(.horizontal, 12)
                                .padding(.vertical, 7)
                                .background(selectedLook == look ? Color.orange : Color(white: 0.14))
                                .foregroundStyle(selectedLook == look ? .black : .white)
                                .clipShape(Capsule())
                        }
                    }
                    .padding(.horizontal)
                }

                // Controls row
                HStack(spacing: 10) {
                    PhotosPicker(selection: $selectedItem, matching: .images) {
                        Label("Import", systemImage: "photo.on.rectangle")
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 12)
                            .background(Color(white: 0.14))
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                    }

                    Button {
                        if let img = activeImage {
                            activeImage = DarkroomEngine.shared.autoEnhance(image: img)
                            statusLine = "Auto-enhanced via CoreImage (0 AI tokens)"
                        }
                    } label: {
                        Label("Auto", systemImage: "wand.and.stars")
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 12)
                            .background(Color(white: 0.14))
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                    }

                    Button { runAiPick() } label: {
                        Label("AI Pick", systemImage: "sparkles")
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 12)
                            .background(Color.orange)
                            .foregroundStyle(.black)
                            .fontWeight(.bold)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                }
                .padding(.horizontal)
                .padding(.bottom, 10)
            }
        }
        .onChange(of: selectedItem) { _, item in
            Task {
                if let data = try? await item?.loadTransferable(type: Data.self),
                   let img = UIImage(data: data) {
                    activeImage = img
                    if let cg = img.cgImage {
                        frames = CompositionEngine.shared.analyze(image: cg)
                        if let best = frames.first {
                            let z = CompositionEngine.shared.recommendedZoomFactor(for: best.rect)
                            camera.setZoom(z)
                            statusLine = "CV Best: \(best.aspectLabel) (\(best.score)) · Auto-Zoom \(String(format: "%.1fx", z))"
                        }
                    }
                }
            }
        }
        .sheet(isPresented: $showKeySheet) {
            NavigationStack {
                Form {
                    Section("Free Gemini API Key") {
                        SecureField("AIzaSy...", text: $apiKey)
                            .font(.system(.body, design: .monospaced))
                    }
                    Section {
                        Text("Scripts handle auto-zoom, auto-exposure, Vision saliency, film looks, and EXIF borders locally. Gemini only picks the hero crop, look, and caption.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }
                .navigationTitle("Gemini AI")
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") { showKeySheet = false }
                    }
                }
            }
        }
    }

    private func runAiPick() {
        guard let img = activeImage else { return }
        guard !apiKey.isEmpty else {
            showKeySheet = true
            return
        }
        statusLine = "Reranking top crops with Gemini..."
        Task {
            do {
                let pick = try await GeminiService.shared.rerankCandidates(
                    image: img,
                    candidates: frames,
                    apiKey: apiKey
                )
                if let look = FilmLook(rawValue: pick.look) {
                    selectedLook = look
                }
                caption = pick.caption
                let chosen = frames.indices.contains(pick.pick) ? frames[pick.pick] : frames.first
                let focalNote = chosen.map { "\($0.aspectLabel) \($0.focalMm)mm" } ?? "best frame"
                statusLine = "AI Pick: \(pick.title) · \(focalNote) · \(pick.look.uppercased())"
            } catch {
                statusLine = "Gemini error: \(error.localizedDescription)"
            }
        }
    }
}
