// Union, intersection and difference of closed outlines, worked out on the outlines themselves instead of
// on pixels. Both operands are filled even-odd, so an outline inside another cuts a hole.
//
// Coordinates are voxel indices rounded to whole steps of 1/4096 voxel. On whole numbers of this size the
// tests for "crosses" and "lies on" are exact, so outlines that share edges, as traced ones do, are safe.

export type Point = [number, number];
export type ClipOperation = 'union' | 'intersect' | 'subtract';

const STEPS = 4096;
const MAX_ROUNDS = 25;

interface Segment {
  a: Point;
  b: Point;
  owner: number;
}

interface Piece {
  a: Point;
  b: Point;
  owners: number[];
  /** Whether an odd number of source, or other, outlines run along it. */
  source: boolean;
  other: boolean;
}

export interface ClipResult {
  /** The result fills what the source outlines fill. */
  unchanged: boolean;
  /** Indices of the outlines that are in the result as they are. */
  keptSource: number[];
  keptOther: number[];
  /** The remaining outlines, filled side on the right as traced masks have it. */
  loops: Point[][];
}

const cross = (o: Point, p: Point, q: Point) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
const same = (p: Point, q: Point) => p[0] === q[0] && p[1] === q[1];
const keyOf = (p: Point) => `${p[0]},${p[1]}`;

/** Whether p, known to be on the line through a and b, lies between them. */
const isBetween = (p: Point, a: Point, b: Point) =>
  !same(p, a) && !same(p, b) &&
  p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]) &&
  p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1]);

/** Indices of the segments by the rows of voxels they pass through. */
function byRow(segments: Array<{ a: Point; b: Point }>): Map<number, number[]> {
  const rows = new Map<number, number[]>();
  segments.forEach(({ a, b }, index) => {
    const last = Math.floor(Math.max(a[1], b[1]) / STEPS);
    for (let row = Math.floor(Math.min(a[1], b[1]) / STEPS); row <= last; row += 1) {
      const list = rows.get(row);
      if (list) list.push(index);
      else rows.set(row, [index]);
    }
  });
  return rows;
}

/** Cuts the segments where they meet, until they only meet at their ends. */
function cutAtMeetings(segments: Segment[]): Segment[] {
  let current = segments;
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const cuts = new Map<number, Point[]>();
    const cut = (index: number, point: Point) => {
      const { a, b } = current[index];
      if (same(point, a) || same(point, b)) return;
      const list = cuts.get(index);
      if (list) list.push(point);
      else cuts.set(index, [point]);
    };
    for (const [row, members] of byRow(current)) {
      const sorted = members
        .map((index) => ({ index, from: Math.min(current[index].a[0], current[index].b[0]), to: Math.max(current[index].a[0], current[index].b[0]) }))
        .sort((p, q) => p.from - q.from);
      for (let first = 0; first < sorted.length; first += 1) {
        const e = current[sorted[first].index];
        const eTop = Math.min(e.a[1], e.b[1]);
        const eBottom = Math.max(e.a[1], e.b[1]);
        for (let second = first + 1; second < sorted.length && sorted[second].from <= sorted[first].to; second += 1) {
          const f = current[sorted[second].index];
          const top = Math.max(eTop, Math.min(f.a[1], f.b[1]));
          // Segments that share several rows are compared once, in the first of them.
          if (top > Math.min(eBottom, Math.max(f.a[1], f.b[1])) || Math.floor(top / STEPS) !== row) continue;
          const fa = cross(e.a, e.b, f.a);
          const fb = cross(e.a, e.b, f.b);
          const ea = cross(f.a, f.b, e.a);
          const eb = cross(f.a, f.b, e.b);
          if (fa === 0 && isBetween(f.a, e.a, e.b)) cut(sorted[first].index, f.a);
          if (fb === 0 && isBetween(f.b, e.a, e.b)) cut(sorted[first].index, f.b);
          if (ea === 0 && isBetween(e.a, f.a, f.b)) cut(sorted[second].index, e.a);
          if (eb === 0 && isBetween(e.b, f.a, f.b)) cut(sorted[second].index, e.b);
          if (Math.sign(fa) * Math.sign(fb) < 0 && Math.sign(ea) * Math.sign(eb) < 0) {
            const t = fa / (fa - fb);
            const at: Point = [Math.round(f.a[0] + t * (f.b[0] - f.a[0])), Math.round(f.a[1] + t * (f.b[1] - f.a[1]))];
            cut(sorted[first].index, at);
            cut(sorted[second].index, at);
          }
        }
      }
    }
    if (cuts.size === 0) return current;
    // A rounded cut moves a segment by up to half a step, which can make it meet another one: look again.
    current = current.flatMap((segment, index) => {
      const points = cuts.get(index);
      if (!points) return [segment];
      const { a, b, owner } = segment;
      const along = (p: Point) => (p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]);
      const stops = [a, ...points.sort((p, q) => along(p) - along(q)), b];
      return stops.slice(1).flatMap((stop, k) => (same(stops[k], stop) ? [] : [{ a: stops[k], b: stop, owner }]));
    });
  }
  return current;
}

/** Segments that lie on each other as one piece, directed down, or to the right when level. */
function mergePieces(segments: Segment[], sourceCount: number): Piece[] {
  const pieces = new Map<string, Piece>();
  for (const { a, b, owner } of segments) {
    const [from, to] = a[1] < b[1] || (a[1] === b[1] && a[0] < b[0]) ? [a, b] : [b, a];
    const key = `${keyOf(from)},${keyOf(to)}`;
    let piece = pieces.get(key);
    if (!piece) {
      piece = { a: from, b: to, owners: [], source: false, other: false };
      pieces.set(key, piece);
    }
    piece.owners.push(owner);
    if (owner < sourceCount) piece.source = !piece.source;
    else piece.other = !piece.other;
  }
  return [...pieces.values()];
}

/** The pieces on the edge of the result, directed so that the filled side is on the right (y points down). */
function selectPieces(pieces: Piece[], operation: ClipOperation): Array<{ piece: Piece; from: Point; to: Point }> {
  const isFilled = (source: boolean, other: boolean) =>
    operation === 'union' ? source || other : operation === 'intersect' ? source && other : source && !other;
  const rows = byRow(pieces);
  return pieces.flatMap((piece) => {
    if (!piece.source && !piece.other) return [];
    const { a, b } = piece;
    // Count what lies to the right of the middle. For a level piece this is just below it.
    const isLevel = a[1] === b[1];
    const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let source = false;
    let other = false;
    for (const index of rows.get(Math.floor(middle[1] / STEPS)) ?? []) {
      const edge = pieces[index];
      if (edge === piece || edge.a[1] > middle[1] === edge.b[1] > middle[1]) continue;
      // Pieces point down, so a point left of one has it on the negative side.
      if (cross(edge.a, edge.b, middle) <= 0) continue;
      if (edge.source) source = !source;
      if (edge.other) other = !other;
    }
    const here = isFilled(source, other);
    const across = isFilled(source !== piece.source, other !== piece.other);
    if (here === across) return [];
    const isForward = isLevel ? here : across;
    return [{ piece, from: isForward ? a : b, to: isForward ? b : a }];
  });
}

/** Links directed edges into loops; pieces that touch at a point stay separate. */
function linkLoops(edges: Array<{ from: Point; to: Point }>): Point[][] {
  const outgoing = new Map<string, number[]>();
  edges.forEach((edge, index) => {
    const key = keyOf(edge.from);
    const list = outgoing.get(key);
    if (list) list.push(index);
    else outgoing.set(key, [index]);
  });
  const used = new Set<number>();
  const loops: Point[][] = [];
  edges.forEach((_, start) => {
    if (used.has(start)) return;
    const loop: Point[] = [];
    let current: number | undefined = start;
    while (current !== undefined) {
      used.add(current);
      const { from, to }: { from: Point; to: Point } = edges[current];
      loop.push(from);
      let next: number | undefined;
      let sharpest = -Infinity;
      for (const candidate of outgoing.get(keyOf(to)) ?? []) {
        if (used.has(candidate)) continue;
        const end = edges[candidate].to;
        const dot = (to[0] - from[0]) * (end[0] - to[0]) + (to[1] - from[1]) * (end[1] - to[1]);
        const turn = Math.atan2(cross(from, to, end), dot);
        if (turn > sharpest) {
          sharpest = turn;
          next = candidate;
        }
      }
      current = next;
    }
    loops.push(loop);
  });
  return loops;
}

/** Leaves out the points that cuts put on what is still a straight line. */
function dropCuts(loop: Point[], corners: Set<string>): Point[] {
  const reduced: Point[] = [];
  loop.forEach((point, index) => {
    const previous = reduced[reduced.length - 1] ?? loop[loop.length - 1];
    // The first point may be gone by the time the last one is looked at.
    const next = loop[index + 1] ?? reduced[0] ?? loop[0];
    const length = Math.hypot(next[0] - previous[0], next[1] - previous[1]);
    const offset = length === 0 ? Infinity : Math.abs(cross(previous, next, point)) / length;
    if (offset === 0 || (offset <= 1 && !corners.has(keyOf(point)))) return;
    reduced.push(point);
  });
  return reduced;
}

export function clipOutlines(source: Point[][], other: Point[][], operation: ClipOperation): ClipResult {
  const corners = new Set<string>();
  const segments: Segment[] = [];
  [...source, ...other].forEach((outline, owner) => {
    const points = outline.map(([x, y]): Point => [Math.round(x * STEPS), Math.round(y * STEPS)]);
    points.forEach((point, index) => {
      corners.add(keyOf(point));
      const next = points[(index + 1) % points.length];
      if (!same(point, next)) segments.push({ a: point, b: next, owner });
    });
  });

  const pieces = mergePieces(cutAtMeetings(segments), source.length);
  const selected = selectPieces(pieces, operation);
  const inResult = new Set(selected.map(({ piece }) => piece));

  const touched = new Set<number>();
  for (const piece of pieces) {
    if (piece.owners.length > 1 || !inResult.has(piece)) piece.owners.forEach((owner) => touched.add(owner));
  }
  // Where two outlines of one operand cross, the filled side changes from one side of each to the other. Such
  // an outline is no loop of its own in the result: at the crossing it has two ends or two starts.
  const balance = new Map<string, number>();
  for (const { piece, from, to } of selected) {
    for (const [point, change] of [[from, 1], [to, -1]] as Array<[Point, number]>) {
      const key = `${piece.owners[0]}:${keyOf(point)}`;
      balance.set(key, (balance.get(key) ?? 0) + change);
    }
  }
  for (const [key, value] of balance) if (value !== 0) touched.add(Number.parseInt(key, 10));

  const kept = [...source, ...other].map((_, owner) => owner).filter((owner) => !touched.has(owner));
  const rest = selected.filter(({ piece }) => piece.owners.some((owner) => touched.has(owner)));

  return {
    unchanged: pieces.every((piece) => piece.source === inResult.has(piece)),
    keptSource: kept.filter((owner) => owner < source.length),
    keptOther: kept.filter((owner) => owner >= source.length).map((owner) => owner - source.length),
    loops: linkLoops(rest)
      .map((loop) => dropCuts(loop, corners))
      .filter((loop) => loop.length >= 3)
      .map((loop) => loop.map(([x, y]): Point => [x / STEPS, y / STEPS])),
  };
}
