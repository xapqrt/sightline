import AVFoundation
import UIKit

/// Hardware AVFoundation camera with automatic optical zoom ramping,
/// continuous auto-exposure, tap-to-focus, and photo capture.
final class CameraEngine: NSObject, ObservableObject {
    let session = AVCaptureSession()
    private let output = AVCapturePhotoOutput()
    private var videoDevice: AVCaptureDevice?
    private var captureCompletion: ((UIImage?) -> Void)?

    @Published var isAuthorized = false
    @Published var currentZoom: CGFloat = 1.0
    @Published var exposureBias: Float = 0.0

    func configure() {
        AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
            DispatchQueue.main.async {
                self?.isAuthorized = granted
                if granted { self?.setupSession() }
            }
        }
    }

    private func setupSession() {
        session.beginConfiguration()
        session.sessionPreset = .photo

        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
              let input = try? AVCaptureDeviceInput(device: device),
              session.canAddInput(input),
              session.canAddOutput(output) else {
            session.commitConfiguration()
            return
        }

        videoDevice = device
        session.addInput(input)
        session.addOutput(output)
        session.commitConfiguration()

        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            self?.session.startRunning()
        }
    }

    /// Smoothly ramps hardware optical/digital zoom for Auto-Zoom framing
    func setZoom(_ factor: CGFloat, animated: Bool = true) {
        guard let device = videoDevice else { return }
        let clamped = max(1.0, min(device.activeFormat.videoMaxZoomFactor, factor))
        try? device.lockForConfiguration()
        if animated {
            device.ramp(toVideoZoomFactor: clamped, withRate: 4.0)
        } else {
            device.videoZoomFactor = clamped
        }
        device.unlockForConfiguration()
        DispatchQueue.main.async { self.currentZoom = clamped }
    }

    func setExposureBias(_ ev: Float) {
        guard let device = videoDevice else { return }
        let clamped = max(device.minExposureTargetBias, min(device.maxExposureTargetBias, ev))
        try? device.lockForConfiguration()
        device.setExposureTargetBias(clamped)
        device.unlockForConfiguration()
        DispatchQueue.main.async { self.exposureBias = clamped }
    }

    func capture(completion: @escaping (UIImage?) -> Void) {
        captureCompletion = completion
        let settings = AVCapturePhotoSettings()
        output.capturePhoto(with: settings, delegate: self)
    }
}

extension CameraEngine: AVCapturePhotoCaptureDelegate {
    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        guard error == nil, let data = photo.fileDataRepresentation(), let img = UIImage(data: data) else {
            captureCompletion?(nil)
            return
        }
        captureCompletion?(img)
        captureCompletion = nil
    }
}
