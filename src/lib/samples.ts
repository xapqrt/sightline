import type { SampleScene } from '../types';

export const SAMPLE_SCENES: SampleScene[] = [
  {
    id: 'tokyo-alley',
    title: 'Tokyo Dusk',
    subtitle: 'Street · Lanterns',
    url: '/samples/tokyo-alley.jpg',
    specs: {
      camera: 'Leica Q3',
      lens: 'Summilux 28mm f/1.7',
      focalLength: '28mm',
      aperture: 'ƒ/2.0',
      shutter: '1/60s',
      iso: 'ISO 800',
      date: 'DEC 20, 2026',
    },
  },
  {
    id: 'sunlit-cafe',
    title: 'Sunlit Café',
    subtitle: 'Still Life · Shadows',
    url: '/samples/sunlit-cafe.jpg',
    specs: {
      camera: 'Fujifilm X100VI',
      lens: 'Fujinon 23mm f/2',
      focalLength: '35mm',
      aperture: 'ƒ/2.8',
      shutter: '1/250s',
      iso: 'ISO 200',
      date: 'DEC 20, 2026',
    },
  },
  {
    id: 'coastal-cliff',
    title: 'Coastline',
    subtitle: 'Landscape · Golden Hour',
    url: '/samples/coastal-cliff.jpg',
    specs: {
      camera: 'iPhone 16 Pro',
      lens: 'Main Camera 24mm',
      focalLength: '24mm',
      aperture: 'ƒ/1.8',
      shutter: '1/500s',
      iso: 'ISO 64',
      date: 'DEC 20, 2026',
    },
  },
];
