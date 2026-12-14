import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Transition } from '../types';
import { recipe, type Phase } from '../lib/transitions';

interface Leaving {
  key: string;
  node: ReactNode;
  phase: Phase | null;
  duration: number;
  type: string;
}

interface Entering {
  key: string | null;
  phase: Phase | null;
  duration: number;
  type: string;
}

const MASK_PROPS = ['maskImage', 'webkitMaskImage', 'maskComposite', 'maskSize', 'maskRepeat', 'mixBlendMode'] as const;

function resetStyle(el: HTMLElement): void {
  for (const p of MASK_PROPS) (el.style as unknown as Record<string, string>)[p] = '';
}

/** One piece of content on a layer, playing its side of a transition. */
function Item({ side, phase, duration, type, children }: {
  side: 'enter' | 'leave';
  phase: Phase | null;
  duration: number;
  type: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof el.animate !== 'function') return;
    resetStyle(el);
    if (!phase || duration <= 0) {
      el.dataset.transit = side === 'leave' ? 'leave' : 'rest';
      return;
    }
    el.dataset.transit = side;
    if (phase.mask) {
      const image = phase.invert ? `${phase.mask}, linear-gradient(#000, #000)` : phase.mask;
      el.style.maskImage = image;
      el.style.setProperty('-webkit-mask-image', image);
      el.style.maskSize = '100% 100%';
      el.style.maskRepeat = 'no-repeat';
      if (phase.invert) el.style.maskComposite = 'exclude';
    }
    if (phase.blend) el.style.mixBlendMode = 'plus-lighter';
    const anim = el.animate(phase.keyframes, { duration, easing: phase.easing, fill: 'both' });
    let done = false;
    if (side === 'enter') {
      // Once in place, nothing of the transition is left on the item.
      anim.finished
        .then(() => {
          if (done) return;
          anim.cancel();
          resetStyle(el);
          el.dataset.transit = 'rest';
        })
        .catch(() => {});
    }
    return () => {
      done = true;
      anim.cancel();
    };
  }, [side, phase, duration]);
  return (
    <div ref={ref} className="layer-item" data-transition={type}>
      {children}
    </div>
  );
}

/**
 * Shows keyed content on a layer and plays a transition whenever the key
 * changes. The transition is the arriving content's own (or the layer's, when
 * the layer is being cleared).
 *
 * `opaque` is for content that fills the frame: what arrives covers what was
 * there, so the old content is left alone underneath rather than faded —
 * fading both would dip towards black in the middle.
 */
export function Transit({ k, transition, opaque = false, children }: {
  k: string | null;
  transition: Transition | null | undefined;
  opaque?: boolean;
  children: ReactNode;
}) {
  const [cur, setCur] = useState<string | null>(null);
  const [entering, setEntering] = useState<Entering>({ key: null, phase: null, duration: 0, type: 'cut' });
  const [leaving, setLeaving] = useState<Leaving[]>([]);
  const lastNode = useRef<ReactNode>(null);

  if (k !== cur) {
    const r = recipe(transition, { opaque, arriving: k !== null });
    const out = cur !== null && r.duration > 0 ? [{ key: cur, node: lastNode.current, phase: r.leave, duration: r.duration, type: r.type }] : [];
    setCur(k);
    setEntering({ key: k, phase: r.enter, duration: r.duration, type: r.type });
    // Content can leave, return and leave again within one transition; keep one copy of each.
    const still = leaving.slice(-1).filter((l) => l.key !== cur && l.key !== k);
    setLeaving(r.duration > 0 ? [...still, ...out] : []);
  }

  useEffect(() => {
    lastNode.current = children;
  });

  useEffect(() => {
    if (!leaving.length) return;
    const t = setTimeout(() => setLeaving([]), Math.max(...leaving.map((l) => l.duration)) + 60);
    return () => clearTimeout(t);
  }, [leaving]);

  // One keyed list, so content moving from "current" to "leaving" keeps its DOM
  // node (a playing video must not restart when it becomes the outgoing item).
  const items = leaving
    .filter((l) => l.key !== k)
    .map((l) => (
      <Item key={l.key} side="leave" phase={l.phase} duration={l.duration} type={l.type}>
        {l.node}
      </Item>
    ));
  if (k !== null && cur === k) {
    items.push(
      <Item key={k} side="enter" phase={entering.phase} duration={entering.duration} type={entering.type}>
        {children}
      </Item>,
    );
  }
  return <>{items}</>;
}
