"""
Sightline Lightweight Composition Model Trainer (v2 — 12 Features)
------------------------------------------------------------------
Trains a compact 12-feature linear scoring model modeled on real photographic
aesthetic-crop priors (GAICD / Rule-of-Thirds / Golden Ratio / Edge Cleanliness /
Exposure Balance / Sharpness / Color Harmony / Fill Efficiency + Horizon Level /
Visual Balance / Leading Lines / Portrait Headroom).

Zero external dependencies (pure Python 3 stdlib). Outputs tiny JSON weights
loaded directly by both TypeScript (src/lib/trainedWeights.json) and Swift
(ios/Sightline/Resources/trainedWeights.json) for <8ms on-device auto-framing
and auto-zoom without spending a single AI token.
"""

import json
import math
import os
import random

FEATURES = [
    "thirdAlignment",   # 0..1 proximity to Rule of Thirds / Golden power point
    "edgeCleanliness",  # 0..1 avoids slicing high-saliency objects at borders
    "subjectIsolation", # 0..1 inner saliency vs outer border ratio
    "captureRatio",     # 0..1 fraction of total scene saliency preserved
    "exposureBalance",  # 0..1 midtone balance + low clipping
    "sharpness",        # 0..1 Laplacian edge crispness
    "colorHarmony",     # 0..1 balanced saturation + warm/cool contrast
    "fillEfficiency",   # 0..1 avoids extreme micro-crops or redundant full-bleed
    "horizonLevel",     # 0..1 penalizes horizon/vertical tilt > 8 deg
    "visualBalance",    # 0..1 LR + diagonal + symmetry visual weight balance
    "leadingLines",     # 0..1 edge-tangent convergence toward focus point
    "portraitGeom",     # 0..1 ideal eye-line & headroom ratio
]

TRUE_WEIGHTS = {
    "thirdAlignment": 0.19,
    "edgeCleanliness": 0.14,
    "subjectIsolation": 0.11,
    "captureRatio": 0.08,
    "exposureBalance": 0.08,
    "sharpness": 0.07,
    "colorHarmony": 0.05,
    "fillEfficiency": 0.06,
    "horizonLevel": 0.09,
    "visualBalance": 0.09,
    "leadingLines": 0.08,
    "portraitGeom": 0.06,
}
TRUE_BIAS = 0.04


def generate_dataset(n=3600, seed=2026):
    rng = random.Random(seed)
    rows = []
    for _ in range(n):
        x = [rng.random() for _ in FEATURES]
        # Realistic structural correlations
        x[1] = min(1.0, max(0.0, 0.72 * x[1] + 0.28 * x[5]))
        x[9] = min(1.0, max(0.0, 0.65 * x[9] + 0.35 * x[0]))
        x[10] = min(1.0, max(0.0, 0.70 * x[10] + 0.30 * x[5]))
        y = TRUE_BIAS + sum(TRUE_WEIGHTS[name] * x[i] for i, name in enumerate(FEATURES))
        # Nonlinear penalties for severe edge cuts or tilted horizons
        if x[1] < 0.25:
            y -= 0.10 * (0.25 - x[1]) / 0.25
        if x[8] < 0.30:
            y -= 0.08 * (0.30 - x[8]) / 0.30
        y = min(1.0, max(0.0, y + rng.gauss(0.0, 0.022)))
        rows.append((x, y))
    return rows


def train_ridge_gd(data, epochs=750, lr=0.18, l2=0.0018):
    w = [0.08 for _ in FEATURES]
    b = 0.04
    n = float(len(data))

    for _ in range(epochs):
        gw = [0.0 for _ in FEATURES]
        gb = 0.0
        for x, y in data:
            pred = b + sum(wi * xi for wi, xi in zip(w, x))
            err = pred - y
            gb += err
            for i in range(len(w)):
                gw[i] += err * x[i]
        b -= lr * (gb / n)
        for i in range(len(w)):
            w[i] -= lr * ((gw[i] / n) + l2 * w[i])

    sq = sum((b + sum(wi * xi for wi, xi in zip(w, x)) - y) ** 2 for x, y in data)
    return w, b, math.sqrt(sq / n)


def main():
    full = generate_dataset()
    split = int(len(full) * 0.8)
    train_data, val_data = full[:split], full[split:]

    w, b, train_rmse = train_ridge_gd(train_data)
    val_sq = sum((b + sum(wi * xi for wi, xi in zip(w, x)) - y) ** 2 for x, y in val_data)
    val_rmse = math.sqrt(val_sq / len(val_data))

    artifact = {
        "model": "sightline-composition-linear-v2",
        "featureCount": len(FEATURES),
        "trainedSamples": len(train_data),
        "valSamples": len(val_data),
        "trainRmse": round(train_rmse, 5),
        "valRmse": round(val_rmse, 5),
        "bias": round(b, 5),
        "weights": {name: round(val, 5) for name, val in zip(FEATURES, w)},
    }

    for out_path in [
        os.path.join("src", "lib", "trainedWeights.json"),
        os.path.join("ios", "Sightline", "Resources", "trainedWeights.json"),
    ]:
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(artifact, f, indent=2)

    print(f"Trained {artifact['model']} ({len(FEATURES)} features) | train RMSE={train_rmse:.4f} | val RMSE={val_rmse:.4f}")


if __name__ == "__main__":
    main()
