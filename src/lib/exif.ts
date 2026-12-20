import exifr from 'exifr';
import type { PhotoSpecs } from '../types';

export function formatShortDate(date: Date = new Date()): string {
  return date
    .toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    })
    .toUpperCase();
}

export function createCameraSpecs(lensLabel = '24mm f/1.78'): PhotoSpecs {
  return {
    camera: 'iPhone Camera',
    lens: `Main · ${lensLabel}`,
    focalLength: '24mm',
    aperture: 'ƒ/1.8',
    shutter: '1/125s',
    iso: 'ISO 100',
    date: formatShortDate(),
  };
}

function formatExposureTime(val?: number): string {
  if (!val || !Number.isFinite(val)) return '1/125s';
  if (val >= 1) return `${Math.round(val * 10) / 10}s`;
  const denom = Math.max(1, Math.round(1 / val));
  return `1/${denom}s`;
}

export async function extractPhotoSpecs(file: File | Blob): Promise<PhotoSpecs> {
  const fallback = createCameraSpecs();
  try {
    const meta = await exifr.parse(file, {
      pick: [
        'Make',
        'Model',
        'LensModel',
        'FocalLengthIn35mmFormat',
        'FocalLength',
        'FNumber',
        'ExposureTime',
        'ISO',
        'DateTimeOriginal',
      ],
    });
    if (!meta) return fallback;

    const make = typeof meta.Make === 'string' ? meta.Make.trim() : '';
    const model = typeof meta.Model === 'string' ? meta.Model.trim() : '';
    const camera =
      model.length > 0
        ? model.toLowerCase().startsWith(make.toLowerCase())
          ? model
          : `${make} ${model}`.trim()
        : fallback.camera;

    const fl35 = meta.FocalLengthIn35mmFormat ?? meta.FocalLength;
    const focalLength = fl35 ? `${Math.round(Number(fl35))}mm` : fallback.focalLength;
    const aperture = meta.FNumber ? `ƒ/${Number(meta.FNumber).toFixed(1)}` : fallback.aperture;
    const shutter = formatExposureTime(meta.ExposureTime);
    const iso = meta.ISO ? `ISO ${Math.round(Number(meta.ISO))}` : fallback.iso;

    const lens =
      typeof meta.LensModel === 'string' && meta.LensModel.trim().length > 0
        ? meta.LensModel.trim().replace(/^Apple\s+/i, '')
        : `${focalLength} ${aperture}`;

    const rawDate = meta.DateTimeOriginal instanceof Date ? meta.DateTimeOriginal : new Date();

    return {
      camera,
      lens,
      focalLength,
      aperture,
      shutter,
      iso,
      date: formatShortDate(rawDate),
    };
  } catch {
    return fallback;
  }
}
