import { useCallback, useEffect, useRef, useState } from 'react';
import { VIEW, createRibbonScene } from '../lib/ribbonScene.js';
import { DURATION, STEPS, stepAt } from '../lib/ribbonStory.js';

const FACES = ['400 24px "Young Serif"', '500 18px "Figtree Variable"', '700 18px "Figtree Variable"'];
const prefersStill = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * "How it works", acted out by the ribbon. It waits on the first step, plays once when most of it
 * is in view, then rests on the report.
 * Each step below it is a button that plays the story from there. With reduced motion the steps
 * show still pictures instead.
 * nodes: [{ k, t, d, state: 'known' | 'inferred' | 'pending' }], one for each entry in STEPS.
 */
export default function RibbonStory({ nodes }) {
  const stageRef = useRef(null);
  const svgRef = useRef(null);
  const sceneRef = useRef(null);
  const timeRef = useRef(STEPS[0].still);
  const seenRef = useRef(false);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);

  const show = useCallback((t) => {
    timeRef.current = t;
    sceneRef.current?.render(t);
    setStep(stepAt(t));
    setEnded(t >= DURATION);
  }, []);

  // Build the drawing, keep it fitted, and start it the first time it is in view.
  useEffect(() => {
    const stage = stageRef.current;
    let live = true;
    let sizeWatcher;
    let viewWatcher;

    const start = () => {
      if (!live) return;
      const scene = createRibbonScene(svgRef.current);
      sceneRef.current = scene;
      const fit = () => {
        const scale = Math.min(stage.clientWidth / VIEW.width, stage.clientHeight / VIEW.height);
        if (!scale) return;
        scene.spread((stage.clientWidth / scale - VIEW.width) / 2);
        scene.render(timeRef.current);
      };
      sizeWatcher = new ResizeObserver(fit);
      sizeWatcher.observe(stage);
      show(prefersStill() ? STEPS[1].still : timeRef.current);
      viewWatcher = new IntersectionObserver(
        ([entry]) => {
          if (!entry.isIntersecting) return setPlaying(false);
          if (entry.intersectionRatio < 0.75 || seenRef.current || prefersStill()) return;
          seenRef.current = true;
          setPlaying(true);
        },
        { threshold: 0.75 },
      );
      viewWatcher.observe(stage);
    };

    // A missing font only shifts the ribbon slightly, so the story starts either way.
    Promise.allSettled(FACES.map((face) => document.fonts.load(face))).then(start);
    return () => {
      live = false;
      sizeWatcher?.disconnect();
      viewWatcher?.disconnect();
    };
  }, [show]);

  useEffect(() => {
    if (!playing) return undefined;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.min(DURATION, timeRef.current + Math.min(0.05, Math.max(0, now - last) / 1000));
      last = now;
      show(t);
      if (t >= DURATION) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, show]);

  const playFrom = (index) => {
    if (prefersStill()) return show(STEPS[index].still);
    seenRef.current = true;
    show(STEPS[index].at);
    setPlaying(true);
  };

  const toggle = () => {
    if (playing) return setPlaying(false);
    if (ended) return playFrom(0);
    seenRef.current = true;
    setPlaying(true);
  };

  return (
    <div className="ribbon-story">
      <div className="ribbon-stage" ref={stageRef}>
        <svg ref={svgRef} viewBox={`0 0 ${VIEW.width} ${VIEW.height}`} aria-hidden="true" />
      </div>
      <button type="button" className="btn-text ribbon-toggle" onClick={toggle}>
        {playing ? 'Pause' : ended ? 'Watch again' : 'Play'}
      </button>
      <ol className="ribbon-nodes">
        {nodes.map((node, i) => (
          <li key={node.k} className={`ribbon-node ${node.state} ${i === step ? 'now' : ''}`}>
            <button type="button" onClick={() => playFrom(i)} aria-current={i === step ? 'step' : undefined}>
              <span className="k">{node.k}</span>
              <span className="t">{node.t}</span>
              <span className="d">{node.d}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
