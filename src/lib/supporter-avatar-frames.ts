/* Supporter avatar frames: art drawn around a supporter's avatar on their
   profile. Each frame is a looping transparent WebM plus a still PNG under
   /images/supporter-frames/, exported together with
   the geometry below. The parts that pass behind the avatar are already cut
   out of the art, so the frame simply lies on top of it. The backend keeps the
   pick against the same ids (SUPPORTER_AVATAR_FRAMES in features/supporters.ts);
   how the picker groups them lives in SupporterFramePicker. */

/* One line of a frame's art that says the wearer's name. */
export interface FrameNameText {
  /* The line's room, [left, top, width, height] as fractions of the art's canvas, and the same room in the design's units (the avatar is 124 wide). */
  rect: readonly [number, number, number, number];
  units: readonly [number, number];
  /* The letters' size in those units; a name too long for the room is set smaller. */
  size: number;
  font: "fredoka" | "sans";
  color: string;
  align?: "left";
  /* Room kept free at each end, for a line set in the middle of a plate. */
  inset?: number;
  letters?: "upper" | "address";
  before?: string;
  after?: string;
}

export interface FrameGeometry {
  /* Where the art's canvas sits: [left, top, width, height] in avatar widths, from the avatar's top-left corner. */
  box: readonly [number, number, number, number];
  /* How far the drawn art reaches past the avatar: [left, top, right, bottom] in avatar widths. */
  overhang: readonly [number, number, number, number];
  /* A CSS filter for the avatar itself, for frames that restyle the picture (a video overlay cannot). */
  avatarFilter?: string;
  /* Its art frames a square window (a photo, a window, a card). Lists draw
     avatars round, and a round one here leaves the window's corners bare, so
     this frame keeps its avatar square there too. */
  squareWindow?: true;
  /* Its art passes behind the avatar through a hole cut to the rounded
     square, so a round avatar would show the cut; lists use {id}-round.png,
     the same still with a round hole. Also
     for art that rests on the avatar's edge (the green hat), redrawn to sit
     on a circle. */
  roundStill?: true;
  /* Its round still has a loop of its own (a workshop frame's round version);
     without one a round avatar holds the round still. */
  roundLoop?: true;
  /* Shown as the still PNG only, never the looping video. */
  stillOnly?: boolean;
  /* Drawn live instead of from its files, because it carries the wearer's own
     name as a label (LiveDesktopIcon in SupporterAvatarFrame.tsx). */
  nameLabel?: true;
  /* Where the wearer's own name is printed on the still, which the art leaves bare. */
  nameText?: readonly FrameNameText[];
  /* Its A and B rows hold players the wearer picks (LiveTierList in
     SupporterAvatarFrame.tsx); with none picked it is its still, whose rows are
     filled with sample covers. */
  tierRows?: true;
  /* Drawn live from parts, because it stands the wearer's own dans on it
     (LiveTrophyShelf in SupporterAvatarFrame.tsx): its still is the bare shelf. */
  danShelf?: true;
  /* Where the wearer's own dan badge sits on the art, [left, top, width, height]
     as fractions of the art's canvas, for a frame that shows it. */
  danWindow?: readonly [number, number, number, number];
  /* The point the art swings from, [x, y] as fractions of its canvas, for art
     that swings as a whole (its dan badge has to move with it). */
  swingPivot?: readonly [number, number];
  /* Where the dan's name and its keymode/skillset line are printed beside the
     badge, [left, top, width, height] as fractions of the art's canvas. */
  danText?: readonly [number, number, number, number];
  /* The laminated card a holo sheen crosses as the art swings, [left, top,
     width, height] as fractions of the art's canvas, and its corner radius as a
     fraction of its width. */
  sheenCard?: readonly [number, number, number, number, number];
}

/* A player on someone's Tier list frame. */
export interface FrameTierPlayer {
  id: number;
  username: string;
  avatarUrl: string;
}

/* The A and B rows, with at most this many players each; the wearer has S to themself. */
export const FRAME_TIER_ROW_MAX = 6;
export type FrameTiers = [FrameTierPlayer[], FrameTierPlayer[]];

/* The rows as the backend sends them, or null when nobody is on either. */
export function parseFrameTiers(raw: unknown): FrameTiers | null {
  if (!Array.isArray(raw)) return null;
  const row = (value: unknown): FrameTierPlayer[] =>
    (Array.isArray(value) ? value : [])
      .flatMap((entry: unknown) => {
        const player = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
        const id = Number(player.id);
        if (!Number.isSafeInteger(id) || id <= 0 || typeof player.username !== "string") return [];
        return [{ id, username: player.username, avatarUrl: typeof player.avatarUrl === "string" && player.avatarUrl ? player.avatarUrl : `https://a.ppy.sh/${id}` }];
      })
      .slice(0, FRAME_TIER_ROW_MAX);
  const tiers: FrameTiers = [row(raw[0]), row(raw[1])];
  return tiers[0].length + tiers[1].length > 0 ? tiers : null;
}

/* A player's own dan, for a frame that shows it: the one they picked from
   every dan they hold (any keymode, rice or LN, overall or one skillset),
   else the overall rice dan of the keymode they play most. `key` names it
   ("4:rc:tech"), `skillset` is null for a side's overall dan. */
export interface FrameDan {
  key: string;
  label: string;
  family: "rc" | "ln";
  keyCount: number;
  skillset: string | null;
}

export function parseFrameDan(raw: unknown): FrameDan | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const keyCount = Number(value.keyCount);
  if (typeof value.label !== "string" || !value.label || (value.family !== "rc" && value.family !== "ln") || !Number.isInteger(keyCount)) return null;
  const skillset = typeof value.skillset === "string" ? value.skillset : null;
  const key = typeof value.key === "string" ? value.key : `${keyCount}:${value.family}:${skillset ?? "overall"}`;
  return { key, label: value.label, family: value.family, keyCount, skillset };
}

const FRAME_GEOMETRY = {
  crown: { stillOnly: true, box: [-0.371, -0.6452, 1.6613, 1.0484], overhang: [0.2661, 0.5524, 0, 0] },
  sakura: { box: [-0.4355, -0.4194, 1.629, 1.6613], overhang: [0.3589, 0.3387, 0.1935, 0.2016] },
  stardust: { roundStill: true, box: [-0.7742, -0.2258, 1.9839, 1.9516], overhang: [0.7258, 0.1774, 0.1613, 0.6815] },
  wisteria: { roundStill: true, box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.2419, 0.2258, 0, 0.2419] },
  "aero-bubble": { squareWindow: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.3468, 0.1089, 0.121, 0.1331] },
  "aero-window": { squareWindow: true, box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.1048, 0.2177, 0.1048, 0.121] },
  "ai-wings-1": { roundStill: true, box: [-0.7258, -0.7581, 2.6129, 1.9677], overhang: [0.7258, 0.2401, 0.7611, 0] },
  "ai-wings-2": { roundStill: true, box: [-0.7258, -0.7581, 2.6129, 1.9677], overhang: [0.7258, 0.5294, 0.7611, 0] },
  "ai-wings-3": { roundStill: true, box: [-0.7258, -0.7581, 2.6129, 1.9677], overhang: [0.7258, 0.7534, 0.7611, 0] },
  "autumn-maple": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.2419, 0.2419, 0.2419, 0.2419] },
  "aqua-window": { squareWindow: true, box: [-0.2742, -0.3065, 1.5484, 1.6774], overhang: [0.1411, 0.25, 0.1411, 0.2661] },
  "azimuth-orbit": { box: [-0.3065, -0.371, 1.6129, 1.6774], overhang: [0.246, 0.3266, 0.254, 0.2298] },
  "battle-buttons": { box: [-0.4677, -0.371, 1.9355, 1.7419], overhang: [0.4395, 0, 0.4395, 0.254] },
  "black-belt": { box: [-0.3065, -0.2419, 1.6129, 1.8548], overhang: [0.0887, 0, 0.0887, 0.4355] },
  "blue-screen": { squareWindow: true, box: [-0.2419, -0.2419, 1.4839, 1.5806], overhang: [0.0887, 0.2056, 0.0887, 0.3185] },
  "bronze-laurel": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.1129, 0.1008, 0.1331, 0.1855] },
  "bullet-board": { squareWindow: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.3347, 0.3347, 0.3347, 0.3347] },
  "cat-parade": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.1573, 0.1694, 0.1532, 0.1694] },
  "chordjack-pile": { box: [-0.2419, -0.5323, 1.4839, 1.7742], overhang: [0.0484, 0.4476, 0.0444, 0] },
  "classic-window": { squareWindow: true, box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.0726, 0.2056, 0.0726, 0.0847] },
  "clutch-hp": { squareWindow: true, box: [-0.3065, -0.3065, 1.6129, 1.6129], overhang: [0.1169, 0.1169, 0.1169, 0.1169] },
  "combo-break": { box: [-0.2419, -0.2419, 1.4839, 1.8065], overhang: [0, 0, 0, 0.2823] },
  "course-run": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.2137, 0.2137, 0.2137, 0.2097] },
  "crayon-border": { squareWindow: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.2056, 0.2016, 0.2097, 0.2056] },
  "crown-sketch": { box: [-0.2419, -0.6452, 1.5323, 1.129], overhang: [0.1411, 0.4435, 0, 0] },
  "crown-sketch-gold": { box: [-0.2419, -0.6452, 1.5323, 1.129], overhang: [0.1411, 0.4315, 0, 0] },
  "christmas-hat": { roundStill: true, stillOnly: true, box: [-0.379, -0.4919, 1.129, 0.9194], overhang: [0.3468, 0.4556, 0, 0] },
  "christmas-hat-green": { roundStill: true, stillOnly: true, box: [-0.379, -0.4919, 1.129, 0.9194], overhang: [0.3468, 0.4556, 0, 0] },
  "claw-machine": { roundStill: true, box: [-0.5, -0.4758, 2, 2], overhang: [0.1976, 0.3226, 0.1976, 0.3911] },
  "imac-g3": { squareWindow: true, stillOnly: true, box: [-0.2177, -0.1935, 1.6935, 1.6774], overhang: [0.1895, 0.1613, 0.4435, 0.4395] },
  "imac-g3-tangerine": { squareWindow: true, stillOnly: true, box: [-0.2177, -0.1935, 1.6935, 1.6774], overhang: [0.1895, 0.1613, 0.4435, 0.4395] },
  "imac-g3-grape": { squareWindow: true, stillOnly: true, box: [-0.2177, -0.1935, 1.6935, 1.6774], overhang: [0.1895, 0.1613, 0.4435, 0.4395] },
  minesweeper: { squareWindow: true, box: [-0.2742, -0.4516, 1.5484, 1.7419], overhang: [0.2419, 0.4073, 0.2379, 0.2661] },
  "washing-machine": { box: [-0.5645, -0.6532, 2.129, 2.129], overhang: [0.2621, 0.4194, 0.2621, 0.25] },
  "crt-monitor": { squareWindow: true, box: [-0.2419, -0.2419, 1.4839, 1.7419], overhang: [0.1976, 0.1129, 0.1976, 0.4274] },
  "dan-license": { box: [-0.2419, -0.2419, 1.4839, 2.0887], overhang: [0, 0, 0, 0.6129], stillOnly: true, danWindow: [0.2636, 0.6931, 0.1793, 0.1274], swingPivot: [0.5, 0.5946], danText: [0.4755, 0.7359, 0.2649, 0.0938], sheenCard: [0.2337, 0.6274, 0.5299, 0.2413, 0.045] },
  "dan-skip-1-eta": { squareWindow: true, box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.1048, 0.129, 0.1048, 0.1653] },
  "dan-skip-10-alpha": { squareWindow: true, box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.1573, 0.0968, 0.121, 0.129] },
  "dan-skip-5-gamma": { squareWindow: true, box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.129, 0.129, 0.125, 0.1895] },
  "dan-skip-alpha-kappa": { squareWindow: true, box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.1089, 0.1048, 0.1169, 0.125] },
  defrag: { squareWindow: true, box: [-0.2419, -0.2419, 1.4839, 1.6129], overhang: [0.2137, 0.2097, 0.2137, 0.3306] },
  "delta-crest": { squareWindow: true, box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.1734, 0.1653, 0.1774, 0.1855] },
  "desktop-icon": { nameLabel: true, box: [-0.2419, -0.2419, 1.4839, 1.5806], overhang: [0, 0, 0, 0.2097] },
  "dfjk-keys": { box: [-0.2419, -0.2419, 1.4839, 1.5806], overhang: [0, 0, 0, 0.1411] },
  "dialogue-box": { box: [-0.371, -0.371, 1.7419, 1.8871], overhang: [0.2621, 0, 0.2621, 0.4879] },
  "disc-bounce": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0, 0, 0, 0] },
  "disc-bounce-7k": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0, 0, 0, 0] },
  "error-cascade": { box: [-0.2419, -0.2419, 1.6129, 1.4839], overhang: [0, 0.1815, 0.3387, 0] },
  "fairy-lights": { squareWindow: true, box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.0927, 0.0766, 0.0927, 0] },
  "flames-blue": { roundStill: true, box: [-0.3548, -0.6613, 1.7097, 1.7742], overhang: [0.0847, 0.5, 0.0847, 0.0766] },
  lightning: { roundStill: true, box: [-0.4516, -0.4516, 1.9032, 1.9032], overhang: [0.2742, 0.2339, 0.2944, 0.1895] },
  "spectrum-bars": { box: [-0.2419, -0.2419, 1.4839, 1.6613], overhang: [0.0282, 0, 0.0282, 0.3992] },
  "jewel-case": { squareWindow: true, stillOnly: true, box: [-0.1935, -0.0968, 1.6935, 1.1935], overhang: [0.1492, 0.0524, 0.4556, 0.0524] },
  "sheet-music": { box: [-0.4194, 0.0, 1.9032, 1.4839], overhang: [0.3508, 0, 0.4476, 0.3387] },
  "focus-lines": { roundStill: true, box: [-0.5645, -0.5645, 2.129, 2.129], overhang: [0.4718, 0.5323, 0.5161, 0.4435] },
  "fish-tank": { roundStill: true, box: [-0.2903, -0.2419, 1.5806, 1.5806], overhang: [0.254, 0.2218, 0.254, 0.2621] },
  "stage-curtains": { squareWindow: true, stillOnly: true, box: [-0.2903, -0.2258, 1.5806, 1.3548], overhang: [0.254, 0.1895, 0.254, 0.1089] },
  thorns: { roundStill: true, stillOnly: true, box: [-0.1774, -0.1774, 1.3548, 1.3548], overhang: [0.1331, 0.1492, 0.1452, 0.129] },
  chains: { roundStill: true, stillOnly: true, box: [-0.1774, -0.1774, 1.3548, 1.4839], overhang: [0.0968, 0.0968, 0.0968, 0.2702] },
  "double-line": { roundStill: true, stillOnly: true, box: [-0.1452, -0.1452, 1.2903, 1.2903], overhang: [0.1008, 0.0968, 0.1008, 0.1089] },
  "rice-bowl": { roundStill: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.2258, -0.1694, 0.3407, 0.3347] },
  "noodle-bowl": { roundStill: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.3004, 0.2984, 0.3185, 0.3347] },
  "retry-counter": { roundStill: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.2863, 0.2843, 0.2863, 0.3306] },
  cassette: { roundStill: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.2137, 0.1915, 0.2137, 0.3649] },
  "treasure-chest": { roundStill: true, box: [-0.4677, -0.4677, 1.9355, 1.9355], overhang: [0.3105, 0.3871, 0.3105, 0.4395] },
  "wanted-poster": { roundStill: true, box: [-0.5, -0.5, 2, 2], overhang: [0.2984, 0.3871, 0.3629, 0.375] },
  "tavern-sign": { roundStill: true, box: [-0.5645, -0.5645, 2.129, 2.129], overhang: [0.2661, 0.3347, 0.254, 0.3105] },
  banknote: { roundStill: true, stillOnly: true, box: [-0.6613, -0.6613, 2.3226, 2.3226], overhang: [0.3952, 0.1492, 0.3952, 0.2056] },
  "money-rain": { roundStill: true, box: [-0.5645, -0.5645, 2.129, 2.129], overhang: [0.3024, 0.3226, 0.2984, 0.3105] },
  "teto-hair": { roundStill: true, stillOnly: true, box: [-0.5645, -0.6452, 2.129, 2.129], overhang: [0.4718, 0.4395, 0.4718, 0] },
  "mango-box": { roundStill: true, stillOnly: true, box: [-0.2742, -0.2984, 1.5484, 1.629], overhang: [0.235, 0.261, 0.234, 0.279] },
  "miku-hair": { roundStill: true, stillOnly: true, box: [-0.4274, -0.5, 1.8629, 2.0161], overhang: [0.389, 0.468, 0.399, 0.47] },
  "sticker-laptop": { roundStill: true, stillOnly: true, box: [-0.3387, -0.1613, 1.6774, 1.7097], overhang: [0.302, 0.123, 0.302, 0.497] },
  "block-portal": { roundStill: true, stillOnly: true, box: [-0.3629, -0.3306, 1.7419, 1.7903], overhang: [0.327, 0.298, 0.335, 0.423] },
  "horse-ears": { roundStill: true, stillOnly: true, box: [-0.3468, -0.5, 1.7581, 2.0242], overhang: [0.3105, 0.4617, 0.375, 0.4859] },
  "fox-ears": { roundStill: true, stillOnly: true, box: [-0.3871, -0.4839, 1.7581, 1.9274], overhang: [0.351, 0.452, 0.333, 0.399] },
  "boombox": { roundStill: true, stillOnly: true, box: [-0.4274, -0.5, 1.8468, 2.0323], overhang: [0.3891, 0.4637, 0.3871, 0.498] },
  butterflies: { roundStill: true, stillOnly: true, box: [-0.3548, -0.3548, 1.7097, 1.7097], overhang: [0.3065, 0.3105, 0.2984, 0.2823] },
  "butterflies-monarch": { roundStill: true, stillOnly: true, box: [-0.3548, -0.3548, 1.7097, 1.7097], overhang: [0.3065, 0.3105, 0.2984, 0.2823] },
  "maze-chase": { squareWindow: true, box: [-0.2979, -0.3936, 1.5957, 1.6915], overhang: [0.2553, 0.3511, 0.2553, 0.2553] },
  "fighter-bars": { squareWindow: true, stillOnly: true, box: [-0.4677, -0.5161, 1.9355, 2.0484], overhang: [0.4032, 0.4677, 0.4032, 0.4516] },
  "portal-ring": { roundStill: true, box: [-0.4355, -0.4194, 1.871, 1.8548], overhang: [0.2782, 0.2218, 0.3871, 0.3468] },
  "portal-orange": { roundStill: true, box: [-0.4355, -0.4194, 1.871, 1.8548], overhang: [0.2782, 0.2218, 0.3871, 0.3468] },
  "ink-splat": { roundStill: true, stillOnly: true, box: [-0.3387, -0.2903, 1.6774, 1.6613], overhang: [0.2944, 0.246, 0.3024, 0.3185] },
  "life-and-mana": { roundStill: true, stillOnly: true, box: [-0.3548, -0.2742, 1.7097, 1.6613], overhang: [0.2984, 0.2339, 0.2984, 0.3145] },
  "rune-stone": { roundStill: true, stillOnly: true, box: [-0.4032, -0.4032, 1.8065, 1.8226], overhang: [0.3589, 0.3548, 0.3306, 0.3347] },
  "calling-card": { roundStill: true, stillOnly: true, box: [-0.4355, -0.4194, 1.8548, 1.9032], overhang: [0.3831, 0.3831, 0.3669, 0.4032] },
  menacing: { roundStill: true, stillOnly: true, box: [-0.3226, -0.2258, 1.6774, 1.5645], overhang: [0.2702, 0.1815, 0.2903, 0.2702] },
  mecha: { roundStill: true, stillOnly: true, box: [-0.3065, -0.3387, 1.6129, 1.6774], overhang: [0.246, 0.2984, 0.246, 0.2661] },
  "crossed-katanas": { roundStill: true, stillOnly: true, box: [-0.3226, -0.3387, 1.6774, 1.7258], overhang: [0.2702, 0.2903, 0.2863, 0.3145] },
  "koi-pond": { roundStill: true, stillOnly: true, box: [-0.3226, -0.3065, 1.6613, 1.6452], overhang: [0.2702, 0.2661, 0.2742, 0.2702] },
  kintsugi: { roundStill: true, stillOnly: true, box: [-0.4194, -0.4032, 1.8548, 1.8548], overhang: [0.371, 0.3629, 0.3669, 0.371] },
  roses: { roundStill: true, stillOnly: true, box: [-0.4355, -0.4677, 1.8871, 1.9839], overhang: [0.379, 0.4274, 0.3952, 0.4395] },
  "roses-white": { roundStill: true, stillOnly: true, box: [-0.4355, -0.4677, 1.8871, 1.9839], overhang: [0.379, 0.4274, 0.3952, 0.4395] },
  "roses-blue": { roundStill: true, stillOnly: true, box: [-0.4355, -0.4677, 1.8871, 1.9839], overhang: [0.379, 0.4274, 0.3952, 0.4395] },
  geode: { roundStill: true, stillOnly: true, box: [-0.4032, -0.3871, 1.7903, 1.8387], overhang: [0.3508, 0.3387, 0.3306, 0.3831] },
  "geode-emerald": { roundStill: true, stillOnly: true, box: [-0.4032, -0.3871, 1.7903, 1.8387], overhang: [0.3508, 0.3387, 0.3306, 0.3831] },
  "geode-rose": { roundStill: true, stillOnly: true, box: [-0.4032, -0.3871, 1.7903, 1.8387], overhang: [0.3508, 0.3387, 0.3306, 0.3831] },
  "ribbon-lace": { roundStill: true, stillOnly: true, box: [-0.3387, -0.3387, 1.6935, 1.7097], overhang: [0.2863, 0.2863, 0.2863, 0.3024] },
  "gallery-frame": { roundStill: true, stillOnly: true, box: [-0.3548, -0.3387, 1.7097, 1.7097], overhang: [0.2984, 0.2903, 0.2984, 0.3105] },
  "chrome-tribal": { roundStill: true, stillOnly: true, box: [-0.3226, -0.3226, 1.6613, 1.6613], overhang: [0.2742, 0.2823, 0.2742, 0.2823] },
  "spider-web": { roundStill: true, stillOnly: true, box: [-0.2742, -0.2581, 1.7097, 1.5484], overhang: [0.2218, 0.2218, 0.3952, 0.2218] },
  magma: { roundStill: true, stillOnly: true, box: [-0.4194, -0.4355, 1.8548, 1.871], overhang: [0.375, 0.3831, 0.371, 0.371] },
  "piano-ring": { roundStill: true, stillOnly: true, box: [-0.4355, -0.4194, 1.871, 1.871], overhang: [0.375, 0.375, 0.375, 0.379] },
  "neon-sign": { roundStill: true, stillOnly: true, box: [-0.3065, -0.2903, 1.6129, 1.6452], overhang: [0.2419, 0.2379, 0.2419, 0.2823] },
  "magic-circle": { roundStill: true, stillOnly: true, box: [-0.4194, -0.4194, 1.8387, 1.8387], overhang: [0.3387, 0.3427, 0.3427, 0.3468] },
  "system-window": { roundStill: true, stillOnly: true, box: [-0.3387, -0.3065, 1.6774, 1.7742], overhang: [0.2742, 0.2298, 0.2782, 0.3871] },
  "barbed-wire": { roundStill: true, stillOnly: true, box: [-0.2903, -0.2903, 1.6129, 1.6129], overhang: [0.2581, 0.25, 0.2742, 0.2581] },
  "pixel-city": { squareWindow: true, box: [-0.3696, -0.3478, 1.7391, 1.6957], overhang: [0.3261, 0.3043, 0.3261, 0.3043] },
  "pixel-valley": { squareWindow: true, box: [-0.4362, -0.3617, 1.8191, 1.7234], overhang: [0.3936, 0.3191, 0.3404, 0.3191] },
  "alien-invaders": { squareWindow: true, box: [-0.4355, -0.5, 1.871, 2.0323], overhang: [0.371, 0.4516, 0.371, 0.4516] },
  synthwave: { roundStill: true, stillOnly: true, box: [-0.4032, -0.3548, 1.7903, 1.6452], overhang: [0.3266, 0.2823, 0.3185, 0.2258] },
  succulents: { roundStill: true, stillOnly: true, box: [-0.4194, -0.4032, 1.8387, 1.8387], overhang: [0.3629, 0.3548, 0.3548, 0.3548] },
  beach: { roundStill: true, stillOnly: true, box: [-0.3387, -0.2742, 1.6613, 1.6613], overhang: [0.2742, 0.2258, 0.2702, 0.3065] },
  "treasure-map": { roundStill: true, stillOnly: true, box: [-0.4032, -0.4355, 1.8226, 1.9032], overhang: [0.3427, 0.3871, 0.3548, 0.3911] },
  "kitsune-mask": { roundStill: true, stillOnly: true, box: [-0.2581, -0.3387, 1.6129, 1.7097], overhang: [0.2056, 0.3024, 0.2944, 0.3024] },
  "broken-glass": { roundStill: true, stillOnly: true, box: [-0.3065, -0.3226, 1.6129, 1.6613], overhang: [0.25, 0.2823, 0.2581, 0.2742] },
  "pixel-space": { squareWindow: true, stillOnly: true, box: [-0.4149, -0.3404, 1.8085, 1.7128], overhang: [0.3723, 0.2979, 0.3511, 0.3298] },
  "pixel-reef": { squareWindow: true, stillOnly: true, box: [-0.3298, -0.3404, 1.6809, 1.6809], overhang: [0.2872, 0.2979, 0.3085, 0.2979] },
  honeycomb: { roundStill: true, stillOnly: true, box: [-0.4355, -0.4677, 1.8871, 1.9677], overhang: [0.3831, 0.4234, 0.3831, 0.4274] },
  "lemon-branch": { roundStill: true, stillOnly: true, box: [-0.3387, -0.3387, 1.6774, 1.7097], overhang: [0.2823, 0.2944, 0.2863, 0.2944] },
  "mushroom-ring": { roundStill: true, stillOnly: true, box: [-0.3387, -0.3387, 1.6774, 1.629], overhang: [0.2863, 0.2621, 0.2782, 0.2298] },
  "gallery-black": { roundStill: true, stillOnly: true, box: [-0.3548, -0.3387, 1.7097, 1.7097], overhang: [0.2984, 0.2903, 0.2984, 0.3105] },
  camellia: { roundStill: true, stillOnly: true, box: [-0.3387, -0.3065, 1.6774, 1.6452], overhang: [0.2823, 0.2661, 0.2863, 0.2621] },
  "adventure-hud": { squareWindow: true, stillOnly: true, box: [-0.3511, -0.3723, 1.7021, 1.7234], overhang: [0.3085, 0.3298, 0.3085, 0.3085] },
  visualizer: { roundStill: true, box: [-0.4032, -0.3065, 1.8065, 1.7742], overhang: [0.3347, 0.1573, 0.3347, 0.4032] },
  "crystal-growth": { roundStill: true, stillOnly: true, box: [-0.371, -0.3387, 1.7097, 1.7097], overhang: [0.2742, 0.2621, 0.2016, 0.2661] },
  "silver-filigree": { roundStill: true, stillOnly: true, box: [-0.3548, -0.3548, 1.7097, 1.7097], overhang: [0.3024, 0.3024, 0.3024, 0.3024] },
  "pop-art": { roundStill: true, stillOnly: true, box: [-0.3226, -0.3387, 1.629, 1.7258], overhang: [0.2782, 0.2863, 0.2419, 0.3226] },
  glitch: { roundStill: true, stillOnly: true, box: [-0.3226, -0.2742, 1.629, 1.5645], overhang: [0.2823, 0.2339, 0.2581, 0.2258] },
  "toy-bricks": { roundStill: true, stillOnly: true, box: [-0.3548, -0.2903, 1.7258, 1.6774], overhang: [0.2984, 0.25, 0.3065, 0.3065] },
  "black-lightning": { roundStill: true, stillOnly: true, box: [-0.3387, -0.3065, 1.6935, 1.6613], overhang: [0.2661, 0.254, 0.2863, 0.2863] },
  "pixel-sakura": { squareWindow: true, stillOnly: true, box: [-0.4043, -0.3404, 1.8298, 1.6809], overhang: [0.3617, 0.2979, 0.383, 0.2979] },
  "pixel-ship": { squareWindow: true, stillOnly: true, box: [-0.3878, -0.398, 1.7857, 1.8061], overhang: [0.3469, 0.3571, 0.3571, 0.3673] },
  "black-hole": { roundStill: true, stillOnly: true, box: [-0.3387, -0.3387, 1.6774, 1.6774], overhang: [0.2823, 0.2742, 0.2621, 0.2702] },
  "manga-page": { squareWindow: true, stillOnly: true, box: [-0.3226, -0.3387, 1.6452, 1.6774], overhang: [0.2621, 0.2903, 0.2621, 0.2621] },
  countdown: { squareWindow: true, stillOnly: true, box: [-0.3065, -0.3548, 1.6129, 1.7903], overhang: [0.2258, 0.2782, 0.2298, 0.3669] },
  mahjong: { squareWindow: true, stillOnly: true, box: [-0.2742, -0.2581, 1.5484, 1.5484], overhang: [0.2097, 0.2097, 0.2097, 0.2137] },
  hanafuda: { roundStill: true, stillOnly: true, box: [-0.2097, -0.3548, 1.4355, 1.7419], overhang: [0.1532, 0.3065, 0.1613, 0.3065] },
  watching: { roundStill: true, stillOnly: true, box: [-0.3387, -0.2742, 1.6613, 1.629], overhang: [0.2903, 0.2218, 0.2581, 0.2863] },
  "modular-synth": { squareWindow: true, stillOnly: true, box: [-0.3226, -0.3065, 1.6452, 1.6774], overhang: [0.2581, 0.2621, 0.2581, 0.2903] },
  porthole: { squareWindow: true, stillOnly: true, box: [-0.3387, -0.2903, 1.6774, 1.6613], overhang: [0.2903, 0.25, 0.2742, 0.3065] },
  danmaku: { roundStill: true, stillOnly: true, box: [-0.3871, -0.3871, 1.7903, 1.7903], overhang: [0.3266, 0.3266, 0.3266, 0.3306] },
  "style-meter": { roundStill: true, stillOnly: true, box: [-0.4355, -0.4194, 1.8548, 1.8387], overhang: [0.371, 0.3468, 0.3548, 0.3387] },
  cavern: { roundStill: true, stillOnly: true, box: [-0.3226, -0.3226, 1.6613, 1.6452], overhang: [0.2742, 0.2782, 0.2823, 0.2702] },
  "bamboo-moon": { roundStill: true, stillOnly: true, box: [-0.3387, -0.3226, 1.6774, 1.6774], overhang: [0.2782, 0.2782, 0.2782, 0.2782] },
  "sky-lanterns": { roundStill: true, stillOnly: true, box: [-0.3387, -0.3226, 1.6774, 1.6774], overhang: [0.2782, 0.2782, 0.2782, 0.2782] },
  "capybara-onsen": { roundStill: true, stillOnly: true, box: [-0.3548, -0.3226, 1.7258, 1.7097], overhang: [0.3024, 0.2863, 0.3065, 0.3105] },
  "mermaid-shell": { roundStill: true, stillOnly: true, box: [-0.3065, -0.2581, 1.629, 1.5806], overhang: [0.2581, 0.2218, 0.2621, 0.25] },
  "save-crystal": { roundStill: true, stillOnly: true, box: [-0.3387, -0.3871, 1.6774, 1.8065], overhang: [0.2702, 0.2984, 0.2742, 0.3468] },
  "pixel-library": { squareWindow: true, stillOnly: true, box: [-0.3587, -0.3587, 1.7174, 1.7065], overhang: [0.3152, 0.3152, 0.3152, 0.3043] },
  "pixel-autumn": { squareWindow: true, stillOnly: true, box: [-0.3723, -0.383, 1.7447, 1.734], overhang: [0.3298, 0.3404, 0.3298, 0.3085] },
  "speaker-wall": { squareWindow: true, stillOnly: true, box: [-0.3226, -0.3226, 1.6452, 1.6613], overhang: [0.2621, 0.2702, 0.2621, 0.2661] },
  antlers: { roundStill: true, stillOnly: true, box: [-0.371, -0.2742, 1.7419, 1.6613], overhang: [0.3185, 0.2339, 0.3145, 0.3226] },
  "summer-wires": { roundStill: true, stillOnly: true, box: [-0.3387, -0.3226, 1.6774, 1.6774], overhang: [0.2782, 0.2782, 0.2782, 0.2782] },
  "paper-forest": { squareWindow: true, stillOnly: true, box: [-0.3387, -0.3548, 1.6935, 1.7097], overhang: [0.2823, 0.2823, 0.2823, 0.2823] },
  "tooled-leather": { roundStill: true, stillOnly: true, box: [-0.3387, -0.3226, 1.6774, 1.6774], overhang: [0.2823, 0.2782, 0.2782, 0.2782] },
  "travel-chess": { roundStill: true, stillOnly: true, box: [-0.3387, -0.3065, 1.6935, 1.6452], overhang: [0.2782, 0.2661, 0.2823, 0.2581] },
  "tv-stack": { roundStill: true, stillOnly: true, box: [-0.3387, -0.3065, 1.6774, 1.6613], overhang: [0.2742, 0.2661, 0.2742, 0.2782] },
  "joker-hand": { roundStill: true, stillOnly: true, box: [-0.3404, -0.2766, 1.6809, 1.5426], overhang: [0.2979, 0.234, 0.2979, 0.2234] },
  "fps-hud": { squareWindow: true, stillOnly: true, box: [-0.3402, -0.1546, 1.6804, 1.4742], overhang: [0.299, 0.1134, 0.299, 0.2784] },
  "dual-screen": { squareWindow: true, stillOnly: true, box: [-0.5, -0.1935, 2.0, 2.0484], overhang: [0.4355, 0.1532, 0.4355, 0.7863] },
  chainsaw: { squareWindow: true, stillOnly: true, box: [-0.4516, -0.2742, 1.9194, 1.8065], overhang: [0.3911, 0.2298, 0.4073, 0.4556] },
  "tier-list": { squareWindow: true, stillOnly: true, box: [-0.3387, -0.2581, 1.5806, 1.7097], overhang: [0.2863, 0.2137, 0.1734, 0.3669], tierRows: true },
  "solitaire-cascade": { squareWindow: true, stillOnly: true, box: [-0.3387, -0.3065, 1.6774, 1.6774], overhang: [0.2782, 0.2581, 0.2823, 0.2944] },
  "vector-rocks": { squareWindow: true, stillOnly: true, box: [-0.3387, -0.3226, 1.6935, 1.6774], overhang: [0.2823, 0.2823, 0.2823, 0.2863] },
  "homepage-1999": { squareWindow: true, stillOnly: true, box: [-0.4355, -0.5, 1.871, 2.0323], overhang: [0.371, 0.4516, 0.379, 0.4677], nameText: [{ rect: [0.1035, 0.0315, 0.7026, 0.0607], units: [163, 15.3], size: 9, font: "sans", color: "#fff", align: "left", letters: "upper", after: "'S HOME PAGE !!!" }, { rect: [0.2026, 0.0899, 0.7371, 0.0472], units: [171, 11.9], size: 7, font: "sans", color: "#202020", align: "left", letters: "address", before: "http://members.mania/~", after: "/index.html" }] },
  "visual-novel": { roundStill: true, stillOnly: true, box: [-0.3226, -0.2742, 1.7742, 1.7581], overhang: [0.25, 0.2056, 0.371, 0.4194], nameText: [{ rect: [0.112, 0.7192, 0.2473, 0.0663], units: [64, 17], size: 10, font: "fredoka", color: "#fff", inset: 2 }] },
  skull: { roundStill: true, stillOnly: true, box: [-0.3387, -0.3387, 1.9355, 1.9355], overhang: [0.2702, 0.25, 0.3226, 0.3145] },
  "propeller-hat": { roundStill: true, box: [-0.5645, -0.6452, 2.129, 2.129], overhang: [0, 0.6048, 0, 0] },
  "propeller-hat-candy": { roundStill: true, box: [-0.5645, -0.6452, 2.129, 2.129], overhang: [0.2137, 0.6048, 0, 0.3024] },
  "snow-globe": { roundStill: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.1996, 0.2319, 0.1995, 0.3528] },
  "train-window": { roundStill: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.2218, 0.1835, 0.2217, 0.1834] },
  "knight-helmet": { stillOnly: true, box: [-0.2097, -0.5, 1.4194, 1.871], overhang: [0.1734, 0.3871, 0.1734, 0.2782] },
  "knit-hood": { roundStill: true, stillOnly: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.2218, 0.2198, 0.2257, 0.2257] },
  arcade: { roundStill: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.2016, 0.3105, 0.2016, 0.2702] },
  matsuri: { roundStill: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.3145, 0.254, 0.3185, 0.1694] },
  clockwork: { roundStill: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.2661, 0.3065, 0.3185, 0.3185] },
  flames: { roundStill: true, box: [-0.3548, -0.6613, 1.7097, 1.7742], overhang: [0.0847, 0.5, 0.0847, 0.0766] },
  "five-star-pull": { box: [-0.4032, -0.3226, 1.8065, 1.6935], overhang: [0.3508, 0, 0.3589, 0.1532] },
  "gamma-orbit": { box: [-0.3065, -0.371, 1.6129, 1.6774], overhang: [0.246, 0, 0.254, 0] },
  "greek-circle": { box: [-0.5081, -0.5565, 2.0161, 2.0726], overhang: [0.2621, 0.3105, 0.2621, 0.2742] },
  "hakurei-torii": { roundStill: true, box: [-0.3548, -0.4839, 1.7097, 1.8226], overhang: [0.3548, 0.4839, 0.3548, 0.2419] },
  "halo-cyan": { box: [-0.2419, -0.5161, 1.4839, 1.5161], overhang: [0, 0.3548, 0, 0] },
  "halo-pink": { box: [-0.2419, -0.5161, 1.4839, 1.5161], overhang: [0, 0.3468, 0, 0] },
  "hanging-stellium": { box: [-0.2984, -0.2984, 1.4839, 1.4839], overhang: [0, 0.0847, 0.1008, 0] },
  "highlighter-loop": { box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.2137, 0.1089, 0.1815, 0.1613] },
  "hit-error": { box: [-0.2419, -0.2419, 1.4839, 1.6935], overhang: [0.0202, 0, 0.0202, 0.2218] },
  "hit-error-bad": { box: [-0.2419, -0.2419, 1.4839, 1.6935], overhang: [0.0202, 0, 0.0202, 0.2218] },
  "hit-error-reverse": { box: [-0.2419, -0.2419, 1.4839, 1.6935], overhang: [0.0202, 0, 0.0202, 0.2218] },
  "hp-bar": { box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.2944, 0, 0.2944, 0.2782] },
  "ice-fairy": { box: [-0.5645, -0.3548, 2.129, 1.5806], overhang: [0.5645, 0.2702, 0.5645, 0.1169] },
  "ink-plum": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0, 0.2419, 0.2419, 0.1532] },
  "judge-line": { box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.3629, 0.3669, 0.3629, 0.3669] },
  "judgement-pop": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0, 0.1371, 0, 0] },
  "kappa-signal": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.1169, 0.0484, 0.1532, 0.121] },
  "knob-lasers": { box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.371, 0.371, 0.371, 0.371] },
  "light-wings-1": { roundStill: true, box: [-0.9194, -0.8065, 2.8387, 2.0161], overhang: [0.4919, 0.1452, 0.4919, 0] },
  "light-wings-2": { roundStill: true, box: [-0.9194, -0.8065, 2.8387, 2.0161], overhang: [0.6613, 0.3589, 0.6613, 0] },
  "light-wings-3": { roundStill: true, box: [-0.9194, -0.8065, 2.8387, 2.0161], overhang: [0.8185, 0.5565, 0.8185, 0] },
  "ln-hold-1": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.1008, 0.125, 0.1008, 0.0766] },
  "ln-hold-13": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.125, 0.1048, 0.125, 0.1048] },
  "ln-hold-17": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.125, 0.1048, 0.125, 0.1048] },
  "ln-hold-5": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.1008, 0.125, 0.1008, 0.0766] },
  "ln-hold-9": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.125, 0.125, 0.125, 0.1048] },
  "loading-bar": { box: [-0.2419, -0.2419, 1.4839, 1.5806], overhang: [0, 0, 0, 0.121] },
  "makiba-peek": { roundStill: true, box: [-0.2903, -0.3387, 1.5806, 1.5806], overhang: [0.0726, 0.3306, 0.1169, 0.0847] },
  "makiba-chubby": { roundStill: true, box: [-0.2903, -0.3387, 1.5806, 1.5806], overhang: [0.0726, 0.3387, 0.1169, 0.0847] },
  "margin-doodles": { squareWindow: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.2863, 0.2581, 0.2823, 0.3024] },
  "neon-ears": { box: [-0.2419, -0.3387, 1.4839, 1.5806], overhang: [0, 0.2944, 0, 0] },
  "note-highway": { box: [-0.2419, -0.4677, 1.4839, 1.7097], overhang: [0, 0.3952, 0, 0] },
  "old-photo": { squareWindow: true, box: [-0.2419, -0.2419, 1.4839, 1.6129], overhang: [0.1371, 0.2339, 0.1411, 0.3548], avatarFilter: "sepia(0.55) saturate(0.75) contrast(1.05)" },
  "paint-canvas": { squareWindow: true, box: [-0.2903, -0.2419, 1.5323, 1.5323], overhang: [0.25, 0.0685, 0.0887, 0.254] },
  paperclip: { box: [-0.2419, -0.2419, 1.6613, 1.5323], overhang: [0, 0, 0.3226, 0.1855] },
  "pass-stamp": { roundStill: true, box: [-0.2419, -0.2419, 1.8065, 1.8548], overhang: [0.0081, 0, 0.3226, 0.3306] },
  "pencil-boil": { squareWindow: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.2823, 0.2903, 0.3065, 0.2944] },
  "percy-check": { box: [-0.2419, -0.2419, 1.4839, 1.7258], overhang: [0.1331, 0.1371, 0.1331, 0.254] },
  pipes: { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.1815, 0.1694, 0.1815, 0.1935] },
  "pity-counter": { squareWindow: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.0887, 0.0887, 0.0887, 0.2016] },
  "pixel-hearts": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0, 0.0968, 0, 0] },
  "rail-pass": { squareWindow: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.1331, 0.3306, 0.1331, 0.1411] },
  "rain-cloud": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0, 0.2056, 0.2339, 0.0202] },
  "rainbow-crystal-wings": { box: [-0.6774, -0.2903, 2.3548, 1.3548], overhang: [0.621, 0.0605, 0.629, 0] },
  "reimu-ribbon": { box: [0.0806, -0.5161, 1.4194, 1.0484], overhang: [0, 0.3669, 0.3548, 0] },
  "results-grade": { squareWindow: true, box: [-0.3145, -0.3145, 1.7742, 1.7419], overhang: [0.1089, 0.1089, 0.3347, 0.2863], stillOnly: true },
  "save-star": { box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0, 0, 0.3266, 0.0363] },
  "scarlet-moon": { roundStill: true, box: [-0.4516, -0.6613, 2.0323, 1.7903], overhang: [0, 0.5484, 0.4677, 0] },
  "scratch-deck": { box: [-0.371, -0.371, 1.7419, 1.871], overhang: [0.2097, 0, 0.2097, 0.3952] },
  "seven-key": { box: [-0.3387, -0.2419, 1.6774, 1.6452], overhang: [0.1089, 0, 0.1089, 0.1815] },
  "skill-radar": { box: [-0.5, -0.5, 2.0, 1.9677], overhang: [0.2742, 0.2863, 0.2742, 0.2298] },
  "soul-shatter": { box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.0081, 0, 0.1532, 0.371] },
  "spell-card": { box: [-0.5484, -0.5484, 2.0968, 2.0968], overhang: [0.5484, 0.5484, 0.5484, 0.5484] },
  "slim-ring": { roundStill: true, box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.121, 0.121, 0.121, 0.121] },
  "ssr-card": { squareWindow: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.2097, 0.1694, 0.1008, 0.3185] },
  "stage-four-fail": { box: [-0.4032, -0.3065, 1.6774, 1.5806], overhang: [0.2863, 0.2056, 0.2016, 0.1976] },
  "stair-roll": { box: [-0.2903, -0.2903, 1.5806, 1.5806], overhang: [0.2258, 0.254, 0.2258, 0.2339] },
  "stellium-orbit": { roundStill: true, box: [-0.3065, -0.371, 1.6129, 1.6774], overhang: [0.3065, 0.3266, 0.3065, 0.2298] },
  "step-pad": { squareWindow: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.371, 0.371, 0.371, 0.371] },
  "susies-idea": { box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.1089, 0, 0.0968, 0.2298] },
  "sv-gimmick": { box: [-0.2419, -0.7258, 1.4839, 1.9677], overhang: [0.0202, 0.4798, 0.0202, 0] },
  "taped-page": { squareWindow: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.2419, 0.25, 0.254, 0.3387] },
  "term-boot": { squareWindow: true, box: [-0.2419, -0.2419, 1.4839, 1.5806], overhang: [0.1169, 0.1815, 0.1169, 0.3065] },
  "term-hud": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.2218, 0.1815, 0.2339, 0.1734] },
  "term-rain": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.2339, 0.2419, 0.2177, 0.2419] },
  "term-window": { squareWindow: true, box: [-0.2419, -0.2419, 1.4839, 1.6452], overhang: [0.1694, 0.2298, 0.1694, 0.4032] },
  "time-stop-knives": { box: [-0.5323, -0.5323, 2.0645, 2.0645], overhang: [0.5121, 0.504, 0.5121, 0.5202] },
  "trophy-shelf": { danShelf: true, stillOnly: true, box: [-0.3548, -0.2419, 1.7097, 1.8629], overhang: [0.1492, 0, 0.1492, 0.3871] },
  viewfinder: { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.0806, 0.1895, 0.0806, 0.1976] },
  "wash-ring": { roundStill: true, box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.371, 0.3669, 0.371, 0.371] },
  "wings-feather-1": { roundStill: true, box: [-0.8548, -0.7581, 2.871, 1.9677], overhang: [0.7223, 0, 0.7235, 0] },
  "wings-feather-2": { roundStill: true, box: [-0.8548, -0.7581, 2.871, 1.9677], overhang: [0.7334, 0.2501, 0.7346, 0] },
  "wings-feather-3": { roundStill: true, box: [-0.8548, -0.7581, 2.871, 1.9677], overhang: [0.7334, 0.4931, 0.7346, 0] },
  "wings-gold-1": { box: [-0.8548, -0.7581, 2.871, 1.9677], overhang: [0.6561, 0, 0.6573, 0] },
  "wings-gold-2": { roundStill: true, box: [-0.8548, -0.7581, 2.871, 1.9677], overhang: [0.6837, 0.2391, 0.6849, 0] },
  "wings-gold-3": { roundStill: true, box: [-0.8548, -0.7581, 2.871, 1.9677], overhang: [0.6837, 0.4544, 0.6849, 0] },
  "wings-pink-1": { roundStill: true, box: [-0.8548, -0.7581, 2.871, 1.9677], overhang: [0.7831, 0.0569, 0.7842, 0] },
  "wings-pink-2": { roundStill: true, box: [-0.8548, -0.7581, 2.871, 1.9677], overhang: [0.8107, 0.3329, 0.8118, 0] },
  "wings-pink-3": { roundStill: true, box: [-0.8548, -0.7581, 2.871, 1.9677], overhang: [0.8107, 0.5648, 0.8118, 0] },
  "wings-soft-1": { roundStill: true, box: [-0.8548, -0.7581, 2.871, 1.9677], overhang: [0.5898, 0.1563, 0.5855, 0] },
  "wings-soft-2": { roundStill: true, box: [-0.8548, -0.7581, 2.871, 1.9677], overhang: [0.5898, 0.4047, 0.5855, 0] },
  "wings-soft-3": { roundStill: true, box: [-0.8548, -0.7581, 2.871, 1.9677], overhang: [0.5898, 0.5869, 0.5855, 0] },
  "wings-swept-1": { box: [-0.8548, -0.7581, 2.871, 1.9677], overhang: [0.6947, 0, 0.6904, 0] },
  "wings-swept-2": { box: [-0.8548, -0.7581, 2.871, 1.9677], overhang: [0.7389, 0.1728, 0.7401, 0] },
  "wings-swept-3": { roundStill: true, box: [-0.8548, -0.7581, 2.871, 1.9677], overhang: [0.7389, 0.3992, 0.7401, 0] },
  "winter-pine": { box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.2419, 0.2419, 0.2419, 0.2419] },
  "witch-broom": { box: [-0.6935, -0.5484, 1.9839, 1.9355], overhang: [0.6492, 0.496, 0.25, 0.3387] },
  "witch-hat": { roundStill: true, box: [-0.4839, -0.7742, 1.4194, 1.0968], overhang: [0.254, 0.5242, 0, 0], stillOnly: true },
  "wobbly-window": { squareWindow: true, box: [-0.4194, -0.4032, 1.8387, 1.8226], overhang: [0.2258, 0.25, 0.2419, 0.2581] },
  "xp-window": { squareWindow: true, box: [-0.2419, -0.2419, 1.4839, 1.4839], overhang: [0.0887, 0.2016, 0.0887, 0.0887] },
  "yinyang-orbs": { box: [-0.371, -0.371, 1.7419, 1.7419], overhang: [0.3427, 0.3226, 0.3427, 0.3629] },
  "zenith-orbit": { roundStill: true, box: [-0.3065, -0.371, 1.6129, 1.6774], overhang: [0.3065, 0.3266, 0.3065, 0.2298] },
} as const satisfies Record<string, FrameGeometry>;

/* The site's own frames, by id. */
export type BuiltInFrameId = keyof typeof FRAME_GEOMETRY;
/* A frame a supporter made in the workshop, by its backend id ("u12"). */
export type WorkshopFrameId = `u${number}`;
export type SupporterAvatarFrameId = BuiltInFrameId | WorkshopFrameId;

export const SUPPORTER_AVATAR_FRAMES = Object.keys(FRAME_GEOMETRY) as BuiltInFrameId[];

/* The workshop template every made frame is drawn on: a square canvas with
   the avatar inset the same on every side, at twice the profile's size. */
export const WORKSHOP_FRAME_TEMPLATE = { size: 384, avatar: 248, inset: 68 } as const;
const WORKSHOP_BOX = [
  -WORKSHOP_FRAME_TEMPLATE.inset / WORKSHOP_FRAME_TEMPLATE.avatar,
  -WORKSHOP_FRAME_TEMPLATE.inset / WORKSHOP_FRAME_TEMPLATE.avatar,
  WORKSHOP_FRAME_TEMPLATE.size / WORKSHOP_FRAME_TEMPLATE.avatar,
  WORKSHOP_FRAME_TEMPLATE.size / WORKSHOP_FRAME_TEMPLATE.avatar,
] as const;

/* What a page needs to draw a workshop frame: its files and how far its art reaches. */
export interface WorkshopFrameArt {
  name: string;
  still: string;
  video: string | null;
  /* The still drawn round a round avatar, for lists; without it lists keep the avatar square. */
  round: string | null;
  /* The round version's loop. */
  roundVideo: string | null;
  overhang: readonly [number, number, number, number];
}

/* Workshop frames this page has been told about (payloads that name one carry
   its art as `frameArt`). An unknown one draws nothing until its art arrives. */
const workshopFrames = new Map<string, { art: WorkshopFrameArt; geometry: FrameGeometry }>();
const workshopListeners = new Set<() => void>();

export function isWorkshopFrameId(value: unknown): value is WorkshopFrameId {
  return typeof value === "string" && /^u\d{1,12}$/.test(value);
}

export function parseWorkshopFrameArt(raw: unknown): Record<string, WorkshopFrameArt> {
  const out: Record<string, WorkshopFrameArt> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const art = value as { name?: unknown; still?: unknown; video?: unknown; round?: unknown; roundVideo?: unknown; overhang?: unknown } | null;
    const overhang = Array.isArray(art?.overhang) && art.overhang.length === 4 ? art.overhang.map(Number) : null;
    if (!isWorkshopFrameId(id) || typeof art?.still !== "string" || !/^https:\/\//.test(art.still) || !overhang || overhang.some((n) => !Number.isFinite(n))) continue;
    const round = typeof art.round === "string" && /^https:\/\//.test(art.round) ? art.round : null;
    out[id] = {
      name: typeof art.name === "string" ? art.name.slice(0, 40) : "",
      still: art.still,
      video: typeof art.video === "string" && /^https:\/\//.test(art.video) ? art.video : null,
      round,
      roundVideo: round && typeof art.roundVideo === "string" && /^https:\/\//.test(art.roundVideo) ? art.roundVideo : null,
      overhang: overhang as [number, number, number, number],
    };
  }
  return out;
}

/* Where a workshop frame's art sits. With a round version a list draws its
   avatar round; without one it keeps it square. */
export function workshopFrameGeometry(art: Pick<WorkshopFrameArt, "overhang" | "round" | "video"> & { roundVideo?: string | null }): FrameGeometry {
  return art.round
    ? { box: WORKSHOP_BOX, overhang: art.overhang, roundStill: true, ...(art.roundVideo ? { roundLoop: true as const } : {}), stillOnly: !art.video }
    : { box: WORKSHOP_BOX, overhang: art.overhang, squareWindow: true, stillOnly: !art.video };
}

export function registerWorkshopFrames(frames: Record<string, WorkshopFrameArt>): void {
  let changed = false;
  for (const [id, art] of Object.entries(frames)) {
    const known = workshopFrames.get(id)?.art;
    if (known && known.still === art.still && known.video === art.video && known.round === art.round && known.roundVideo === art.roundVideo && known.name === art.name) continue;
    workshopFrames.set(id, { art, geometry: workshopFrameGeometry(art) });
    changed = true;
  }
  if (changed) {
    workshopVersion++;
    for (const listener of workshopListeners) listener();
  }
}

let workshopVersion = 0;
/* Bumps whenever a workshop frame's art arrives, as a store snapshot. */
export function workshopFramesVersion(): number {
  return workshopVersion;
}

export function workshopFrameName(id: SupporterAvatarFrameId): string | null {
  return isWorkshopFrameId(id) ? workshopFrames.get(id)?.art.name || null : null;
}

export function subscribeWorkshopFrames(listener: () => void): () => void {
  workshopListeners.add(listener);
  return () => workshopListeners.delete(listener);
}

/* Whether a frame can be drawn now: one of the site's own, or a workshop frame whose art is known. */
export function isDrawableFrame(id: SupporterAvatarFrameId): boolean {
  return isWorkshopFrameId(id) ? workshopFrames.has(id) : Object.hasOwn(FRAME_GEOMETRY, id);
}

/* A drawable stand-in while a workshop frame's art is unknown: no overhang, no art. */
const NO_GEOMETRY: FrameGeometry = { box: WORKSHOP_BOX, overhang: [0, 0, 0, 0], squareWindow: true, stillOnly: true };

function geometryOf(id: SupporterAvatarFrameId): FrameGeometry {
  if (isWorkshopFrameId(id)) return workshopFrames.get(id)?.geometry ?? NO_GEOMETRY;
  return (FRAME_GEOMETRY as Record<string, FrameGeometry>)[id] ?? NO_GEOMETRY;
}

/* The designs assume a 124px avatar with a 16px corner radius. */
export const FRAMED_AVATAR_RADIUS = `${(16 / 124) * 100}%`;

export function isSupporterAvatarFrame(value: unknown): value is SupporterAvatarFrameId {
  return typeof value === "string" && (Object.hasOwn(FRAME_GEOMETRY, value) || isWorkshopFrameId(value));
}

/* Style for the avatar under a frame: the designs' corner radius, plus the
   frame's avatar filter if it has one. Nothing when there is no frame. */
/* `round`: a list avatar, which stays a circle inside any frame but a
   square-window one. */
export function framedAvatarStyle(frame: SupporterAvatarFrameId | null, { round = false }: { round?: boolean } = {}): { borderRadius: string; filter?: string } | undefined {
  if (!frame) return undefined;
  const geometry = geometryOf(frame);
  const borderRadius = round && !geometry.squareWindow ? "50%" : FRAMED_AVATAR_RADIUS;
  return geometry.avatarFilter ? { borderRadius, filter: geometry.avatarFilter } : { borderRadius };
}

export function supporterFrameGeometry(id: SupporterAvatarFrameId): FrameGeometry {
  return geometryOf(id);
}

/* Bump after re-exporting any frame: /images/ is served cache-first by the
   service worker, so changed art needs a new URL. */
const FRAME_ART_VERSION = 109;

/* A second file of a frame drawn from parts (the Trophy shelf's plaques). */
export function supporterFramePartSrc(id: SupporterAvatarFrameId, part: string): string {
  return `/images/supporter-frames/${id}-${part}.png?v=${FRAME_ART_VERSION}`;
}

/* `round`: the still for a round avatar, where the frame has one. */
export function supporterFrameSrc(id: SupporterAvatarFrameId, kind: "video" | "still", { round = false }: { round?: boolean } = {}): string {
  if (isWorkshopFrameId(id)) {
    const art = workshopFrames.get(id)?.art;
    return (kind === "video" ? (round && art?.round ? art.roundVideo : art?.video) : round ? art?.round : null) ?? art?.still ?? "";
  }
  if (kind === "still" && round && geometryOf(id).roundStill) return `/images/supporter-frames/${id}-round.png?v=${FRAME_ART_VERSION}`;
  return `/images/supporter-frames/${id}.${kind === "video" ? "webm" : "png"}?v=${FRAME_ART_VERSION}`;
}
