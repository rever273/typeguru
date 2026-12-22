/** The other look of a drawn hand (see handSkin.ts), in the same 115 x 121 space as the plain one in TypingKeyboard. */

/** depth of a block: how far its top and side reach up and to the right */
const DEPTH = 3.5;
type Block = [x: number, y: number, w: number, h: number];
/** the blocks of each finger from its tip down (pinky, ring, middle, index, thumb), and of the palm */
const FINGERS: ReadonlyArray<readonly Block[]> = [
    [[2, 45, 12, 12], [6, 58, 12, 12], [10, 71, 12, 8]],
    [[23, 23, 12, 12], [25, 36, 12, 12], [27, 49, 12, 12], [28, 62, 12, 15]],
    [[45, 12, 12, 12], [45, 25, 12, 12], [45, 38, 12, 12], [45, 51, 12, 12], [45, 64, 12, 13]],
    [[70, 24, 12, 12], [68, 37, 12, 12], [66, 50, 12, 12], [64, 63, 12, 14]],
    [[101, 60, 12, 12], [93, 71, 12, 12], [83, 81, 12, 12]],
];
/** rows of the palm from the wrist up */
const PALM: readonly Block[] = [
    ...[26, 39.5, 53].map((x): Block => [x, 108, 13.5, 12]),
    ...[17, 32, 47, 62].map((x): Block => [x, 94, 15, 14]),
    [77, 91, 11, 11],
    ...[13, 30, 47, 64].map((x): Block => [x, 79, 17, 15]),
];

/** the two faces of a block that show its thickness, `depth` of it left, with the front moved `by` along it */
const faces = ([x, y, w, h]: Block, depth: number, by = 0): [top: string, side: string] => [
    `M${x + by} ${y - by}l${depth} ${-depth}h${w}l${-depth} ${depth}Z`,
    `M${x + by + w} ${y - by}l${depth} ${-depth}v${h}l${-depth} ${depth}Z`,
];

function Cube({ block, color, edge, finger, row, nail }: { block: Block; color?: string; edge: string; finger?: number; row?: number; nail?: boolean }) {
    const [x, y, w, h] = block;
    // a lit block takes the finger's colour: lighter on top, darker on the side
    const [top, front, side] = color
        ? [`color-mix(in srgb, ${color}, #fff 40%)`, color, `color-mix(in srgb, ${color}, #000 35%)`]
        : ['var(--hand-1)', 'var(--hand-2)', 'var(--hand-3)'];
    const [topFace, sideFace] = faces(block, DEPTH);
    return (
        <g {...(finger === undefined ? {} : { 'data-vox': finger, 'data-row': row })} stroke={color ?? edge} strokeOpacity={0.6} strokeWidth={0.5} strokeLinejoin="round">
            <path d={topFace} style={{ fill: top }} />
            <path d={sideFace} style={{ fill: side }} />
            <g>
                <rect x={x} y={y} width={w} height={h} style={{ fill: front }} />
                {/* the nail tells the fingertips from the rest */}
                {nail && <rect x={x + 2.5} y={y + 1.8} width={w - 5} height={7} rx={1} fill="#e79a92" fillOpacity={0.75} stroke="#fff" strokeOpacity={0.7} strokeWidth={0.6} />}
            </g>
        </g>
    );
}

/** how far a pressed finger goes in, by the row of the block from the tip down: the tip all the way, the base hardly */
const PRESS = [DEPTH - 0.4, 2, 1, 0.4, 0];

/**
 * A key press of finger `i`: like a push button, the front of each block goes back along its thickness, the tip furthest, so the finger
 * bends into the key and comes back. Gives the running animations.
 */
export function pressVoxel(hand: SVGGElement, i: number, timing: KeyframeAnimationOptions): Animation[] {
    const out: Animation[] = [];
    hand.querySelectorAll<SVGGElement>(`[data-vox="${i}"]`).forEach((cube) => {
        const row = Number(cube.dataset.row);
        const by = PRESS[row] ?? 0;
        const block = FINGERS[i]?.[row];
        const [top, side, front] = [...cube.children];
        if (!by || !block || !top || !side || !front) return;
        const rest = faces(block, DEPTH);
        const down = faces(block, DEPTH - by, by);
        [top, side].forEach((face, k) => out.push(face.animate({ d: [`path("${rest[k]}")`, `path("${down[k]}")`, `path("${rest[k]}")`] }, timing)));
        out.push(front.animate({ transform: ['none', `translate(${by}px, ${-by}px)`, 'none'], filter: ['none', `brightness(${1 - by * 0.07})`, 'none'] }, timing));
    });
    return out;
}

/** the hand of blocks: `colors[i]` lights finger i (pinky .. index, thumb) */
export function VoxelHand({ colors }: { colors: ReadonlyArray<string | undefined> }) {
    return (
        <g className="tk-vox">
            {/* the lower blocks first: each upper one covers the top of the block it stands on */}
            {PALM.map((block) => (
                <Cube key={`${block[0]}-${block[1]}`} block={block} edge="var(--hand-edge)" />
            ))}
            {FINGERS.map((blocks, i) => (
                <g key={i} className={colors[i] ? 'tk-finger on' : undefined} style={colors[i] ? { filter: `drop-shadow(0 0 4px ${colors[i]})` } : undefined}>
                    {blocks
                        .map((block, row) => ({ block, row }))
                        .reverse()
                        .map(({ block, row }) => (
                            <Cube key={row} block={block} color={colors[i]} edge="var(--hand-edge)" finger={i} row={row} nail={row === 0} />
                        ))}
                </g>
            ))}
        </g>
    );
}
