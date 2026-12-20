import { PENCIL_ACCENT, PENCIL_INK, PencilSketch } from "../ui/Pencil";

const DOODLE_SIZE = "w-[min(300px,80vw)]";

/** Stopped tracking: a four-key pad with its cable pulled out of the wall. */
export function UnpluggedDoodle() {
  return (
    <PencilSketch viewBox="0 0 290 128" className={DOODLE_SIZE}>
      <path d="M 18 74 C 18 69 20 67 25 67 L 132 66 C 137 66 139 68 139 73 L 140 104 C 140 109 138 111 133 111 L 24 112 C 19 112 17 110 17 105 Z" />
      <path d="M 19 109 L 20 115 M 137 108 L 136.5 114" opacity={0.7} />
      {[
        "M 27 78 C 27 76 28 75 30 75 L 46 75 C 48 75 49 76 49 78 L 49 98 C 49 100 48 101 46 101 L 30 101.5 C 28 101.5 27 100 27 98 Z",
        "M 54 78 C 54 76 55 75 57 75 L 73 74.5 C 75 74.5 76 76 76 78 L 76.5 98 C 76.5 100 75 101 73 101 L 57 101 C 55 101 54 100 54 98 Z",
        "M 81 77.5 C 81 75.5 82 74.5 84 74.5 L 100 74.5 C 102 74.5 103 75.5 103 77.5 L 103 98 C 103 100 102 101 100 101 L 84 101 C 82 101 81 100 81 98 Z",
        "M 108 77 C 108 75 109 74 111 74 L 127 74 C 129 74 130 75 130 77 L 130.5 97 C 130.5 99 129 100.5 127 100.5 L 111 101 C 109 101 108 99.5 108 97.5 Z",
      ].map((d) => <path key={d} d={d} />)}
      {/* The cable, looping once on the floor before the loose plug. */}
      <path d="M 140 88 C 154 88 157 80 157 66 C 157 48 176 44 181 58 C 186 73 164 80 163 97 C 162 110 178 113 190 108" stroke={PENCIL_ACCENT} />
      <path d="M 190 101 C 190 99 191 98 193 98 L 209 96.5 C 211 96.5 212 97.5 212 99.5 L 213 112 C 213 114 212 115 210 115 L 194 116 C 192 116 191 115 191 113 Z" stroke={PENCIL_ACCENT} fill={PENCIL_ACCENT} fillOpacity={0.12} />
      <path d="M 213 101.5 L 222 101 M 213.5 109.5 L 222.5 109" stroke={PENCIL_ACCENT} strokeWidth={2.4} />
      <path d="M 241 30 C 241 26 243 24 247 24 L 273 23.5 C 277 23.5 279 25.5 279 29.5 L 279.5 70 C 279.5 74 277.5 76 273.5 76 L 247 76.5 C 243 76.5 241 74.5 241 70.5 Z" />
      <path d="M 250 50 C 250 42 254 38 260 38 C 267 38 270.5 43 270.5 50 C 270.5 57 267 62 260 62 C 254 62 250 58 250 50 Z" />
      <path d="M 256.5 47 L 256.5 53.5 M 264 46.5 L 264 53.5" strokeWidth={2.4} />
      <path d="M 4 115.5 C 60 114.5 110 117 160 116 C 210 115 250 117 287 115.5" opacity={0.45} />
    </PencilSketch>
  );
}

/** Deletion pending: the day it runs, ringed on a tear-off calendar. */
export function DeletionDateDoodle({ month, day }: { month: string; day: string }) {
  return (
    <PencilSketch viewBox="0 0 290 128" className={DOODLE_SIZE}>
      <path d="M 99 24 C 99 20 101 18 105 18 L 186 17 C 190 17 192 19 192 23 L 193 96 L 176 114 L 105 115 C 101 115 99 113 99 109 Z" />
      <path d="M 193 96 C 187 96 181 96 178 97 C 176 98 176 106 176 114" />
      <path d="M 104 119.5 L 180 119 L 197.5 101 L 197 28" opacity={0.55} />
      <path d="M 99.5 42 C 130 41 160 42.5 192 41" />
      <path d="M 118 24 L 118 11 C 118 7 124 7 124 11 L 124 24 M 144 23.5 L 144 10.5 C 144 6.5 150 6.5 150 10.5 L 150 23.5 M 169 23 L 169 10 C 169 6 175 6 175 10 L 175 23" />
      <g fill={PENCIL_INK} stroke="none" textAnchor="middle" fontFamily="inherit">
        <text x={146} y={36.5} fontSize={11} fontWeight={700} letterSpacing={1.5}>{month}</text>
        <text x={146} y={92} fontSize={40} fontWeight={700} style={{ fill: "#fff" }}>{day}</text>
      </g>
      <path d="M 153 49 C 127 45 110 57 110 77 C 110 98 128 107 148 105 C 170 103 182 92 181 75 C 180 59 165 50 143 52.5" stroke={PENCIL_ACCENT} strokeWidth={2.2} />
    </PencilSketch>
  );
}

/** Deleted: a four-lane chart with its middle rubbed out, the eraser still on it. */
export function ErasedChartDoodle() {
  return (
    <PencilSketch viewBox="0 0 290 128" className={DOODLE_SIZE}>
      <path d="M 84 8 L 84.5 116 M 206 7 L 205.5 116" />
      <path d="M 114 8 L 114 30 M 114.5 92 L 114.5 116 M 145 7 L 145 24 M 145 102 L 145 116 M 175 8 L 175.5 20 M 175 104 L 175 116" opacity={0.6} />
      <path d="M 78 103 C 110 102 170 104 212 102.5" strokeWidth={2.4} />
      <path d="M 89 15 L 109 14.5 L 109.5 22 L 89 22.5 Z M 180 12 L 200 12 L 200.5 19.5 L 180 20 Z M 89 88 L 109 87.5 L 109.5 95 L 89.5 95.5 Z" fill={PENCIL_INK} fillOpacity={0.14} />
      {/* What is left of the rubbed-out notes. */}
      <path d="M 120 40 L 127 39.5 M 135 40 L 139 40 M 120 47 L 123 47 M 151 62 L 155 62 M 164 61.5 L 170 61.5 M 91 56 L 98 55.5 M 105 63 L 109 63 M 120 78 L 126 78 M 182 48 L 188 47.5 M 197 55 L 200 55 M 152 84 L 156 84" opacity={0.4} />
      <path d="M 96 74 C 112 58 128 52 150 42 M 104 80 C 122 64 140 60 162 47 M 118 84 C 132 74 146 68 160 60" opacity={0.2} strokeWidth={3} />
      <g transform="rotate(-24 186 66)">
        <path d="M 158 54 C 158 50 160 48 164 48 L 218 47.5 C 222 47.5 224 49.5 224 53.5 L 224 78 C 224 82 222 84 218 84 L 164 84 C 160 84 158 82 158 78 Z" fill="var(--color-osu-b5)" />
        <path d="M 178 48 L 218 47.5 C 222 47.5 224 49.5 224 53.5 L 224 78 C 224 82 222 84 218 84 L 178 84 Z" stroke={PENCIL_ACCENT} fill={PENCIL_ACCENT} fillOpacity={0.12} />
        <path d="M 186 58 L 186 74 M 193 58 L 193 74" stroke={PENCIL_ACCENT} strokeWidth={1.5} />
        <path d="M 158 79 C 158 85 161 89 166 89 L 219 89 C 226 89 229 85 229 79 L 229 56 C 229 53 227 51 224 51.5" />
      </g>
      <path d="M 134 92 L 137 90.5 M 143 96 L 145 94 M 152 93 L 156 93.5 M 127 86 L 128 84 M 162 97 L 163.5 95.5" strokeWidth={2.4} />
      <path d="M 62 117 C 110 116 170 118 228 116.5" opacity={0.45} />
    </PencilSketch>
  );
}
