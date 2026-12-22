/**
 * 32 offline "What to Shoot" shot recipes.
 * Zero network calls, zero AI tokens. Deterministic selection via `pickRecipes`.
 */

import type { LightPhaseName } from './sun';

export type RecipeLens = 24 | 28 | 35 | 50 | 85;
export type RecipeGrid = 'thirds' | 'golden' | 'cross' | 'diagonal' | 'off';

export interface ShotRecipe {
  id: string;
  title: string;
  phases: LightPhaseName[];
  summary: string;
  steps: string[];
  lens?: RecipeLens;
  grid?: RecipeGrid;
  exposureHint: string;
  why: string;
}

export const SHOT_RECIPES: ShotRecipe[] = [
  // ── Golden hour (8) ────────────────────────────────────────────────────────
  {
    id: 'gh-backlight-glow',
    title: 'Golden backlight halo',
    phases: ['goldenHour'],
    summary: 'Put the low sun just behind your subject to rim-light hair, edges, or leaves.',
    steps: [
      'Walk around until the sun sits right behind the subject shoulder.',
      'Step slightly left or right to hide the hottest glare behind them.',
      'Expose for the face or edge highlight and let the background glow.',
    ],
    lens: 85,
    grid: 'thirds',
    exposureHint: '−0.3 to −0.7 EV',
    why: 'Low warm light wraps around edges and separates your subject from any cluttered background.',
  },
  {
    id: 'gh-silhouette',
    title: 'Clean horizon silhouette',
    phases: ['goldenHour', 'civilTwilight'],
    summary: 'Drop low and place a crisp shape against the brightest band of sky.',
    steps: [
      'Crouch down so your subject rises cleanly above the horizon line.',
      'Wait for arms, wheels, or arches to show a clear gap with daylight.',
      'Pull exposure down until the sky saturates and the subject goes solid black.',
    ],
    lens: 35,
    grid: 'thirds',
    exposureHint: '−1.0 to −1.7 EV',
    why: 'When the sky is glowing and the foreground is dark, pure shape tells the story faster than detail.',
  },
  {
    id: 'gh-long-shadows',
    title: 'Long-shadow street study',
    phases: ['goldenHour'],
    summary: 'Shoot across the light to turn ordinary walkers into giant geometric shadows.',
    steps: [
      'Stand perpendicular to the sun so shadows stretch across the pavement.',
      'Frame more ground than sky so the shadow fills two-thirds of the shot.',
      'Wait for a single figure to enter the clean patch of tarmac.',
    ],
    lens: 28,
    grid: 'diagonal',
    exposureHint: '−0.5 EV',
    why: 'Near the horizon, every vertical object casts a dramatic shadow 4–10× its own height.',
  },
  {
    id: 'gh-rim-portrait',
    title: 'Window-angle rim portrait',
    phases: ['goldenHour'],
    summary: 'Turn the subject 3/4 away from the sun so one cheek catches amber warmth.',
    steps: [
      'Face the camera toward open shade behind the subject.',
      'Ask the subject to tilt slightly toward the sun until the far cheek lights up.',
      'Keep the horizon or bright patch away from the top of their head.',
    ],
    lens: 85,
    grid: 'thirds',
    exposureHint: '0 to −0.3 EV',
    why: 'Cross-lighting sculpts texture without squinting eyes into harsh glare.',
  },
  {
    id: 'gh-flare-frame',
    title: 'Controlled lens-flare kiss',
    phases: ['goldenHour'],
    summary: 'Tuck the sun halfway behind a building corner or tree branch for warm haze.',
    steps: [
      'Line up the sun so only 10–20% peeks past a solid dark edge.',
      'Keep the center subject in the shaded half of the frame.',
      'Tap the shutter right before the flare washes out contrast.',
    ],
    lens: 35,
    grid: 'golden',
    exposureHint: '−0.7 EV',
    why: 'Partial occlusion produces warm bloom without losing black levels.',
  },
  {
    id: 'gh-warm-facade',
    title: 'Raking light on texture',
    phases: ['goldenHour'],
    summary: 'Catch brick, plaster, or corrugated steel at a grazing angle to make it pop.',
    steps: [
      'Find a wall facing the sun at roughly a 15–30° angle.',
      'Stand close to the wall so shadows from every bump stretch long.',
      'Align vertical edges parallel with the frame sides.',
    ],
    lens: 50,
    grid: 'cross',
    exposureHint: '−0.3 EV',
    why: 'Side-raking golden light doubles the perceived sharpness and depth of flat surfaces.',
  },
  {
    id: 'gh-water-glitter',
    title: 'Amber water shimmer',
    phases: ['goldenHour', 'civilTwilight'],
    summary: 'Expose for specular sparkles on waves, puddles, or wet stone.',
    steps: [
      'Aim slightly toward the sun reflection path on the water.',
      'Lock exposure on the bright streak so ripples fall to deep slate.',
      'Use the horizon on the top third to give the shimmer room to breathe.',
    ],
    lens: 50,
    grid: 'thirds',
    exposureHint: '−1.0 EV',
    why: 'Under-exposing keeps highlights crisp instead of turning water into a white slab.',
  },
  {
    id: 'gh-golden-commute',
    title: 'Slice of light on street',
    phases: ['goldenHour'],
    summary: 'Camp next to a single beam between buildings and wait for a passerby.',
    steps: [
      'Spot the narrowest bright corridor on a shaded street.',
      'Expose for the sunlit patch so the surrounding alley drops dark.',
      'Let the subject walk cleanly into the bright rectangle before firing.',
    ],
    lens: 35,
    grid: 'thirds',
    exposureHint: '−1.0 EV',
    why: 'Spotting a stage first turns candid street photography into a patient, repeatable shot.',
  },

  // ── Blue hour & twilight (6) ───────────────────────────────────────────────
  {
    id: 'bh-city-balance',
    title: 'Blue sky, warm windows',
    phases: ['blueHour', 'civilTwilight'],
    summary: 'Capture the 15-minute window when tungsten rooms match the cobalt sky.',
    steps: [
      'Frame a building, café, or street corner with lit interiors.',
      'Level the horizon line carefully against the rooflines.',
      'Hold elbows tight against your ribs to stay steady at slower shutter.',
    ],
    lens: 28,
    grid: 'thirds',
    exposureHint: '−0.3 EV',
    why: 'Complementary blue sky and amber windows produce instant cinematic colour with zero grading.',
  },
  {
    id: 'bh-puddle-mirror',
    title: 'Street puddle reflection',
    phases: ['blueHour', 'night', 'civilTwilight'],
    summary: 'Drop the lens inches from a puddle to double neon signs and headlights.',
    steps: [
      'Flip the phone close to the water edge and look at the reflection, not the sky.',
      'Include a tiny rim of asphalt at the bottom for scale.',
      'Tap focus on the reflected sign or figure.',
    ],
    lens: 24,
    grid: 'cross',
    exposureHint: '−0.7 EV',
    why: 'Low water reflections simplify noisy streets into symmetrical, high-contrast frames.',
  },
  {
    id: 'bh-headlight-trail',
    title: 'Crosswalk twilight energy',
    phases: ['blueHour', 'civilTwilight'],
    summary: 'Use car headlights and brake lights as leading lines into the blue distance.',
    steps: [
      'Stand safely at the edge of a straight road or overpass.',
      'Let the lane lines point toward the upper-third horizon.',
      'Wait for both warm headlights and red taillights to occupy the frame.',
    ],
    lens: 35,
    grid: 'diagonal',
    exposureHint: '−0.7 EV',
    why: 'Twilight keeps detail in buildings and sky while letting artificial lights punch through.',
  },
  {
    id: 'bh-lone-lamp',
    title: 'One streetlamp oasis',
    phases: ['blueHour', 'night'],
    summary: 'Isolate a single pool of warm light surrounded by deep twilight blue.',
    steps: [
      'Pick a lamp beside a bench, bike, or quiet doorway.',
      'Step back enough to surround the warm cone with cool shadow.',
      'Protect the bulb from blowing out too wide across the frame.',
    ],
    lens: 50,
    grid: 'thirds',
    exposureHint: '−0.7 EV',
    why: 'A single light source creates natural vignette and an unmistakable focal point.',
  },
  {
    id: 'bh-skyline-gradient',
    title: 'Pastel horizon gradient',
    phases: ['civilTwilight', 'blueHour'],
    summary: 'Frame the fading rose-to-indigo sky band behind clean architectural silhouettes.',
    steps: [
      'Give the sky 70% of the frame and keep rooflines along the bottom third.',
      'Check the horizon level bar — crooked skylines ruin minimal gradients.',
      'Dial exposure slightly down to preserve the pastel band.',
    ],
    lens: 50,
    grid: 'thirds',
    exposureHint: '−0.5 EV',
    why: 'Just after sunset the sky transitions smoothly across two distinct colour temperatures.',
  },
  {
    id: 'bh-storefront-stage',
    title: 'Glowing storefront frame',
    phases: ['blueHour', 'night'],
    summary: 'Shoot straight-on into a lit shop window to turn it into a movie set.',
    steps: [
      'Square up dead-center to the glass so every frame edge stays parallel.',
      'Wait for a customer or clerk to pause between shelves.',
      'Check for your own reflection and shift half a step aside.',
    ],
    lens: 35,
    grid: 'cross',
    exposureHint: '−0.5 EV',
    why: 'A bright window acts like a softbox and automatically crops out street clutter.',
  },

  // ── Daylight / midday (6) ──────────────────────────────────────────────────
  {
    id: 'day-harsh-bw',
    title: 'Hard-noon black & white',
    phases: ['day'],
    summary: 'Lean into harsh overhead sun by looking for stark geometric shadows.',
    steps: [
      'Ignore soft tones and hunt for crisp black-on-white shapes.',
      'Expose for the brightest concrete or wall so shadows drop ink-black.',
      'Switch to Tri-X or Noir Press in the darkroom afterward.',
    ],
    lens: 28,
    grid: 'diagonal',
    exposureHint: '−1.0 EV',
    why: 'High midday sun flattens colour but supercharges high-contrast monochrome geometry.',
  },
  {
    id: 'day-open-shade-portrait',
    title: 'Open-shade portrait',
    phases: ['day'],
    summary: 'Step into the edge of a doorway, awning, or tree shadow facing bright sky.',
    steps: [
      'Place the subject just inside the shadow line looking outward.',
      'Keep harsh sunlit patches out of the immediate background.',
      'Look for catchlights sparkling in both eyes before pressing.',
    ],
    lens: 85,
    grid: 'thirds',
    exposureHint: '0 EV',
    why: 'Open shade acts like a giant overhead softbox and eliminates harsh eye sockets.',
  },
  {
    id: 'day-overhead-flatlay',
    title: 'Tabletop flat-lay',
    phases: ['day'],
    summary: 'Hold the lens dead-parallel above a table, coffee, or notes by a bright window.',
    steps: [
      'Place the table beside a window (no direct beam across the objects).',
      'Keep all edges squared up and leave breathing room around the hero item.',
      'Pull out one distracting object — three clean items beat six busy ones.',
    ],
    lens: 28,
    grid: 'golden',
    exposureHint: '0 to +0.3 EV',
    why: 'Even indirect daylight renders natural colour and crisp paper/ceramic textures.',
  },
  {
    id: 'day-sky-isolation',
    title: 'Minimal sky architecture',
    phases: ['day'],
    summary: 'Tilt up against a clean blue or overcast sky to erase street chaos.',
    steps: [
      'Stand close to a building corner and aim 45–60° upward.',
      'Let the roof edge slice diagonally from corner to corner.',
      'Leave 60% empty sky for clean negative space.',
    ],
    lens: 24,
    grid: 'diagonal',
    exposureHint: '−0.3 EV',
    why: 'Bright skies turn busy city blocks into graphic poster-like compositions.',
  },
  {
    id: 'day-color-block',
    title: 'Bold colour-block wall',
    phases: ['day'],
    summary: 'Use a bright painted wall as a studio backdrop for a passing subject.',
    steps: [
      'Square up straight to a single-hue wall or shutter.',
      'Keep at least 20% empty space ahead of the direction your subject faces.',
      'Wait for a contrasting jacket, umbrella, or shadow to cross.',
    ],
    lens: 50,
    grid: 'thirds',
    exposureHint: '−0.3 EV',
    why: 'Clean colour contrast pops immediately even on tiny phone screens.',
  },
  {
    id: 'day-canopy-layers',
    title: 'Layered depth frame',
    phases: ['day', 'goldenHour'],
    summary: 'Stand behind a foreground leaf, railing, or doorway to build 3 planes of depth.',
    steps: [
      'Hold a textured foreground object close to one edge of the lens.',
      'Place your sharp main subject in the middle distance.',
      'Let the background fall bright or dark so the three layers separate.',
    ],
    lens: 35,
    grid: 'thirds',
    exposureHint: '−0.3 EV',
    why: 'Foreground → subject → background instantly fixes the "flat phone photo" look.',
  },

  // ── Night (5) ──────────────────────────────────────────────────────────────
  {
    id: 'nt-neon-reflection',
    title: 'Neon glow & chrome',
    phases: ['night'],
    summary: 'Catch signs reflecting off glass, wet paint, or parked car roofs.',
    steps: [
      'Pull exposure down so neon letters keep their colour core instead of turning white.',
      'Stand at a shallow angle to windows so reflections stretch across the frame.',
      'Pair with CineStill 800T for subtle red halation around highlights.',
    ],
    lens: 35,
    grid: 'thirds',
    exposureHint: '−1.0 EV',
    why: 'Highlights clip fast at night; exposing for signs preserves both colour and drama.',
  },
  {
    id: 'nt-window-silhouette',
    title: 'Late-night window figure',
    phases: ['night'],
    summary: 'Frame someone passing inside a warm window or bus shelter from outside.',
    steps: [
      'Spot the brightest practical light inside the room or shelter.',
      'Expose for the bright window pane so the night exterior falls black.',
      'Wait for a crisp hand gesture or profile.',
    ],
    lens: 50,
    grid: 'cross',
    exposureHint: '−0.7 EV',
    why: 'Natural framing turns a dark street into an intimate cinematic vignette.',
  },
  {
    id: 'nt-headlight-haze',
    title: 'Backlit night steam / rain',
    phases: ['night'],
    summary: 'Aim car headlights or streetlamps through rain, mist, or food-cart steam.',
    steps: [
      'Stand so the bright light shines toward you from behind the steam.',
      'Lock exposure mid-range so beams stay visible against dark air.',
      'Shoot a short burst so one frame catches the cleanest plume.',
    ],
    lens: 50,
    grid: 'thirds',
    exposureHint: '−0.7 EV',
    why: 'Airborne droplets only glow when lit from behind or sharply from the side.',
  },
  {
    id: 'nt-quiet-stairwell',
    title: 'Fluorescent symmetry',
    phases: ['night', 'day'],
    summary: 'Shoot down an empty corridor, subway platform, or stairwell at night.',
    steps: [
      'Center yourself exactly between both walls.',
      'Match the top and bottom edges of the ceiling lamps cleanly.',
      'Hold steady for 1 second after tapping the shutter.',
    ],
    lens: 24,
    grid: 'cross',
    exposureHint: '−0.5 EV',
    why: 'Artificial overhead grids naturally create hypnotic one-point perspective.',
  },
  {
    id: 'nt-hand-detail',
    title: 'Close warm-lamp detail',
    phases: ['night', 'blueHour'],
    summary: 'Move in close on a cup, book, or vinyl sleeve under one warm desk lamp.',
    steps: [
      'Turn off harsh room ceiling lights and keep one practical lamp.',
      'Move closer than you think — fill 60% of the frame with the object.',
      'Keep the background uncluttered and dark.',
    ],
    lens: 50,
    grid: 'golden',
    exposureHint: '−0.5 EV',
    why: 'A close subject under a single bulb drops shadow noise out of sight.',
  },

  // ── Any-light classics (7) ─────────────────────────────────────────────────
  {
    id: 'any-leading-lines',
    title: 'Leading lines to subject',
    phases: ['day', 'goldenHour', 'blueHour', 'civilTwilight', 'night'],
    summary: 'Let rails, curbs, hall edges, or shadows pull the eye straight to your anchor.',
    steps: [
      'Position a strong line starting near a bottom corner of the frame.',
      'Place a person or bright object where the lines converge.',
      'Crop out any stray edge clutter that pulls the eye away.',
    ],
    lens: 24,
    grid: 'diagonal',
    exposureHint: '0 EV',
    why: 'Converging lines give instant depth and prevent the eye from wandering off-frame.',
  },
  {
    id: 'any-frame-in-frame',
    title: 'Frame within a frame',
    phases: ['day', 'goldenHour', 'blueHour', 'civilTwilight', 'night'],
    summary: 'Shoot through a doorway, window, arch, or mirror to wrap your subject.',
    steps: [
      'Step slightly back from the opening so its edges stay crisp.',
      'Center the subject in the clean inner window.',
      'Expose for the brighter scene inside the frame.',
    ],
    lens: 35,
    grid: 'cross',
    exposureHint: '−0.3 EV',
    why: 'Natural borders focus attention like a built-in mat board.',
  },
  {
    id: 'any-negative-space',
    title: '70% negative space',
    phases: ['day', 'goldenHour', 'blueHour', 'civilTwilight', 'night'],
    summary: 'Give one small subject an entire clean wall, sky, or water plane.',
    steps: [
      'Find a calm, low-texture background at least 3× larger than the subject.',
      'Tuck the subject cleanly onto a rule-of-thirds intersection.',
      'Check all four frame edges and remove any peeking objects.',
    ],
    lens: 50,
    grid: 'thirds',
    exposureHint: '0 EV',
    why: 'Breathing room instantly reads as calm, intentional, and editorial.',
  },
  {
    id: 'any-rule-of-odds',
    title: 'Repeat + one breaker',
    phases: ['day', 'goldenHour', 'blueHour', 'civilTwilight', 'night'],
    summary: 'Find repeating chairs, windows, or posts — then wait for one odd accent.',
    steps: [
      'Stand parallel to the repeating row so spacing feels rhythmic.',
      'Keep the pattern running past both left and right edges.',
      'Wait for one colour, tilt, or person to break the symmetry.',
    ],
    lens: 50,
    grid: 'cross',
    exposureHint: '0 EV',
    why: 'A pattern catches the eye; the single interruption makes the viewer pause.',
  },
  {
    id: 'any-low-angle',
    title: 'Waist-to-knee perspective',
    phases: ['day', 'goldenHour', 'blueHour', 'civilTwilight', 'night'],
    summary: 'Lower the camera 40 cm to turn familiar places into heroic frames.',
    steps: [
      'Drop the phone to waist or knee height instead of eye level.',
      'Tilt slightly up to simplify the background against trees or sky.',
      'Keep feet or ground anchors safely inside the bottom margin.',
    ],
    lens: 28,
    grid: 'thirds',
    exposureHint: '0 EV',
    why: 'Almost every casual phone photo is shot at 1.6 m — changing height changes everything.',
  },
  {
    id: 'any-tight-detail',
    title: 'One-step-closer detail',
    phases: ['day', 'goldenHour', 'blueHour', 'civilTwilight', 'night'],
    summary: 'Take your wide shot, then cut the distance in half for a second frame.',
    steps: [
      'Pick the single most interesting hand, texture, sign, or cup in the scene.',
      'Fill 60–75% of the frame with just that detail.',
      'Check focus sharpness on the leading edge before firing.',
    ],
    lens: 85,
    grid: 'golden',
    exposureHint: '0 EV',
    why: 'A tight crop paired with a wide shot gives any roll instant rhythm.',
  },
  {
    id: 'any-edge-clean-portrait',
    title: 'Clean-edge environmental shot',
    phases: ['day', 'goldenHour', 'blueHour', 'civilTwilight', 'night'],
    summary: 'Keep the person in context while checking for poles or bright spots behind the head.',
    steps: [
      'Scan a ring around the subject’s head before pressing.',
      'Take one half-step sideways to hide any pole or bright sign.',
      'Leave slightly more space in the direction they are looking.',
    ],
    lens: 35,
    grid: 'thirds',
    exposureHint: '0 EV',
    why: 'Nine times out of ten, moving your feet 30 cm beats any post-processing edit.',
  },
];

function hashSeed(seed: number): number {
  let x = (seed | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

/**
 * Deterministically pick the top 3 recipes for the current light phase and
 * solar elevation. Phase-specific recipes rank ahead of all-light classics.
 */
export function pickRecipes(
  input: { phase: LightPhaseName; sunElevation: number },
  seed = 0,
): ShotRecipe[] {
  const { phase, sunElevation } = input;
  const matching = SHOT_RECIPES.filter((r) => r.phases.includes(phase));
  const pool = matching.length >= 3 ? matching : SHOT_RECIPES;

  // Prefer phase-specialist recipes over all-light fallbacks, then rotate
  // deterministically using the seed so users can cycle fresh ideas.
  const ranked = pool
    .map((recipe, idx) => {
      const specificity = recipe.phases.length === 1 ? 3 : recipe.phases.length <= 2 ? 2 : 0;
      const elevBonus =
        phase === 'goldenHour' && sunElevation < 2 && recipe.id === 'gh-silhouette' ? 2 : 0;
      const tie = hashSeed(seed + idx * 31 + recipe.id.length * 17);
      return { recipe, score: specificity + elevBonus, tie };
    })
    .sort((a, b) => b.score - a.score || a.tie - b.tie);

  return ranked.slice(0, 3).map((r) => r.recipe);
}
