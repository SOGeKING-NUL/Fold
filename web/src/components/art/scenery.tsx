import { INK, P, Svg, WHITE } from "./kit";

// Bristle rows, top to bottom: [y, where the left end stops, where the right end stops, thickness].
const BRISTLES = [
  [44, 92, 704, 12], [56, 44, 752, 18], [72, 68, 786, 15], [86, 18, 730, 14], [99, 52, 766, 17],
  [115, 30, 794, 13], [128, 74, 748, 18], [144, 12, 772, 16], [159, 48, 736, 17], [174, 24, 790, 14],
  [188, 62, 758, 18], [204, 36, 780, 13], [218, 70, 724, 17], [232, 16, 762, 14], [246, 56, 732, 16], [258, 100, 690, 11],
];

export function BrushBlock(props: P) {
  return (
    <Svg viewBox="0 0 800 300" {...props}>
      <path
        fill="currentColor"
        d="M160 40C240 32 300 46 388 36C500 26 570 44 636 38L668 66 624 96 684 128 630 162 662 196 618 228 650 262C580 272 520 256 420 266C310 278 230 258 170 266L132 240 182 214 118 182 170 150 138 118 188 92 124 64Z"
      />
      <g stroke="currentColor">
        {BRISTLES.map(([y, left, right, w]) => (
          <path key={y} d={`M240 ${y + 2}C180 ${y} ${left + 40} ${y - 2} ${left} ${y + 1}M560 ${y - 1}C630 ${y + 1} ${right - 40} ${y + 2} ${right} ${y - 2}`} strokeWidth={w * 0.88} />
        ))}
        <path strokeWidth={5} d="M120 22C200 16 270 24 330 18M520 20C590 24 650 16 726 22M150 286C230 280 300 290 390 282M560 282C620 276 670 284 740 274M4 122L14 123M778 100L796 101M6 188L22 190M766 222L792 220" />
      </g>
      <path stroke={WHITE} strokeOpacity={0.14} strokeWidth={4} d="M60 72C200 60 330 76 470 64M520 232C600 222 660 234 752 220M42 158C150 152 190 164 250 158M556 100C640 92 700 104 770 96" />
    </Svg>
  );
}

// One 400-wide swell, repeated four times, so the two ends of the strip meet.
const SWELL = "c28-4 40-34 82-34c34 0 46 22 30 34c24-12 56 2 92 4c36 2 52-30 98-28c46 2 54 24 98 24";
const TOP = `M0 70${SWELL.repeat(4)}`;
const CURLS = [0, 400, 800, 1200]
  .map((x) => `M${x + 42} 74c14-22 44-24 56-10M${x + 138} 114c26 8 52 6 76-4M${x + 260} 84c18-16 40-20 62-10M${x + 22} 154c30-10 60-8 88 2M${x + 236} 160c28 10 60 8 92-6`)
  .join("");

export function Waves(props: P) {
  return (
    <Svg viewBox="0 0 1600 200" preserveAspectRatio="none" {...props}>
      <path fill="currentColor" d={`${TOP}V200H0Z`} />
      <path d={TOP} stroke={INK} strokeWidth={7} vectorEffect="non-scaling-stroke" />
      <path d={CURLS} stroke={WHITE} strokeOpacity={0.65} strokeWidth={5} vectorEffect="non-scaling-stroke" />
    </Svg>
  );
}
